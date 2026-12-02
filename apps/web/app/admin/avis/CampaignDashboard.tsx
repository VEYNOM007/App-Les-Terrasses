'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { fetchSurveyFunnel, type AdminSurveyEntry, type SurveyDateRange } from '../../../lib/api';
import {
  aggregateFunnel, CAMPAIGN_GOALS, CAMPAIGN_PERIOD, goalProgress,
  percentage, surveyResults, validPeriod,
} from '../../../lib/survey/campaign-stats';
import StudyResults, { StatCard } from './StudyResults';

const COUNT_COLUMNS = [
  ['visits', 'Visites'],
  ['opened', 'Ouvertures'],
  ['started', 'Débuts'],
  ['submitted', 'Soumissions'],
  ['contacts', 'Contacts volontaires'],
] as const;
const FUNNEL_LABELS = {
  visits: 'Visites mesurées',
  opened: 'Questionnaires ouverts',
  started: 'Questionnaires commencés',
  submitted: 'Questionnaires terminés',
  contacts: 'Contacts volontaires',
  conversionRate: 'Taux de conversion',
  abandonmentRate: 'Taux d’abandon',
} as const;
const RATE_COLUMNS = [
  ['conversionRate', 'Conversion'],
  ['abandonmentRate', 'Abandon'],
] as const;
const COLUMNS = [...COUNT_COLUMNS, ...RATE_COLUMNS] as const;
type SortKey = 'label' | typeof COLUMNS[number][0];
type SourceRows = ReturnType<typeof aggregateFunnel>['sources'];
type FunnelData = Awaited<ReturnType<typeof fetchSurveyFunnel>>;
type LoadResult = { key: string; data: FunnelData } | { key: string; error: true };

const DATE_LABEL = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function dateLabel(date: string): string {
  return DATE_LABEL.format(new Date(`${date}T00:00:00Z`));
}

function GoalCard({ label, count, target }: { label: string; count: number; target: number }) {
  const { remaining, rate } = goalProgress(count, target);
  return (
    <div className="rounded-xl border border-paper/15 bg-ink-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-medium">{label}</h3>
        <span className="text-sm font-semibold tabular-nums text-sand">{percentage(rate)}</span>
      </div>
      <p className="mt-2 font-serif text-3xl font-semibold tabular-nums">
        {count} <span className="text-lg font-normal text-paper/60">/ {target}</span>
      </p>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(count, target)}
        aria-valuetext={`${count} sur ${target}`}
        className="mt-3 h-2 overflow-hidden rounded-full bg-paper/10"
      >
        <div className="h-full rounded-full bg-lagoon-light" style={{ width: `${Math.min(rate * 100, 100)}%` }} />
      </div>
      <p className="mt-3 text-xs text-paper/70">{remaining === 0 ? 'Objectif atteint' : `${remaining} à obtenir`}</p>
    </div>
  );
}

function SourceTable({ sources }: { sources: SourceRows }) {
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: 'visits', ascending: false });
  const rows = [...sources].sort((a, b) => {
    const tie = a.label.localeCompare(b.label, 'fr');
    if (sort.key === 'label') return sort.ascending ? tie : -tie;
    const left = a[sort.key];
    const right = b[sort.key];
    if (left === null || right === null) return left === right ? tie : left === null ? 1 : -1;
    return (sort.ascending ? left - right : right - left) || tie;
  });

  function header(key: SortKey, label: string) {
    const active = sort.key === key;
    return (
      <th key={key} scope="col" aria-sort={active ? (sort.ascending ? 'ascending' : 'descending') : undefined}
        className={`whitespace-nowrap px-3 py-2.5 ${key === 'label' ? 'text-left' : 'text-right'}`}>
        <button type="button" className="rounded px-1 py-1 text-paper/85 hover:text-sand focus-visible:outline focus-visible:outline-sand"
          onClick={() => setSort({ key, ascending: active ? !sort.ascending : key === 'label' })}>
          {label} <span aria-hidden="true" className={active ? 'text-sand' : 'text-paper/45'}>
            {active ? (sort.ascending ? '↑' : '↓') : '↕'}
          </span>
        </button>
      </th>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-paper/15 bg-ink-card" tabIndex={0} role="region" aria-label="Performance par source">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Performance marketing par source</caption>
        <thead className="border-b border-paper/15 bg-paper/5">
          <tr>{header('label', 'Source')}{COLUMNS.map(([key, label]) => header(key, label))}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.source ?? 'direct'} className="border-b border-paper/10 last:border-b-0">
              <th scope="row" className="whitespace-nowrap px-4 py-2.5 text-left font-medium">{row.label}</th>
              {COUNT_COLUMNS.map(([key]) => <td key={key} className="px-4 py-2.5 text-right tabular-nums">{row[key]}</td>)}
              {RATE_COLUMNS.map(([key]) => <td key={key} className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{percentage(row[key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DailyChart({ daily }: { daily: ReturnType<typeof surveyResults>['daily'] }) {
  const peak = Math.max(0, ...daily.map((day) => day.submitted));
  return (
    <section aria-labelledby="daily-title" className="space-y-3">
      <div>
        <h2 id="daily-title" className="font-serif text-2xl">Évolution quotidienne</h2>
        <p className="mt-1 text-sm text-paper/60">D’après la date d’enregistrement des réponses (UTC).</p>
      </div>
      {peak === 0 ? (
        <p className="rounded-xl border border-paper/15 bg-ink-card p-4 text-sm text-paper/70">Aucune réponse sur cette période.</p>
      ) : (
        <div className="rounded-xl border border-paper/15 bg-ink-card p-4 sm:p-5">
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-paper/80">
            <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-sand" />Questionnaires complétés</span>
            <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-lagoon-light" />Contacts volontaires</span>
          </div>
          <div tabIndex={0} role="region" aria-label="Graphique quotidien, défilement horizontal"
            className="mt-4 overflow-x-auto pb-2">
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${daily.length}, minmax(26px, 1fr))` }}>
              {daily.map(({ date, submitted, contacts }, index) => {
                const label = `${dateLabel(date)} · ${submitted} questionnaire(s), ${contacts} contact(s)`;
                return (
                  <div key={date} role="img" aria-label={label} title={label}>
                    <div className="flex h-28 items-end justify-center gap-0.5 border-b border-paper/20">
                      <span className="w-2 rounded-t-sm bg-sand" style={{ height: `${submitted / peak * 100}%` }} />
                      <span className="w-2 rounded-t-sm bg-lagoon-light" style={{ height: `${contacts / peak * 100}%` }} />
                    </div>
                    <div className="mt-2 h-4 whitespace-nowrap text-[10px] text-paper/65" aria-hidden="true">
                      {index % 7 === 0 ? dateLabel(date) : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default function CampaignDashboard({ entries, loading, error, refreshKey }: {
  entries: AdminSurveyEntry[];
  loading: boolean;
  error: string;
  refreshKey: number;
}) {
  const [period, setPeriod] = useState(CAMPAIGN_PERIOD);
  const [draft, setDraft] = useState(CAMPAIGN_PERIOD);
  const [dateError, setDateError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<LoadResult>();
  const loadKey = `${period.from}/${period.to}/${refreshKey}/${retry}`;
  const current = result?.key === loadKey ? result : undefined;
  const data = current && 'data' in current ? current.data : undefined;
  const funnel = useMemo(() => data?.rows.length ? aggregateFunnel(data.rows) : undefined, [data]);
  const study = useMemo(() => surveyResults(entries, period), [entries, period]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchSurveyFunnel(period, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ key: loadKey, data }); },
      () => { if (!controller.signal.aborted) setResult({ key: loadKey, error: true }); },
    );
    return () => controller.abort();
  }, [period, loadKey]);

  function applyPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isValid = validPeriod(draft);
    setDateError(!isValid);
    if (isValid && (draft.from !== period.from || draft.to !== period.to)) setPeriod(draft);
  }

  return (
    <div id="campaign-dashboard" className="mt-8 min-w-0 space-y-8">
      <section aria-labelledby="campaign-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="campaign-title" className="font-serif text-2xl">Objectifs de campagne</h2>
            <p className="mt-1 text-sm text-paper/65">{dateLabel(period.from)} au {dateLabel(period.to)} · Dates UTC</p>
          </div>
          <form onSubmit={applyPeriod} className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            {([['from', 'Du'], ['to', 'Au']] as const).map(([field, label]) => (
              <label key={field} className="grid min-w-0 flex-1 gap-1 text-xs text-paper/70 sm:flex-none">
                {label}
                <input type="date" value={draft[field]} required
                  onChange={(event) => {
                    setDateError(false);
                    setDraft({ ...draft, [field]: event.target.value });
                  }}
                  className="min-w-0 rounded-lg border border-paper/20 bg-ink-card px-2 py-2 text-paper [color-scheme:dark] focus-visible:outline-sand sm:px-3"
                />
              </label>
            ))}
            <button type="submit" className="rounded-lg border border-sand/50 bg-sand/10 px-3 py-2 text-xs font-medium text-sand hover:bg-sand/20">
              Appliquer
            </button>
            {dateError && <p role="alert" className="w-full text-xs text-laterite-light">Choisissez une période valide de 1 à 366 jours.</p>}
          </form>
        </div>
        {!loading && !error && (
          <div className="grid gap-3 sm:grid-cols-2">
            <GoalCard label="Questionnaires complétés" count={study.entries.length} target={CAMPAIGN_GOALS.submissions} />
            <GoalCard label="Contacts volontaires" count={study.contacts} target={CAMPAIGN_GOALS.contacts} />
          </div>
        )}
      </section>

      <section aria-labelledby="funnel-title" className="space-y-4">
        <div>
          <h2 id="funnel-title" className="font-serif text-2xl">Tunnel de conversion</h2>
          <p className="mt-1 text-sm text-paper/65">
            Cohortes par date de visite (UTC). Les visites comptent des parcours d’onglet. L’abandon des cohortes récentes reste provisoire.
          </p>
        </div>
        {!current && <p role="status" className="text-sm text-paper/70">Chargement du tunnel…</p>}
        {current && 'error' in current && (
          <div role="alert" className="rounded-xl border border-laterite/40 bg-laterite/10 p-4 text-sm">
            Impossible de charger le tunnel.{' '}
            <button type="button" className="text-laterite-light underline underline-offset-2"
              onClick={() => setRetry((previous) => previous + 1)}>Réessayer le chargement du tunnel</button>
          </div>
        )}
        {data && !data.enabled && (
          <p className="rounded-xl border border-paper/15 bg-ink-card p-4 text-sm text-paper/80">
            Tracking désactivé. {funnel ? 'Les chiffres ci-dessous proviennent des visites déjà mesurées.' : 'Les résultats issus du questionnaire restent accessibles.'}
          </p>
        )}
        {data && !funnel && data.enabled && <p className="text-sm text-paper/70">Aucune visite mesurée sur cette période.</p>}
        {funnel && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {COUNT_COLUMNS.map(([key]) => (
              <StatCard key={key} label={FUNNEL_LABELS[key]} value={String(funnel.total[key])} />
            ))}
            {RATE_COLUMNS.map(([key]) => <StatCard key={key} label={FUNNEL_LABELS[key]} value={percentage(funnel.total[key])} />)}
          </div>
        )}
      </section>

      {funnel && (
        <section aria-labelledby="source-title" className="space-y-3">
          <h2 id="source-title" className="font-serif text-2xl">Performance par source</h2>
          <SourceTable sources={funnel.sources} />
        </section>
      )}

      {loading && <p role="status" className="text-sm text-paper/70">Chargement des réponses…</p>}
      {error && <p role="alert" className="text-sm text-laterite-light">Impossible de charger les objectifs et les résultats de l’étude. Utilisez « Actualiser » pour réessayer.</p>}
      {!loading && !error && (
        <>
          <DailyChart daily={study.daily} />
          <StudyResults entries={study.entries} />
        </>
      )}
    </div>
  );
}
