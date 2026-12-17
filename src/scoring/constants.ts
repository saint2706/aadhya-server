import {
  INTELLIGENCE_ATTRIBUTE_LABELS,
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_LEGACY,
  INTELLIGENCE_KEY_TO_LENS_DOMAIN,
  LEGACY_INTELLIGENCE_KEYS,
  LEGACY_TO_INTELLIGENCE_KEY,
  LENS_DOMAIN_CODES,
  LENS_DOMAIN_TO_INTELLIGENCE_KEY,
  lensDomainToIntelligenceKey,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
  type LegacyIntelligenceKey,
  type LensDomainCode,
} from '../constants/intelligence.constants';
import type { BandMetadata, ScoringBand, ScoringSettings } from './types';

export {
  INTELLIGENCE_ATTRIBUTE_LABELS,
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_LEGACY,
  INTELLIGENCE_KEY_TO_LENS_DOMAIN,
  LEGACY_INTELLIGENCE_KEYS,
  LEGACY_TO_INTELLIGENCE_KEY,
  LENS_DOMAIN_CODES,
  LENS_DOMAIN_TO_INTELLIGENCE_KEY,
  lensDomainToIntelligenceKey,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
  type LegacyIntelligenceKey,
  type LensDomainCode,
};

export const MS_PER_DAY = 86_400_000;

export const MIN_RESPONDENT_WEIGHT = 0.1;
export const MAX_RESPONDENT_WEIGHT = 2;

export const DEFAULT_LENS_REQUIRE_ALL_64 = true;

export const DEFAULT_SCORING_SETTINGS: Readonly<ScoringSettings> = Object.freeze({
  model: 'LEGACY_SUM',
  stepRate: 0.1,
  start: 50,
  cap: 95,
  floor: 5,
  partialStrength: 0.5,
  profileSeenMultiplier: 0.5,
  zeroScoreStrength: 0.5,
  minClearForBand: 5,
  clearWindowDays: 365,
  recheckAfterDays: 182,
  bands: Object.freeze({
    GREEN: 70,
    YELLOW: 50,
    LIGHT_RED: 30,
  }),
  respondentWeight: Object.freeze({
    TEACHER: 1,
    PARENT: 1,
    FACILITATOR: 1,
    STUDENT: 1,
  }),
});

export const BAND_METADATA: Readonly<Record<ScoringBand, Readonly<BandMetadata>>> = Object.freeze({
  UNDER_RESEARCH: Object.freeze({
    code: 'UNDER_RESEARCH',
    label: 'Under Research',
    guidance: 'More observations needed before showing a band.',
  }),
  GREEN: Object.freeze({
    code: 'GREEN',
    label: 'Strong',
    guidance: 'Dominant in EBA settings. Prioritise for pathway planning.',
  }),
  YELLOW: Object.freeze({
    code: 'YELLOW',
    label: 'Emerging',
    guidance: 'Emerging strength. Support with EBA activities; re-assess in 6 months.',
  }),
  LIGHT_RED: Object.freeze({
    code: 'LIGHT_RED',
    label: 'Limited',
    guidance: 'Little seen so far. Try other settings or allow more time.',
  }),
  RED: Object.freeze({
    code: 'RED',
    label: 'Not yet dominant',
    guidance: 'Not a leading area for now. Not a deficit; re-assess later.',
  }),
});
