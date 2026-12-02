import type { AdminSurveyEntry, SurveyDateRange, SurveyFunnelRow } from '../api';

export const CAMPAIGN_PERIOD: SurveyDateRange = { from: '2026-11-30', to: '2026-12-27' };
export const CAMPAIGN_GOALS = { submissions: 150, contacts: 30 };
const DAY_MS = 86_400_000;

type FunnelCounts = Pick<SurveyFunnelRow, 'visits' | 'opened' | 'started' | 'submitted' | 'contacts'>;
type DatedResponse = Pick<AdminSurveyEntry, 'createdAt' | 'contact'>;

const SOURCES = [
  'instagram-bio', 'instagram-story', 'carrousel-instagram', 'facebook-groupe',
  'whatsapp', 'tiktok', 'youtube', 'ambassade', 'pub-instagram', null,
] as const;

function utcDay(date: string): number {
  const time = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return NaN;
  return time;
}

export function validPeriod({ from, to }: SurveyDateRange): boolean {
  const days = (utcDay(to) - utcDay(from)) / DAY_MS;
  return days >= 0 && days < 366;
}

export function goalProgress(count: number, target: number) {
  return { rate: count / target, remaining: Math.max(0, target - count) };
}

export function percentage(value: number | null): string {
  return value === null
    ? '—'
    : new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 }).format(value);
}

export function surveyResults<T extends DatedResponse>(entries: T[], period: SurveyDateRange) {
  const selected = entries.filter(({ createdAt }) => {
    const date = createdAt.slice(0, 10);
    return date >= period.from && date <= period.to;
  });
  const daily: { date: string; submitted: number; contacts: number }[] = [];
  const byDay = new Map<string, typeof daily[number]>();
  for (let time = utcDay(period.from); time <= utcDay(period.to); time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    const day = { date, submitted: 0, contacts: 0 };
    daily.push(day);
    byDay.set(date, day);
  }

  let contacts = 0;
  for (const { createdAt, contact } of selected) {
    const day = byDay.get(createdAt.slice(0, 10));
    if (!day) continue;
    day.submitted++;
    if (contact?.consent === true && (contact.email?.trim() || contact.whatsapp?.trim())) {
      day.contacts++;
      contacts++;
    }
  }
  return { entries: selected, contacts, daily };
}

function emptyCounts(): FunnelCounts {
  return { visits: 0, opened: 0, started: 0, submitted: 0, contacts: 0 };
}

function addCounts(target: FunnelCounts, row: FunnelCounts) {
  target.visits += row.visits;
  target.opened += row.opened;
  target.started += row.started;
  target.submitted += row.submitted;
  target.contacts += row.contacts;
}

function withRates(counts: FunnelCounts) {
  return {
    ...counts,
    conversionRate: counts.visits ? counts.submitted / counts.visits : null,
    abandonmentRate: counts.started ? (counts.started - counts.submitted) / counts.started : null,
  };
}

export function aggregateFunnel(rows: SurveyFunnelRow[]) {
  const total = emptyCounts();
  const bySource = new Map<string | null, FunnelCounts>(SOURCES.map((source) => [source, emptyCounts()]));
  for (const row of rows) {
    addCounts(total, row);
    const source = bySource.has(row.source) ? row.source : 'other';
    const counts = bySource.get(source) ?? emptyCounts();
    addCounts(counts, row);
    bySource.set(source, counts);
  }
  return {
    total: withRates(total),
    sources: [...bySource.entries()].map(([source, counts]) => ({
      source,
      label: source === null ? 'Sans source' : source === 'other' ? 'Autres sources' : source,
      ...withRates(counts),
    })),
  };
}
