import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CatalogModule } from './catalog.module';
import { CatalogService } from './catalog.service';
import { ConstructionController } from '../construction/construction.controller';
import { ConstructionService } from '../construction/construction.service';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ValidationExceptionFilter } from '../../common/filters/validation-exception.filter';
import {
  cleanupTestDatabase, createProjectWithBlockAndUnits, disconnectTestPrisma, getTestPrisma,
} from '../../common/testing/test-db.helper';

const allowed = [
  { type: 'STUDIO', surface: 28 },
  { type: 'T2', surface: { min: 45, max: 52.5 } },
  { type: 'T3', surface: null },
  { type: 'T4', surface: null },
  { type: 'T5', surface: null },
];
const unavailable = {
  status: 'unavailable',
  typologies: allowed.map(({ type }) => ({ type, surface: null })),
};
const route = '/v1/catalog/study/typologies';
const forbidden = {
  statusCode: 403,
  message: 'Cette lecture est indisponible en mode étude.',
  error: 'Forbidden',
};

describe('cloisonnement HTTP du catalogue et du chantier', () => {
  let app: INestApplication;
  let catalog: CatalogService;
  let own: Awaited<ReturnType<typeof createProjectWithBlockAndUnits>>;
  let draft: Awaited<ReturnType<typeof createProjectWithBlockAndUnits>>;
  let archived: string;
  const prisma = getTestPrisma();
  const construction = { getBlockUpdates: jest.fn(), getUnitProgress: jest.fn() };
  const initialMode = process.env.MARKET_STUDY_MODE;
  const initialProject = process.env.MARKET_STUDY_PROJECT_ID;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PrismaModule, CatalogModule],
      controllers: [ConstructionController],
      providers: [{ provide: ConstructionService, useValue: construction }],
    }).overrideProvider(PrismaService).useValue(prisma).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new ValidationExceptionFilter());
    await app.init();
    catalog = app.get(CatalogService);

    const other = await createProjectWithBlockAndUnits(1);
    own = await createProjectWithBlockAndUnits(1);
    draft = await createProjectWithBlockAndUnits(1);
    await prisma.project.updateMany({
      where: { id: { in: [own.project.id, other.project.id] } },
      data: { name: 'Les Terrasses (démonstration)' },
    });
    await prisma.project.update({ where: { id: draft.project.id }, data: { status: 'BROUILLON' } });
    await prisma.unit.update({ where: { id: other.units[0].id }, data: { surface: 412 } });
    const data = { blockId: own.block.id, price: 99_999, floor: 2, photos: ['https://example.invalid/photo'] };
    await prisma.unit.createMany({ data: [
      { ...data, type: 'STUDIO', surface: 28 },
      { ...data, type: 'T2', surface: 52.5 },
      { ...data, type: 'T3', surface: -2 },
      { ...data, type: 'T4', surface: 0 },
      { ...data, type: 'COMMERCE', surface: 101 },
    ] });
    archived = (await prisma.unit.create({
      data: { ...data, type: 'T2', surface: 287, status: 'ARCHIVE' },
    })).id;
  });

  beforeEach(() => {
    process.env.MARKET_STUDY_MODE = 'true';
    process.env.MARKET_STUDY_PROJECT_ID = own.project.id;
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (initialMode === undefined) delete process.env.MARKET_STUDY_MODE;
    else process.env.MARKET_STUDY_MODE = initialMode;
    if (initialProject === undefined) delete process.env.MARKET_STUDY_PROJECT_ID;
    else process.env.MARKET_STUDY_PROJECT_ID = initialProject;
    await cleanupTestDatabase();
    await app.close();
    await disconnectTestPrisma();
  });

  it('renvoie exactement la liste blanche, y compris les objets imbriqués', async () => {
    const response = await request(app.getHttpServer()).get(route).expect('Cache-Control', 'no-store').expect(200);
    expect(response.body).toEqual({ status: 'available', typologies: allowed });
  });

  it.each([undefined, '', 'deux,projets', ' projet ', 'inconnu'])(
    'renvoie cinq surfaces nulles avec un réglage absent ou invalide (%s)', async (setting) => {
      if (setting === undefined) delete process.env.MARKET_STUDY_PROJECT_ID;
      else process.env.MARKET_STUDY_PROJECT_ID = setting;
      await request(app.getHttpServer()).get(route).expect(200, unavailable);
    },
  );

  it('ignore le projet configuré s’il est brouillon', async () => {
    process.env.MARKET_STUDY_PROJECT_ID = draft.project.id;
    await request(app.getHttpServer()).get(route).expect(200, unavailable);
  });

  it('ne transmet aucun détail interne quand Prisma échoue', async () => {
    jest.spyOn(prisma.project, 'findFirst').mockRejectedValueOnce(new Error('interne-fixture'));
    await request(app.getHttpServer()).get(route).expect('Cache-Control', 'no-store').expect(200, unavailable);
  });

  it.each(['true', 'FALSE', 'false ', '', undefined])(
    'refuse les dix routes avant le service métier, pour le mode %s', async (mode) => {
      if (mode === undefined) delete process.env.MARKET_STUDY_MODE;
      else process.env.MARKET_STUDY_MODE = mode;
      const spies = [
        jest.spyOn(catalog, 'listProjects'), jest.spyOn(catalog, 'getProject'),
        jest.spyOn(catalog, 'getProjectBlocks'), jest.spyOn(catalog, 'searchUnits'),
        jest.spyOn(catalog, 'getTypologies'), jest.spyOn(catalog, 'getUnit'),
        jest.spyOn(catalog, 'getPaymentPreview'), jest.spyOn(catalog, 'getSitePlan'),
        construction.getBlockUpdates, construction.getUnitProgress,
      ];
      const routes = new Set(['/v1/catalog/projects', '/v1/catalog/typologies', '/v1/catalog/units?limit=invalid']);
      for (const [project, block, unit] of [
        [own.project.id, own.block.id, own.units[0].id], ['inexistant', 'inexistant', 'inexistant'],
      ]) {
        routes.add('/v1/catalog/projects/' + project);
        routes.add('/v1/catalog/projects/' + project + '/blocks');
        routes.add('/v1/catalog/projects/' + project + '/site-plan');
        routes.add('/v1/catalog/units/' + unit);
        routes.add('/v1/catalog/units/' + unit + '/payment-preview');
        routes.add('/v1/construction/blocks/' + block + '/updates');
        routes.add('/v1/construction/units/' + unit + '/progress');
      }
      for (const path of routes) {
        await request(app.getHttpServer()).get(path).expect('Cache-Control', 'no-store').expect(403, forbidden);
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    },
  );

  it('conserve les lectures commerciales publiées et le filtrage des archives des fiches', async () => {
    process.env.MARKET_STUDY_MODE = 'false';
    const http = request(app.getHttpServer());
    await http.get('/v1/catalog/units/' + own.units[0].id).expect('Cache-Control', 'no-store').expect(200);
    await http.get('/v1/catalog/units/' + own.units[0].id + '/payment-preview').expect(200);
    await http.get('/v1/catalog/units/' + draft.units[0].id).expect(200, '');
    await http.get('/v1/catalog/units/' + archived).expect(200, '');
    await http.get('/v1/catalog/units/' + archived + '/payment-preview').expect(404);
    const search = await http.get('/v1/catalog/units?projectId=' + own.project.id).expect(200);
    expect(search.body.data.map((unit: { id: string }) => unit.id)).not.toContain(archived);
    await http.get(route).expect(200, { status: 'available', typologies: allowed });
  });
});
