export const STUDY_TYPOLOGIES = [
  { type: 'STUDIO', label: 'Studio', description: 'Un espace compact et fonctionnel.' },
  { type: 'T2', label: 'Appartement T2', description: 'Un espace de vie adapté à une personne ou à un couple.' },
  { type: 'T3', label: 'Appartement T3', description: 'Une typologie adaptée aux besoins d’une petite famille.' },
  { type: 'T4', label: 'Appartement T4', description: 'Un espace de vie familial plus généreux.' },
  { type: 'T5', label: 'Appartement T5', description: 'Une typologie destinée aux familles recherchant davantage d’espace.' },
] as const;

export type StudyType = (typeof STUDY_TYPOLOGIES)[number]['type'];
export type StudySurface = number | { min: number; max: number } | null;
export type StudyTypology = (typeof STUDY_TYPOLOGIES)[number] & { surface: StudySurface };

export interface StudyTypologiesResponse {
  status: 'available' | 'unavailable';
  typologies: { type: StudyType; surface: StudySurface }[];
}


export function presentStudyTypologies(response?: StudyTypologiesResponse): StudyTypology[] {
  return STUDY_TYPOLOGIES.map((typology) => ({
    ...typology,
    surface: response?.typologies.find(({ type }) => type === typology.type)?.surface ?? null,
  }));
}

const surfaceNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 20 });

export function studySurfaceLabel(surface: StudyTypology['surface']): string {
  if (!surface) return 'Surface indicative à préciser';
  if (typeof surface === 'number') return `Surface indicative · ${surfaceNumber.format(surface)} m²`;
  const min = surfaceNumber.format(surface.min);
  return `Surface indicative · ${min} à ${surfaceNumber.format(surface.max)} m²`;
}
