import {
  DEFAULT_LENS_REQUIRE_ALL_64,
  DEFAULT_SCORING_SETTINGS,
  MAX_RESPONDENT_WEIGHT,
  MIN_RESPONDENT_WEIGHT,
  type BandThresholds,
  type RespondentRole,
  type RespondentWeights,
  type ScoringModel,
} from '../scoring';

export interface SettingsValueMap {
  'scoring.model': ScoringModel;
  'scoring.stepRate': number;
  'scoring.start': number;
  'scoring.cap': number;
  'scoring.floor': number;
  'scoring.partialStrength': number;
  'scoring.profileSeenMultiplier': number;
  'scoring.zeroScoreStrength': number;
  'scoring.minClearForBand': number;
  'scoring.clearWindowDays': number;
  'scoring.recheckAfterDays': number;
  'scoring.bands': BandThresholds;
  'scoring.respondentWeight': RespondentWeights;
  'lens.requireAll64': boolean;
}

export type SettingsKey = keyof SettingsValueMap;

export const DEFAULT_SETTINGS_VALUES: Readonly<SettingsValueMap> = Object.freeze({
  'scoring.model': DEFAULT_SCORING_SETTINGS.model,
  'scoring.stepRate': DEFAULT_SCORING_SETTINGS.stepRate,
  'scoring.start': DEFAULT_SCORING_SETTINGS.start,
  'scoring.cap': DEFAULT_SCORING_SETTINGS.cap,
  'scoring.floor': DEFAULT_SCORING_SETTINGS.floor,
  'scoring.partialStrength': DEFAULT_SCORING_SETTINGS.partialStrength,
  'scoring.profileSeenMultiplier': DEFAULT_SCORING_SETTINGS.profileSeenMultiplier,
  'scoring.zeroScoreStrength': DEFAULT_SCORING_SETTINGS.zeroScoreStrength,
  'scoring.minClearForBand': DEFAULT_SCORING_SETTINGS.minClearForBand,
  'scoring.clearWindowDays': DEFAULT_SCORING_SETTINGS.clearWindowDays,
  'scoring.recheckAfterDays': DEFAULT_SCORING_SETTINGS.recheckAfterDays,
  'scoring.bands': Object.freeze({ ...DEFAULT_SCORING_SETTINGS.bands }),
  'scoring.respondentWeight': Object.freeze({ ...DEFAULT_SCORING_SETTINGS.respondentWeight }),
  'lens.requireAll64': DEFAULT_LENS_REQUIRE_ALL_64,
});

export const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS_VALUES) as SettingsKey[];

const VALID_MODELS: ReadonlySet<string> = new Set<ScoringModel>(['LEGACY_SUM', 'EVIDENCE_STEP']);
const VALID_ROLES: ReadonlyArray<RespondentRole> = ['TEACHER', 'PARENT', 'FACILITATOR', 'STUDENT'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isSettingsKey(key: string): key is SettingsKey {
  return Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS_VALUES, key);
}

/**
 * Validates a setting value against Section 2 ranges.
 * Returns null if valid, or a descriptive error message if invalid.
 */
export function validateSettingValue(key: string, value: unknown): string | null {
  if (!isSettingsKey(key)) {
    return `Unknown setting key: ${key}`;
  }

  switch (key) {
    case 'scoring.model':
      if (typeof value !== 'string' || !VALID_MODELS.has(value)) {
        return 'scoring.model must be LEGACY_SUM or EVIDENCE_STEP';
      }
      return null;

    case 'scoring.stepRate':
      if (!isFiniteNumber(value) || value < 0.01 || value > 0.5) {
        return 'scoring.stepRate must be a finite number between 0.01 and 0.5';
      }
      return null;

    case 'scoring.start':
      if (!isFiniteNumber(value) || value < 0 || value > 100) {
        return 'scoring.start must be a finite number between 0 and 100';
      }
      return null;

    case 'scoring.cap':
      if (!isFiniteNumber(value) || value < 0 || value > 100) {
        return 'scoring.cap must be a finite number between 0 and 100';
      }
      return null;

    case 'scoring.floor':
      if (!isFiniteNumber(value) || value < 0 || value > 100) {
        return 'scoring.floor must be a finite number between 0 and 100';
      }
      return null;

    case 'scoring.partialStrength':
      if (!isFiniteNumber(value) || value <= 0 || value > 1) {
        return 'scoring.partialStrength must be a finite number in (0, 1]';
      }
      return null;

    case 'scoring.profileSeenMultiplier':
      if (!isFiniteNumber(value) || value < 0 || value > 1) {
        return 'scoring.profileSeenMultiplier must be a finite number between 0 and 1';
      }
      return null;

    case 'scoring.zeroScoreStrength':
      if (!isFiniteNumber(value) || value < 0 || value > 1) {
        return 'scoring.zeroScoreStrength must be a finite number between 0 and 1';
      }
      return null;

    case 'scoring.minClearForBand':
      if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 0) {
        return 'scoring.minClearForBand must be a non-negative integer';
      }
      return null;

    case 'scoring.clearWindowDays':
      if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 1) {
        return 'scoring.clearWindowDays must be a positive integer';
      }
      return null;

    case 'scoring.recheckAfterDays':
      if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 1) {
        return 'scoring.recheckAfterDays must be a positive integer';
      }
      return null;

    case 'scoring.bands': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return 'scoring.bands must be an object with GREEN, YELLOW, and LIGHT_RED thresholds';
      }
      const bands = value as Record<string, unknown>;
      const requiredKeys = ['GREEN', 'YELLOW', 'LIGHT_RED'];
      for (const bandKey of requiredKeys) {
        const threshold = bands[bandKey];
        if (!isFiniteNumber(threshold) || threshold < 0 || threshold > 100) {
          return `scoring.bands.${bandKey} must be a finite number between 0 and 100`;
        }
      }
      if (
        !(
          (bands.GREEN as number) > (bands.YELLOW as number) &&
          (bands.YELLOW as number) > (bands.LIGHT_RED as number)
        )
      ) {
        return 'scoring.bands thresholds must satisfy GREEN > YELLOW > LIGHT_RED';
      }
      return null;
    }

    case 'scoring.respondentWeight': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return `scoring.respondentWeight must be an object mapping respondent roles to weights in [${MIN_RESPONDENT_WEIGHT}, ${MAX_RESPONDENT_WEIGHT}]`;
      }
      const weights = value as Record<string, unknown>;
      for (const role of VALID_ROLES) {
        const weight = weights[role];
        if (
          !isFiniteNumber(weight) ||
          weight < MIN_RESPONDENT_WEIGHT ||
          weight > MAX_RESPONDENT_WEIGHT
        ) {
          return `scoring.respondentWeight.${role} must be a finite number between ${MIN_RESPONDENT_WEIGHT} and ${MAX_RESPONDENT_WEIGHT}`;
        }
      }
      for (const existingKey of Object.keys(weights)) {
        if (!(VALID_ROLES as readonly string[]).includes(existingKey)) {
          return `Unknown respondent role in scoring.respondentWeight: ${existingKey}`;
        }
      }
      return null;
    }

    case 'lens.requireAll64':
      if (typeof value !== 'boolean') {
        return 'lens.requireAll64 must be a boolean';
      }
      return null;
  }
}

export function cloneSettingValue<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    return { ...(value as Record<string, unknown>) } as T;
  }
  return value;
}
