import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { MARKETING_SOURCES, sanitizeSource } from './survey.constants';

const EARLY_STEPS = ['VISIT', 'OPEN', 'START'] as const;
type FunnelStep = typeof EARLY_STEPS[number] | 'SUBMIT' | 'CONTACT';

export class SurveyFunnelEventDto {
  @IsUUID('4')
  visitId!: string;

  @IsIn(EARLY_STEPS)
  step!: typeof EARLY_STEPS[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;
}

export class SurveyFunnelStatsDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export function funnelEnabled(): boolean {
  return process.env.SURVEY_FUNNEL_ENABLED === 'true';
}

export async function recordFunnelStep(
  db: Prisma.TransactionClient,
  visitId: string,
  rawSource: string | null | undefined,
  step: FunnelStep,
) {
  const cleaned = sanitizeSource(rawSource);
  const source = cleaned && !MARKETING_SOURCES.has(cleaned) ? 'other' : cleaned;
  const now = new Date();
  const opened = step !== 'VISIT' ? now : null;
  const started = step === 'START' || step === 'SUBMIT' || step === 'CONTACT' ? now : null;
  const submitted = step === 'SUBMIT' || step === 'CONTACT' ? now : null;
  const contacted = step === 'CONTACT' ? now : null;

  await db.$executeRaw`
    INSERT INTO "survey_funnel_visits"
      ("id", "source", "visitedAt", "openedAt", "startedAt", "submittedAt", "contactedAt")
    VALUES
      (${visitId}::uuid, ${source}, ${now}, ${opened}, ${started}, ${submitted}, ${contacted})
    ON CONFLICT ("id") DO UPDATE SET
      "source" = CASE WHEN "survey_funnel_visits"."submittedAt" IS NULL
        THEN COALESCE("survey_funnel_visits"."source", EXCLUDED."source")
        ELSE "survey_funnel_visits"."source" END,
      "openedAt" = COALESCE("survey_funnel_visits"."openedAt", EXCLUDED."openedAt"),
      "startedAt" = COALESCE("survey_funnel_visits"."startedAt", EXCLUDED."startedAt"),
      "submittedAt" = COALESCE("survey_funnel_visits"."submittedAt", EXCLUDED."submittedAt"),
      "contactedAt" = CASE WHEN "survey_funnel_visits"."submittedAt" IS NULL
        THEN EXCLUDED."contactedAt" ELSE "survey_funnel_visits"."contactedAt" END
  `;
}

interface FunnelCounts {
  date: string;
  source: string | null;
  visits: number;
  opened: number;
  started: number;
  submitted: number;
  contacts: number;
}

const DAY_MS = 86_400_000;

function utcDay(text: string): Date {
  const parsed = new Date(`${text}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw new BadRequestException('Date de statistiques invalide.');
  }
  return parsed;
}

export async function getFunnelStats(db: Prisma.TransactionClient, query: SurveyFunnelStatsDto) {
  const today = new Date().toISOString().slice(0, 10);
  const to = utcDay(query.to ?? today);
  const from = query.from ? utcDay(query.from) : new Date(to.getTime() - 29 * DAY_MS);
  const end = new Date(to.getTime() + DAY_MS);
  if (from > to || end.getTime() - from.getTime() > 366 * DAY_MS) {
    throw new BadRequestException('La période doit contenir de 1 à 366 jours.');
  }

  const rows = await db.$queryRaw<FunnelCounts[]>`
    SELECT to_char("visitedAt", 'YYYY-MM-DD') AS date, source,
      count(*)::int AS visits,
      count("openedAt")::int AS opened,
      count("startedAt")::int AS started,
      count("submittedAt")::int AS submitted,
      count("contactedAt")::int AS contacts
    FROM "survey_funnel_visits"
    WHERE "visitedAt" >= ${from} AND "visitedAt" < ${end}
    GROUP BY 1, 2 ORDER BY 1, 2
  `;
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    dateBasis: 'visit_utc',
    enabled: funnelEnabled(),
    rows: rows.map((row) => ({
      ...row,
      conversionRate: row.submitted / row.visits,
      abandonmentRate: row.started > 0 ? (row.started - row.submitted) / row.started : null,
    })),
  };
}
