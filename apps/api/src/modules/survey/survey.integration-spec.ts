import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtStrategy } from '../auth/jwt.strategy';
import { AdminSurveyController } from './admin-survey.controller';
import { SurveyController } from './survey.controller';
import { SurveyService } from './survey.service';

const ANSWER = {
  residence: 'EUROPE_AUTRE',
  togoLink: 'DIASPORA',
  projectGoal: 'RESIDENCE_PRINCIPALE',
  preference: 'APPARTEMENT',
  budget: '20_35M',
  budgetCurrency: 'XOF',
  size: 'T3',
  decisionMakers: ['MOI'],
  blockers: ['PRIX'],
  reassurances: ['TITRE_PAR_LOT'],
};

describe('Questionnaire et exports avec PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SurveyController, AdminSurveyController],
      providers: [PrismaService, SurveyService, JwtStrategy],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('ne conserve aucune coordonnée envoyée sans consentement', async () => {
    const email = 'refus@example.invalid';
    const whatsapp = '+228 00 00 00 00';
    const countBefore = await prisma.surveyResponse.count();
    await request(app.getHttpServer()).post('/survey').send({
      ...ANSWER, contact: { email, whatsapp, consent: false },
    }).expect(400);

    expect(await prisma.surveyContact.count({ where: { OR: [{ email }, { whatsapp }] } })).toBe(0);
    expect(await prisma.surveyResponse.count()).toBe(countBefore);
  });

  it('persiste les choix du lot 4', async () => {
    const http = request(app.getHttpServer());
    const choices = {
      acquisitionHorizon: '1_2Y', livingArea: '60_80', financingMode: 'MIXED',
      budget: 'UNDEFINED', projectGoal: 'RESIDENCE_SECONDAIRE', blockers: ['AUCUN'],
    };
    const submission = await http.post('/survey').send({ ...ANSWER, ...choices, residence: 'LOME', source: 'recette-lot4' }).expect(201);
    expect(await prisma.surveyResponse.findUniqueOrThrow({ where: { id: submission.body.id } }))
      .toMatchObject(choices);
    await http.post('/survey').send({ ...ANSWER, livingArea: '61' }).expect(400);
    await http.post('/survey').send({ ...ANSWER, blockers: ['AUCUN', 'PRIX'] }).expect(400);
  });

  it('conserve la précision et réserve les exports aux administrateurs', async () => {
    const http = request(app.getHttpServer());
    const jwt = new JwtService({ secret: process.env.JWT_SECRET });
    const tokens = await Promise.all(['ADMIN', 'ACHETEUR'].map(async (role) => {
      if (role !== 'ADMIN' && role !== 'ACHETEUR') throw new Error('Rôle de recette inattendu');
      const user = await prisma.user.create({
        data: { role, email: `${role}@example.invalid`, phone: role === 'ADMIN' ? '000000001' : '000000002',
          fullName: 'Compte de recette', passwordHash: 'fixture' },
      });
      return jwt.sign({ sub: user.id });
    }));
    const [admin, buyer] = tokens;
    const precision = 'Ville fictive de recette';
    const email = 'contact-recette@example.invalid';
    const without = await http.post('/survey').send({
      ...ANSWER, otherAnswers: { residence: precision }, contact: null,
    }).expect(201);
    await http.post('/survey').send({
      ...ANSWER, source: 'instagram-bio', contact: { email, consent: true },
    }).expect(201);

    const persisted = await prisma.surveyResponse.findUniqueOrThrow({
      where: { id: without.body.id }, include: { contact: true },
    });
    expect(persisted.otherAnswers).toEqual({ residence: precision });
    expect(persisted.contact).toBeNull();
    expect(persisted).toMatchObject({ acquisitionHorizon: null, livingArea: null, financingMode: null });
    await prisma.surveyResponse.create({
      data: { ...ANSWER, source: '', contact: { create: {
        email: 'ancien@example.invalid', consent: false, consentVersion: 'ancien',
      } } },
    });
    await prisma.surveyResponse.createMany({
      data: [
        ...Array.from({ length: 4 }, () => ({ ...ANSWER, source: 'instagram-bio' })),
        ...Array.from({ length: 5 }, () => ({ ...ANSWER, residence: 'LOME', source: null })),
      ],
    });

    const base = '/admin/surveys';
    for (const suffix of ['', '/export.csv', '/export-architecte.csv', '/export-contacts.csv']) {
      await http.get(base + suffix).expect(401);
      await http.get(base + suffix).auth(buyer, { type: 'bearer' }).expect(403);
    }

    const list = await http.get(base + '?withoutSource=true').auth(admin, { type: 'bearer' }).expect(200);
    expect(list.body).toHaveLength(7);
    expect(list.body).toEqual(expect.arrayContaining([expect.objectContaining({ otherAnswers: { residence: precision } })]));
    const internal = await http.get(base + '/export.csv?withoutSource=true').auth(admin, { type: 'bearer' }).expect(200);
    expect(internal.text).toContain(precision);
    expect(internal.text).not.toMatch(/instagram-bio|example\.invalid/);
    const architect = await http.get(base + '/export-architecte.csv?withoutSource=true').auth(admin, { type: 'bearer' }).expect(200);
    expect(architect.text).toContain('Résidence;Europe;7');
    expect(architect.text).toContain('Source;instagram-bio;5');
    expect(architect.text).not.toContain(precision);
    expect(architect.text).not.toMatch(/example\.invalid|E-mail|WhatsApp|Date \(UTC\)/);
    const contacts = await http.get(base + '/export-contacts.csv').auth(admin, { type: 'bearer' }).expect(200);
    expect(contacts.text).toContain(email);
    expect(contacts.text).not.toMatch(/ancien@example|refus@example|Ville fictive/);
    const noSourceContacts = await http.get(base + '/export-contacts.csv?withoutSource=true').auth(admin, { type: 'bearer' }).expect(200);
    expect(noSourceContacts.text.trim().split('\r\n')).toHaveLength(1);
    expect(contacts.headers['cache-control']).toBe('no-store');
  });

  it('agrège les neuf sources et déduplique les étapes et soumissions', async () => {
    const http = request(app.getHttpServer());
    const previousFlag = process.env.SURVEY_FUNNEL_ENABLED;
    const eventPath = '/survey/funnel';
    const statsPath = '/admin/surveys/funnel';
    try {
      process.env.SURVEY_FUNNEL_ENABLED = 'false';
      const disabledId = randomUUID();
      await http.post(eventPath).send({ visitId: disabledId, step: 'VISIT' }).expect(204);
      await http.post('/survey').send({ ...ANSWER, funnelVisitId: disabledId }).expect(201);
      expect(await prisma.surveyFunnelVisit.findUnique({ where: { id: disabledId } })).toBeNull();

      process.env.SURVEY_FUNNEL_ENABLED = 'true';
      const sources = [
        'instagram-bio', 'instagram-story', 'carrousel-instagram', 'facebook-groupe',
        'whatsapp', 'tiktok', 'youtube', 'ambassade', 'pub-instagram',
      ];
      const visitIds = [];
      for (const [index, source] of sources.entries()) {
        const visitId = randomUUID();
        visitIds.push(visitId);
        for (const step of ['VISIT', 'OPEN', 'OPEN', 'START', 'START']) {
          await http.post(eventPath).send({ visitId, step, source }).expect(204);
        }
        await http.post(eventPath).send({ visitId, step: 'OPEN', source: 'youtube' }).expect(204);
        const submissionKey = randomUUID();
        const email = `funnel-${index}@example.invalid`;
        const payload = {
          ...ANSWER, source, funnelVisitId: visitId, submissionKey,
          contact: index === 0 ? { email, consent: true } : null,
        };
        const [first, retry] = await Promise.all([
          http.post('/survey').send(payload).expect(201),
          http.post('/survey').send(payload).expect(201),
        ]);
        expect(retry.body.id).toBe(first.body.id);
        expect(await prisma.surveyResponse.count({ where: { submissionKey, source } })).toBe(1);
        expect(await prisma.surveyContact.count({ where: { email } })).toBe(index === 0 ? 1 : 0);
      }

      const abandonedId = randomUUID();
      const directId = randomUUID();
      const otherId = randomUUID();
      await http.post(eventPath).send({ visitId: abandonedId, step: 'START', source: 'instagram-bio' }).expect(204);
      await http.post(eventPath).send({ visitId: directId, step: 'VISIT' }).expect(204);
      await http.post(eventPath).send({ visitId: otherId, step: 'OPEN', source: 'someone@example.invalid' }).expect(204);
      await http.post(eventPath).send({ visitId: randomUUID(), step: 'CONTACT' }).expect(400);
      await http.post(eventPath).send({ visitId: randomUUID(), step: 'VISIT', email: 'blocked@example.invalid' }).expect(400);
      await prisma.surveyFunnelVisit.updateMany({
        where: { id: { in: [...visitIds, abandonedId, directId, otherId] } },
        data: { visitedAt: new Date('2026-12-01T23:59:59.000Z') },
      });
      await prisma.surveyFunnelVisit.create({ data: {
        id: randomUUID(), source: 'instagram-bio', visitedAt: new Date('2026-12-02T00:00:00.000Z'),
      } });

      const jwt = new JwtService({ secret: process.env.JWT_SECRET });
      const accounts = await Promise.all((['ADMIN', 'ACHETEUR'] as const).map((role, index) =>
        prisma.user.create({ data: {
          role, email: `funnel-${role}@example.invalid`, phone: `00000001${index}`,
          fullName: 'Compte de recette', passwordHash: 'fixture',
        } })));
      const [admin, buyer] = accounts.map(({ id }) => jwt.sign({ sub: id }));
      const query = '?from=2026-12-01&to=2026-12-01';
      await http.get(statsPath + query).expect(401);
      await http.get(statsPath + query).auth(buyer, { type: 'bearer' }).expect(403);
      await http.get(statsPath + '?from=2026-02-31').auth(admin, { type: 'bearer' }).expect(400);
      const stats = await http.get(statsPath + query).auth(admin, { type: 'bearer' }).expect(200);
      expect(stats.headers['cache-control']).toBe('no-store');
      expect(stats.body.dateBasis).toBe('visit_utc');
      expect(stats.body.enabled).toBe(true);
      expect(stats.body.rows).toHaveLength(11);
      expect(stats.body.rows).toEqual(expect.arrayContaining(sources.map((source, index) => ({
        date: '2026-12-01', source, visits: index === 0 ? 2 : 1, opened: index === 0 ? 2 : 1,
        started: index === 0 ? 2 : 1, submitted: 1, contacts: index === 0 ? 1 : 0,
        conversionRate: index === 0 ? 0.5 : 1, abandonmentRate: index === 0 ? 0.5 : 0,
      }))));
      expect(stats.body.rows).toContainEqual({
        date: '2026-12-01', source: null, visits: 1, opened: 0, started: 0, submitted: 0,
        contacts: 0, conversionRate: 0, abandonmentRate: null,
      });
      process.env.SURVEY_FUNNEL_ENABLED = 'false';
      const disabled = await http.get(statsPath + query).auth(admin, { type: 'bearer' }).expect(200);
      expect(disabled.body.enabled).toBe(false);
      expect(disabled.body.rows).toEqual(stats.body.rows);
      expect(stats.text).toContain('"source":"other"');
      expect(stats.text).not.toMatch(/example\.invalid|submissionKey|visitId/);
      expect(await prisma.surveyFunnelVisit.findUniqueOrThrow({ where: { id: otherId } })).toMatchObject({ source: 'other' });
    } finally {
      if (previousFlag === undefined) delete process.env.SURVEY_FUNNEL_ENABLED;
      else process.env.SURVEY_FUNNEL_ENABLED = previousFlag;
    }
  });
});
