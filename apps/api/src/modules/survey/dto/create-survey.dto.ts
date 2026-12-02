import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Validate,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export const ALLOWED_OTHER_ANSWERS_KEYS = new Set(['decision', 'freins', 'reassurances', 'residence']);

@ValidatorConstraint({ name: 'OtherAnswersConstraint', async: false })
export class OtherAnswersConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value !== 'object' || Array.isArray(value)) return false;
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length > ALLOWED_OTHER_ANSWERS_KEYS.size) return false;
    for (const key of keys) {
      if (!ALLOWED_OTHER_ANSWERS_KEYS.has(key)) return false;
      const v = obj[key];
      if (typeof v !== 'string') return false;
      if (v.length > 200) return false;
    }
    return true;
  }

  defaultMessage(): string {
    return 'otherAnswers accepte les clés decision, freins, reassurances et residence, avec des textes de 200 caractères maximum.';
  }
}
import {
  ACQUISITION_HORIZON_LABELS,
  FINANCING_MODE_LABELS,
  LIVING_AREA_LABELS,
  BLOCKER_VALUES,
  BUDGET_CURRENCY_VALUES,
  BUDGET_VALUES,
  DECISION_MAKER_VALUES,
  PREFERENCE_VALUES,
  PROJECT_GOAL_VALUES,
  REASSURANCE_VALUES,
  RESIDENCE_VALUES,
  SIZE_VALUES,
  TOGO_LINK_VALUES,
  TOP_ATOUTS_VALUES,
} from '../survey.constants';

export class SurveyContactDto {
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^\+?[\d\s().-]{7,20}$/, {
    message: 'Numéro WhatsApp invalide.',
  })
  whatsapp?: string | null;

  @IsBoolean()
  consent!: boolean;
}

export class CreateSurveyDto {
  @IsOptional()
  @IsUUID('4')
  submissionKey?: string;

  @IsOptional()
  @IsUUID('4')
  funnelVisitId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsString()
  @IsIn([...RESIDENCE_VALUES])
  residence!: string;

  @IsString()
  @IsIn([...TOGO_LINK_VALUES])
  togoLink!: string;

  @IsString()
  @IsIn([...PROJECT_GOAL_VALUES])
  projectGoal!: string;

  @IsString()
  @IsIn([...PREFERENCE_VALUES])
  preference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  whyText?: string | null;

  @IsString()
  @IsIn([...BUDGET_VALUES])
  budget!: string;

  @IsString()
  @IsIn([...BUDGET_CURRENCY_VALUES])
  budgetCurrency!: 'XOF' | 'EUR';

  @IsString()
  @IsIn([...SIZE_VALUES])
  size!: string;

  @IsOptional()
  @IsIn(Object.keys(ACQUISITION_HORIZON_LABELS))
  acquisitionHorizon?: string;

  @IsOptional()
  @IsIn(Object.keys(LIVING_AREA_LABELS))
  livingArea?: string;

  @IsOptional()
  @IsIn(Object.keys(FINANCING_MODE_LABELS))
  financingMode?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @IsIn([...DECISION_MAKER_VALUES], { each: true })
  decisionMakers!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @IsIn([...BLOCKER_VALUES], { each: true })
  blockers!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsString({ each: true })
  @IsIn([...REASSURANCE_VALUES], { each: true })
  reassurances!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1200)
  experienceText?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => SurveyContactDto)
  contact?: SurveyContactDto | null;

  @IsOptional()
  @IsIn([1, 2, 3, 4, 5])
  intentBefore?: number;

  @IsOptional()
  @IsIn([1, 2, 3, 4, 5])
  intentAfter?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @IsIn([...TOP_ATOUTS_VALUES], { each: true })
  topAtouts?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  remainingBlockers?: string | null;

  @IsOptional()
  @IsObject()
  @Validate(OtherAnswersConstraint)
  otherAnswers?: Record<string, string>;
}
