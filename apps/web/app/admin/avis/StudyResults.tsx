import type { AdminSurveyEntry } from '../../../lib/api';
import { ATOUTS_LABELS } from '../../../lib/survey/atouts-labels';
import { computeIntentStats, rankAtouts } from '../../../lib/survey/intent-stats';
import { answerLabel, budgetLabel } from '../../../lib/survey/labels';
import { OPTIONAL_QUESTIONS } from '../../../lib/survey/questions';

function distribution(values: string[], labelFor: (value: string) => string) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ label: labelFor(value), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'fr'));
}

const OPTIONAL_FIELDS = [
  ['livingArea', 'Superficies souhaitées'],
  ['acquisitionHorizon', 'Horizons d’achat'],
  ['financingMode', 'Modes de financement'],
] as const;

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-paper/15 bg-ink-card p-4">
      <p className="text-xs text-paper/70">{label}</p>
      <p className="mt-1 font-serif text-2xl font-semibold text-paper">{value}</p>
      {hint && <p className="mt-1 text-xs text-paper/55">{hint}</p>}
    </div>
  );
}

function formatAverage(value: number | null): string {
  return value === null ? '—' : value.toFixed(2).replace('.', ',');
}

export default function StudyResults({ entries }: { entries: AdminSurveyEntry[] }) {
  const intent = computeIntentStats(entries);
  const delta = intent.delta === null ? '—'
    : `${intent.delta > 0 ? '+' : ''}${formatAverage(intent.delta)}`;
  const atouts = rankAtouts(entries).map(({ key, count }) => ({ label: ATOUTS_LABELS[key] ?? key, count }));
  const distributions = [
    { title: 'Répartition géographique', rows: distribution(entries.map((entry) => entry.residence), (value) => answerLabel('residence', value)) },
    { title: 'Motivations', rows: distribution(entries.map((entry) => entry.projectGoal), (value) => answerLabel('projectGoal', value)) },
    { title: 'Typologies recherchées', rows: distribution(entries.map((entry) => entry.size), (value) => answerLabel('size', value)) },
    {
      title: 'Budgets',
      rows: distribution(
        entries.map(({ budget, budgetCurrency }) => budget === 'UNDEFINED' ? 'XOF:UNDEFINED' : `${budgetCurrency}:${budget}`),
        (value) => {
          const [currency, budget] = value.split(':');
          return budgetLabel(budget, currency);
        },
      ),
    },
    ...OPTIONAL_FIELDS.map(([key, title]) => ({
      title,
      rows: distribution(
        entries.flatMap((entry) => entry[key] ? [entry[key]] : []),
        (value) => OPTIONAL_QUESTIONS[key].options.find((option) => option.value === value)?.label ?? value,
      ),
    })),
    {
      title: 'Principaux freins',
      rows: distribution(entries.flatMap(({ blockers }) => [...new Set(blockers)]), (value) => answerLabel('blockers', value)),
    },
    { title: 'Atouts les plus choisis', rows: atouts },
  ];

  return (
    <section aria-labelledby="study-title" className="space-y-4">
      <div>
        <h2 id="study-title" className="font-serif text-2xl">Résultats de l’étude</h2>
        <p className="mt-1 text-sm text-paper/60">{entries.length} questionnaire(s) enregistré(s) sur la période.</p>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-paper/15 bg-ink-card p-4 text-sm text-paper/70">
          Aucun questionnaire enregistré sur cette période.
        </p>
      ) : (
        <>
          {entries.length < 5 && (
            <p className="rounded-xl border border-sand/30 bg-sand/10 p-4 text-sm text-paper/80">
              Volume de réponses insuffisant pour dégager une tendance (moins de 5 questionnaires).
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {distributions.map(({ title, rows }) => (
              <div key={title} className="rounded-xl border border-paper/15 bg-ink-card p-4">
                <h3 className="text-sm font-medium">{title}</h3>
                {rows.length ? (
                  <ul className="mt-3 space-y-2 text-sm text-paper/75">
                    {rows.map(({ label, count }) => (
                      <li key={label} className="flex items-start justify-between gap-3">
                        <span>{label}</span>
                        <span className="font-mono tabular-nums">{count}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-xs text-paper/60">Aucune réponse renseignée.</p>}
              </div>
            ))}
          </div>
          <div>
            <h3 className="mb-3 text-sm font-medium">Intentions d’achat</h3>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Intention avant" value={formatAverage(intent.averageBefore)} hint={`${intent.countBefore} note(s) sur 5`} />
              <StatCard label="Intention après" value={formatAverage(intent.averageAfter)} hint={`${intent.countAfter} note(s) sur 5`} />
              <StatCard label="Écart moyen" value={delta} hint="Après − avant" />
              <StatCard label="Évolution" value={`${intent.up} ↑ · ${intent.stable} = · ${intent.down} ↓`} hint="Hausse · stable · baisse" />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
