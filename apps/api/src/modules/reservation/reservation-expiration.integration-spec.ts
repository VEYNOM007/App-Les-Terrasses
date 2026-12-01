import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { randomUUID } from 'node:crypto';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { KycStatus, ReservationStatus, UnitStatus } from '@prisma/client';
import { ReservationExpirationProcessor } from './reservation-expiration.processor';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationModule } from '../notification/notification.module';
import { NotificationService } from '../notification/notification.service';
import {
  cleanupTestDatabase,
  createUserFixture,
  createProjectWithBlockAndUnits,
  disconnectTestPrisma,
  getTestPrisma,
} from '../../common/testing/test-db.helper';

/**
 * Tests INTEGRATION du mecanisme d'expiration de reservation a 48h — queue
 * BullMQ REELLE (Redis) + Worker REEL (ReservationExpirationProcessor) +
 * base de test.
 *
 * Ce mecanisme est critique (il libere une unite reservee "a la seconde
 * pres"). Le worker est agnostique au delai (source de verite = le timer
 * BullMQ pose a la creation) : on exerce donc le cycle complet avec un
 * delai court, comme pour le worker de retention KYC.
 *
 * Couverture des regles metier (volet 2) :
 *  R1. Aucune piece soumise (kycStatus = NON_SOUMIS) -> le decompte de 48h
 *      s'applique normalement : le job ANNULE la reservation et libere
 *      l'unite. (Comportement historique preserve.)
 *  R2. Piece en cours d'examen admin (kycStatus = EN_ATTENTE) -> le job se
 *      REPORTE (passe en delayed) : ni la reservation ni l'unite ne sont
 *      touchees pendant l'examen.
 *  R3. Admin a rejete (kycStatus = REJETE) -> le job reprend et ANNULE.
 *  R4. Admin a valide mais acompte non paye (kycStatus = VALIDE) -> le job
 *      reprend et ANNULE (aucun logement bloque indefiniment).
 *  R5. Reservation deja confirmee (status != EN_ATTENTE) -> job ignore, rien
 *      ne change (idempotence existante).
 */

const EXPIRATION_QUEUE = 'reservation-expiration';
const EXPIRATION_QUEUE_TOKEN = getQueueToken(EXPIRATION_QUEUE);
const SHORT_EXPIRATION_DELAY_MS = 300;
const EVENT_TIMEOUT_MS = 3500;
const repetitions = Number(process.env.JEST_EXPIRATION_REPETITIONS ?? '1');
if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 100) {
  throw new Error('JEST_EXPIRATION_REPETITIONS doit être compris entre 1 et 100.');
}

describe.each(Array.from({ length: repetitions }, (_, index) => index + 1))('Expiration reservation - BullMQ + Redis #%i', () => {
  let app: INestApplication;
  let queue: Queue;
  let queueEvents: QueueEvents;
  let worker: Worker;
  let testPrisma: ReturnType<typeof getTestPrisma>;
  const notifyUser = jest.fn().mockResolvedValue({ id: 'notif-exp' });
  const workerErrors: string[] = [];
  const prefix = 'test-expiration-' + randomUUID();
  const connection = { url: process.env.REDIS_URL ?? 'redis://localhost:6379' };

  /**
   * Cree un acheteur (avec le kycStatus voulu), une unite RESERVE et une
   * reservation EN_ATTENTE (48h) liee — l'etat exact qu'un job d'expiration
   * est cense traiter.
   */
  async function seedExpirableReservation(kycStatus: KycStatus) {
    const user = await createUserFixture({});
    await testPrisma.user.update({
      where: { id: user.id },
      data: { kycStatus },
    });

    const { units } = await createProjectWithBlockAndUnits(1);
    const unit = units[0];
    await testPrisma.unit.update({
      where: { id: unit.id },
      data: { status: UnitStatus.RESERVE },
    });

    const reservation = await testPrisma.reservation.create({
      data: {
        unitId: unit.id,
        userId: user.id,
        status: ReservationStatus.EN_ATTENTE,
        lockExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      },
    });

    return { userId: user.id, unitId: unit.id, reservationId: reservation.id };
  }

  beforeAll(async () => {
    testPrisma = getTestPrisma();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        BullModule.forRoot({ connection, prefix }),
        BullModule.registerQueue({ name: EXPIRATION_QUEUE }),
        PrismaModule,
        NotificationModule,
      ],
      providers: [ReservationExpirationProcessor],
    })
      .overrideProvider(PrismaService)
      .useValue(testPrisma)
      .overrideProvider(NotificationService)
      .useValue({ notifyUser })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    queue = app.get<Queue>(EXPIRATION_QUEUE_TOKEN);
    worker = app.get(ReservationExpirationProcessor).worker;
    worker.on('error', (error) => workerErrors.push(error.message));
    queueEvents = new QueueEvents(EXPIRATION_QUEUE, { connection, prefix });
    queueEvents.on('error', (error) => workerErrors.push(error.message));
    await Promise.all([queue.waitUntilReady(), worker.waitUntilReady(), queueEvents.waitUntilReady()]);
  });

  beforeEach(() => {
    worker.resume();
  });

  afterEach(async () => {
    // Attendre la sortie du processeur avant de supprimer ses jobs et fixtures.
    await worker.pause();
    try {
      expect(await queue.getActiveCount()).toBe(0);
      expect(workerErrors).toEqual([]);
    } finally {
      workerErrors.length = 0;
      await queue.obliterate();
      notifyUser.mockClear();
      await cleanupTestDatabase();
    }
  });

  afterAll(async () => {
    try {
      await queueEvents?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        await disconnectTestPrisma();
      }
    }
  });

  async function expire(reservationId: string): Promise<void> {
    const job = await queue.add('expire-reservation', { reservationId }, {
      delay: SHORT_EXPIRATION_DELAY_MS, jobId: reservationId,
    });
    await job.waitUntilFinished(queueEvents, EVENT_TIMEOUT_MS);
  }

  function waitForPostponement(id: string, initialDeadline: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(EVENT_TIMEOUT_MS);
      const onDelayed = ({ jobId, delay }: { jobId: string; delay: string | number }) => {
        const deadline = Number(delay);
        if (jobId !== id || deadline <= initialDeadline) return;
        cleanup();
        resolve(deadline);
      };
      const onTimeout = () => {
        cleanup();
        reject(new Error('Le worker n’a émis aucun événement de report.'));
      };
      const cleanup = () => {
        queueEvents.off('delayed', onDelayed);
        signal.removeEventListener('abort', onTimeout);
      };
      signal.addEventListener('abort', onTimeout, { once: true });
      queueEvents.on('delayed', onDelayed);
    });
  }

  it('R1 - aucune piece KYC (NON_SOUMIS) : le job ANNULE la reservation et libere l\'unite', async () => {
    const { userId, unitId, reservationId } = await seedExpirableReservation(KycStatus.NON_SOUMIS);

    await expire(reservationId);

    const reservation = await testPrisma.reservation.findUnique({ where: { id: reservationId } });
    const unit = await testPrisma.unit.findUnique({ where: { id: unitId } });
    expect(reservation?.status).toBe(ReservationStatus.ANNULEE);
    expect(unit?.status).toBe(UnitStatus.DISPONIBLE);
    expect(notifyUser).toHaveBeenCalledWith(userId, expect.any(Object));
    expect(await queue.getJobState(reservationId)).toBe('completed');
  });

  it('R2 - piece en cours d\'examen (EN_ATTENTE) : le job se REPORTE, reservation ET unite intouchees', async () => {
    const { unitId, reservationId } = await seedExpirableReservation(KycStatus.EN_ATTENTE);

    const timestamp = Date.now();
    const [postponedUntil] = await Promise.all([
      waitForPostponement(reservationId, timestamp + SHORT_EXPIRATION_DELAY_MS),
      queue.add('expire-reservation', { reservationId }, {
        timestamp, delay: SHORT_EXPIRATION_DELAY_MS, jobId: reservationId,
      }),
    ]);
    expect(postponedUntil).toBeGreaterThanOrEqual(timestamp + 60 * 60 * 1000);

    const reservation = await testPrisma.reservation.findUnique({ where: { id: reservationId } });
    const unit = await testPrisma.unit.findUnique({ where: { id: unitId } });
    expect(reservation?.status).toBe(ReservationStatus.EN_ATTENTE);
    expect(unit?.status).toBe(UnitStatus.RESERVE);
    expect(notifyUser).not.toHaveBeenCalled();
    expect(await queue.getJobState(reservationId)).toBe('delayed');

  });

  it('R3 - piece rejetee (REJETE) : le job reprend et ANNULE la reservation', async () => {
    const { unitId, reservationId } = await seedExpirableReservation(KycStatus.REJETE);

    await expire(reservationId);
    const unit = await testPrisma.unit.findUnique({ where: { id: unitId } });
    expect(unit?.status).toBe(UnitStatus.DISPONIBLE);
  });

  it('R4 - piece validee mais acompte non paye (VALIDE) : le job reprend et ANNULE', async () => {
    const { unitId, reservationId } = await seedExpirableReservation(KycStatus.VALIDE);

    await expire(reservationId);
    const unit = await testPrisma.unit.findUnique({ where: { id: unitId } });
    expect(unit?.status).toBe(UnitStatus.DISPONIBLE);
  });

  it('R5 - reservation deja confirmee : le job IGNORE, rien ne change', async () => {
    const user = await createUserFixture({});
    const { units } = await createProjectWithBlockAndUnits(1);
    const unit = units[0];
    await testPrisma.unit.update({ where: { id: unit.id }, data: { status: UnitStatus.VENDU } });

    const reservation = await testPrisma.reservation.create({
      data: {
        unitId: unit.id,
        userId: user.id,
        status: ReservationStatus.CONFIRMEE,
        lockExpiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      },
    });

    await expire(reservation.id);

    const resAfter = await testPrisma.reservation.findUnique({ where: { id: reservation.id } });
    const unitAfter = await testPrisma.unit.findUnique({ where: { id: unit.id } });
    expect(resAfter?.status).toBe(ReservationStatus.CONFIRMEE);
    expect(unitAfter?.status).toBe(UnitStatus.VENDU);
    expect(notifyUser).not.toHaveBeenCalled();
  });
});

