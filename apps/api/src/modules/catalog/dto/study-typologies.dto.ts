import { UnitType } from '@prisma/client';

export const STUDY_TYPOLOGY_CODES = [
  UnitType.STUDIO, UnitType.T2, UnitType.T3, UnitType.T4, UnitType.T5,
] as const;

export type StudyTypologyCode = (typeof STUDY_TYPOLOGY_CODES)[number];
export type StudySurface = number | { min: number; max: number } | null;

export interface StudyTypologiesDto {
  status: 'available' | 'unavailable';
  typologies: { type: StudyTypologyCode; surface: StudySurface }[];
}
