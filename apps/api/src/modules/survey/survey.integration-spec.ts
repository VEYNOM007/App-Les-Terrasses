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
});
