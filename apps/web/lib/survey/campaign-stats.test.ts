import { describe, expect, it } from 'vitest';
import type { SurveyFunnelRow } from '../api';
import {
  aggregateFunnel, CAMPAIGN_PERIOD, goalProgress, percentage, surveyResults, validPeriod,
} from './campaign-stats';

const ROW: SurveyFunnelRow = {
  date: '2026-11-30', source: 'instagram-bio', visits: 100, opened: 60, started: 40,
  submitted: 20, contacts: 8, conversionRate: 0.2, abandonmentRate: 0.5,
};

describe('tableau de pilotage', () => {
  it('valide les dates inclusives et la limite de 366 jours de l’API', () => {
    expect(validPeriod(CAMPAIGN_PERIOD)).toBe(true);
    expect(validPeriod({ from: '2026-12-01', to: '2026-12-01' })).toBe(true);
    expect(validPeriod({ from: '2026-01-01', to: '2027-01-01' })).toBe(true);
    expect(validPeriod({ from: '2026-01-01', to: '2027-01-02' })).toBe(false);
    expect(validPeriod({ from: '2026-12-02', to: '2026-12-01' })).toBe(false);
    expect(validPeriod({ from: '2026-02-31', to: '2026-12-01' })).toBe(false);
  });

  it('calcule les objectifs et le graphique d’après les réponses, avec jours sans données', () => {
    const voluntary = { email: 'fictif@example.invalid', whatsapp: null, consent: true };
    const results = surveyResults([
      { createdAt: '2026-11-29T23:59:59Z', contact: voluntary },
      { createdAt: '2026-11-30T00:00:00Z', contact: voluntary },
      { createdAt: '2026-11-30T23:59:59Z', contact: { ...voluntary, consent: false } },
      { createdAt: '2026-12-27T23:59:59Z', contact: { ...voluntary, email: '' } },
      { createdAt: '2026-12-28T00:00:00Z', contact: null },
    ], CAMPAIGN_PERIOD);
    expect(results.entries).toHaveLength(3);
    expect(results.contacts).toBe(1);
    expect(results.daily).toHaveLength(28);
    expect(results.daily[0]).toEqual({ date: '2026-11-30', submitted: 2, contacts: 1 });
    expect(results.daily[1]).toEqual({ date: '2026-12-01', submitted: 0, contacts: 0 });
    expect(results.daily.at(-1)).toEqual({ date: '2026-12-27', submitted: 1, contacts: 0 });
    expect(goalProgress(30, 150)).toEqual({ rate: 0.2, remaining: 120 });
    expect(goalProgress(35, 30)).toEqual({ rate: 35 / 30, remaining: 0 });
  });

  it('recalcule les taux à partir des effectifs agrégés', () => {
    const rollup = aggregateFunnel([
      ROW,
      { ...ROW, date: '2026-12-01', visits: 10, opened: 6, started: 5, submitted: 5, contacts: 2,
        conversionRate: 0.5, abandonmentRate: 0 },
      { ...ROW, source: null, visits: 5, opened: 0, started: 0, submitted: 0, contacts: 0,
        conversionRate: 0, abandonmentRate: null },
    ]);
    expect(rollup.total).toMatchObject({
      visits: 115, opened: 66, started: 45, submitted: 25, contacts: 10,
      conversionRate: 25 / 115, abandonmentRate: 20 / 45,
    });
    expect(rollup.sources).toHaveLength(10);
    expect(rollup.sources).toContainEqual(expect.objectContaining({ source: null, visits: 5, abandonmentRate: null }));
    expect(rollup.sources).toContainEqual(expect.objectContaining({ source: 'instagram-bio', visits: 110, conversionRate: 25 / 110 }));
  });

  it('gère les dénominateurs nuls et distingue les autres sources', () => {
    expect(aggregateFunnel([]).total).toMatchObject({ visits: 0, conversionRate: null, abandonmentRate: null });
    expect(percentage(null)).toBe('—');
    expect(percentage(0)).toMatch(/^0\s*%$/);
    expect(aggregateFunnel([{ ...ROW, source: 'other' }]).sources).toContainEqual(
      expect.objectContaining({ source: 'other', label: 'Autres sources', submitted: 20 }),
    );
  });
});
