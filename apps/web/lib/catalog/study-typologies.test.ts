import { describe, expect, it } from 'vitest';
import { presentStudyTypologies, studySurfaceLabel } from './study-typologies';

describe('présentation des typologies en étude', () => {
  it('conserve les cinq titres éditoriaux en l’absence de données', () => {
    const types = presentStudyTypologies();
    expect(types.map(({ type, label }) => ({ type, label }))).toEqual([
      { type: 'STUDIO', label: 'Studio' },
      { type: 'T2', label: 'Appartement T2' },
      { type: 'T3', label: 'Appartement T3' },
      { type: 'T4', label: 'Appartement T4' },
      { type: 'T5', label: 'Appartement T5' },
    ]);
    expect(types.every(({ surface }) => surface === null)).toBe(true);
  });

  it('associe les surfaces par code indépendamment de l’ordre du contrat', () => {
    const types = presentStudyTypologies({
      status: 'available',
      typologies: [{ type: 'T3', surface: { min: 64, max: 69 } }, { type: 'STUDIO', surface: 28 }],
    });
    expect(types.map(({ surface }) => studySurfaceLabel(surface))).toEqual([
      'Surface indicative · 28 m²', 'Surface indicative à préciser',
      'Surface indicative · 64 à 69 m²', 'Surface indicative à préciser',
      'Surface indicative à préciser',
    ]);
  });
});
