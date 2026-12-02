import {
  ACQUISITION_HORIZON_LABELS, BLOCKER_VALUES, BUDGET_VALUES, FINANCING_MODE_LABELS,
  LIVING_AREA_LABELS, PREFERENCE_VALUES, PROJECT_GOAL_VALUES, REASSURANCE_VALUES,
  SIZE_VALUES, TOP_ATOUTS_VALUES, labelFor,
} from './survey.constants';

export interface SurveyCsvContact {
  email: string | null;
  whatsapp: string | null;
  consentAt: Date | null;
  consentVersion: string | null;
}

export interface SurveyCsvRow {
  createdAt: Date;
  source: string | null;
  residence: string;
  togoLink: string;
  projectGoal: string;
  preference: string;
  budget: string;
  budgetCurrency: string;
  size: string;
  acquisitionHorizon: string | null;
  livingArea: string | null;
  financingMode: string | null;
  decisionMakers: string[];
  blockers: string[];
  reassurances: string[];
  whyText: string | null;
  experienceText: string | null;
  intentBefore: number | null;
  intentAfter: number | null;
  topAtouts: string[];
  remainingBlockers: string | null;
  otherAnswers?: unknown;
}

/**
 * Neutralise l'injection de formule dans une cellule texte saisie par un
 * visiteur. Excel/LibreOffice interprètent une cellule qui commence par
 * `=`, `+`, `-`, `@`, une tabulation ou un retour chariot comme une formule :
 * on préfixe alors d'une apostrophe. Les espaces/tabulations/retours en tête
 * ne doivent pas non plus masquer une formule.
 */
const FORMULA_PREFIXES = new Set(['=', '+', '-', '@', '\t', '\r', '\n']);

function neutralizeFormula(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  const text = String(value);
  if (text.length === 0) return value;

  const first = text[0];
  if (FORMULA_PREFIXES.has(first)) return "'" + text;

  const meaningful = text.trimStart()[0];
  if (meaningful !== undefined && FORMULA_PREFIXES.has(meaningful)) {
    return "'" + text;
  }

  return value;
}

function getOtherText(row: SurveyCsvRow, key: string): string {
  if (!row.otherAnswers || typeof row.otherAnswers !== 'object') return '';
  const value = (row.otherAnswers as Record<string, unknown>)[key];
  if (typeof value !== 'string') return '';
  return neutralizeFormula(value) as string;
}

const HEADERS = [
  'Date (UTC)',
  'Source',
  'Résidence',
  'Précision de résidence',
  'Lien avec le Togo',
  'Projet',
  'Préférence',
  'Budget',
  'Devise',
  'Taille',
  'Horizon d’acquisition',
  'Superficie habitable',
  'Mode de financement',
  'Décision',
  'Précision décision (Autre)',
  'Freins',
  'Précision freins (Autre)',
  'Rassurances',
  'Précision rassurances (Autre)',
  'Pourquoi (texte)',
  'Expérience (texte)',
  'Intention avant (1-5)',
  'Intention après (1-5)',
  'Écart',
  'Atouts choisis',
  'Frein restant (texte)',
];

/**
 * Échappement CSV : séparateur `;` (Excel français), guillemets doublés,
 * cellules multi-lignes conservées entre guillemets.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[;"\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function labels(field: string, values: string[]): string {
  return values.map((value) => labelFor(field, value)).join(' | ');
}

export function toCsv(rows: SurveyCsvRow[]): string {
  const lines: string[] = [HEADERS.map(csvCell).join(';')];

  for (const row of rows) {
    lines.push(
      [
        row.createdAt.toISOString(),
        neutralizeFormula(row.source ?? '') ?? '',
        labelFor('residence', row.residence),
        getOtherText(row, 'residence'),
        labelFor('togoLink', row.togoLink),
        labelFor('projectGoal', row.projectGoal),
        labelFor('preference', row.preference),
        labelFor('budget', row.budget),
        labelFor('budgetCurrency', row.budgetCurrency),
        labelFor('size', row.size),
        closedLabel('acquisitionHorizon', Object.keys(ACQUISITION_HORIZON_LABELS), row.acquisitionHorizon),
        closedLabel('livingArea', Object.keys(LIVING_AREA_LABELS), row.livingArea),
        closedLabel('financingMode', Object.keys(FINANCING_MODE_LABELS), row.financingMode),
        labels('decisionMakers', row.decisionMakers),
        neutralizeFormula(getOtherText(row, 'decision')) ?? '',
        labels('blockers', row.blockers),
        neutralizeFormula(getOtherText(row, 'freins')) ?? '',
        labels('reassurances', row.reassurances),
        neutralizeFormula(getOtherText(row, 'reassurances')) ?? '',
        neutralizeFormula(row.whyText ?? '') ?? '',
        neutralizeFormula(row.experienceText ?? '') ?? '',
        row.intentBefore ?? '',
        row.intentAfter ?? '',
        row.intentBefore !== null && row.intentAfter !== null
          ? row.intentAfter - row.intentBefore
          : '',
        labels('topAtouts', row.topAtouts),
        neutralizeFormula(row.remainingBlockers ?? '') ?? '',
      ]
        .map(csvCell)
        .join(';'),
    );
  }

  // BOM UTF-8 : Excel reconnaît les accents sans manipulation.
  return csvDocument(lines);
}

function csvDocument(lines: string[]): string {
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function toContactsCsv(rows: SurveyCsvContact[]): string {
  const lines = ['E-mail;WhatsApp;Consentement recueilli (UTC);Version du consentement'];
  for (const { email, whatsapp, consentAt, consentVersion } of rows) {
    if (!consentAt || !(email?.trim() || whatsapp?.trim())) continue;
    lines.push([neutralizeFormula(email), neutralizeFormula(whatsapp),
      consentAt.toISOString(), neutralizeFormula(consentVersion)].map(csvCell).join(';'));
  }
  return csvDocument(lines);
}

type ArchitectRow = Pick<SurveyCsvRow, 'source' | 'residence' | 'projectGoal' | 'preference'
  | 'acquisitionHorizon' | 'livingArea' | 'financingMode'
  | 'budget' | 'size' | 'blockers' | 'reassurances' | 'topAtouts' | 'intentBefore' | 'intentAfter'>;

const MARKETING_SOURCES = new Set([
  'instagram-bio', 'instagram-story', 'carrousel-instagram', 'facebook-groupe',
  'whatsapp', 'tiktok', 'youtube', 'ambassade', 'pub-instagram',
]);
const MIN_GROUP_SIZE = 5;

function residenceRegion(residence: string): string {
  if (residence === 'LOME' || residence === 'TOGO_AUTRE') return 'Togo';
  if (residence === 'FRANCE' || residence === 'EUROPE_AUTRE') return 'Europe';
  return 'Autres régions';
}

export function toArchitectCsv(rows: ArchitectRow[]): string {
  const lines = ['Dimension;Modalité;Effectif'];
  const dimensions: [string, (row: ArchitectRow) => string[]][] = [
    ['Résidence', (row) => [residenceRegion(row.residence)]],
    ['Motivation', (row) => [closedLabel('projectGoal', PROJECT_GOAL_VALUES, row.projectGoal)]],
    ['Typologie', (row) => [closedLabel('size', SIZE_VALUES, row.size)]],
    ['Horizon d’acquisition', (row) => [closedLabel('acquisitionHorizon', Object.keys(ACQUISITION_HORIZON_LABELS), row.acquisitionHorizon)]],
    ['Superficie habitable', (row) => [closedLabel('livingArea', Object.keys(LIVING_AREA_LABELS), row.livingArea)]],
    ['Mode de financement', (row) => [closedLabel('financingMode', Object.keys(FINANCING_MODE_LABELS), row.financingMode)]],
    ['Budget', (row) => [closedLabel('budget', BUDGET_VALUES, row.budget)]],
    ['Préférence', (row) => [closedLabel('preference', PREFERENCE_VALUES, row.preference)]],
    ['Freins', (row) => row.blockers.map((value) => closedLabel('blockers', BLOCKER_VALUES, value))],
    ['Rassurances', (row) => row.reassurances.map((value) => closedLabel('reassurances', REASSURANCE_VALUES, value))],
    ['Atouts', (row) => row.topAtouts.map((value) => closedLabel('topAtouts', TOP_ATOUTS_VALUES, value))],
    ['Intention avant (1-5)', (row) => intentLabel(row.intentBefore)],
    ['Intention après (1-5)', (row) => intentLabel(row.intentAfter)],
    ['Source', (row) => [row.source ? (MARKETING_SOURCES.has(row.source) ? row.source : 'Autres sources') : 'Sans source']],
  ];

  for (const [dimension, values] of dimensions) {
    const counts = new Map<string, number>();
    for (const row of rows) {
      for (const value of new Set(values(row))) {
        if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    for (const [value, count] of [...counts].sort(([a], [b]) => a.localeCompare(b, 'fr'))) {
      if (count < MIN_GROUP_SIZE || rows.length - count < MIN_GROUP_SIZE) continue;
      lines.push([dimension, value, count].map(csvCell).join(';'));
    }
  }
  return csvDocument(lines);
}

function closedLabel(field: string, allowed: readonly string[], value: string | null): string {
  return value !== null && allowed.includes(value) ? labelFor(field, value) : '';
}

function intentLabel(value: number | null): string[] {
  return value !== null && [1, 2, 3, 4, 5].includes(value) ? [String(value)] : [];
}
