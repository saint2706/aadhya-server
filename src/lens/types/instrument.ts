/**
 * URF-locked ZERO_FLOOR_V1 single-assessment and Project O domain types for aadhya-server.
 * Experimental Tier 1 psychometric diagnostics and multi-view profile types remain in lens-aadhya
 * pending URF sign-off on Q2, Q3, and Q6.
 * Owners: AB (Data & Contract), SRS (Scoring & Validity), ANA (Instrument).
 */

export type DomainCode = 'L' | 'LM' | 'S' | 'BK' | 'M' | 'IP' | 'IA' | 'N';

/** Fixed tie-break display order per Tech Spec §6.2. */
export const DOMAIN_ORDER: readonly DomainCode[] = [
  'L',
  'LM',
  'S',
  'BK',
  'M',
  'IP',
  'IA',
  'N',
] as const;

export type EbaAnchor = 'ENVIRONMENT' | 'BIODIVERSITY' | 'AGRICULTURE';

export type NepStage = 'Foundational' | 'Preparatory' | 'Middle' | 'Secondary' | 'Post-Secondary';

export type LivelihoodStage = 'young' | 'getting_ready' | 'ready';

export type InstrumentFormat = 'TEXT' | 'PICTORIAL' | 'AUDIO' | 'OBSERVATION';

export type RespondentRole = 'SELF' | 'TEACHER' | 'PARENT' | 'FACILITATOR';

export type BandCode = 'GREEN' | 'YELLOW' | 'LIGHT_RED' | 'RED';

export type ResponseCode = 1 | 2 | 3 | 4 | 5;

export type LanguageCode = 'en' | 'mr' | 'kok';

export interface LocalizedText {
  en: string;
  mr?: string;
  kok?: string;
}

export interface InstrumentDefinition {
  code: string;
  version: string;
  respondentType: 'SELF' | 'OBSERVER';
  name: LocalizedText;
  languages: LanguageCode[];
  translationStatus?: Record<string, string>;
  itemsPerScreen: number;
  format: InstrumentFormat;
  respondents?: RespondentRole[];
  stages: NepStage[];
  maxPointsPerDomain: number;
  scoringRule?: string;
}

export interface DomainDefinition {
  code: DomainCode;
  name: LocalizedText;
}

export interface ResponseScaleEntry {
  code: ResponseCode;
  points: number;
  label: LocalizedText;
}

export interface BandDefinition {
  code: BandCode;
  minAvgCode: number;
  maxAvgCode: number;
  inclusiveMax: boolean;
  label: string;
  guidance: string;
  color?: string;
}

export interface InstrumentItem {
  itemKey: string;
  domainCode: DomainCode;
  ebaAnchor?: EbaAnchor | null;
  displayOrder: number;
  text: LocalizedText | string;
  stages?: NepStage[];
  format?: InstrumentFormat;
  inSessionSet?: boolean;
}

export interface InstrumentSeed {
  instrument: InstrumentDefinition;
  domains: DomainDefinition[];
  responseScale: ResponseScaleEntry[];
  bands: BandDefinition[];
  items: InstrumentItem[];
}

export type AnswerInput =
  | Record<string, ResponseCode | number | null | undefined>
  | Array<{
      itemKey?: string;
      displayOrder?: number;
      responseCode: ResponseCode | number | null | undefined;
    }>;

export interface ScoringOptions {
  /** Default false per Tech Spec §6.4 (throws 422 IncompleteAssessmentError). When true, skips unanswered items without penalty. */
  allowSkippedItems?: boolean;
  /** Default 'ZERO_FLOOR_V1'. */
  scoringRuleVersion?: string;
}

export interface DomainScoreResult {
  code: DomainCode;
  points: number;
  maxPoints: number;
  pct: number;
  avgCode: number | null;
  band: BandCode | null;
  rank: number;
  inTop3: boolean;
  answeredCount: number;
  totalItems: number;
}

export interface ScoringResult {
  instrument: string;
  scoringRuleVersion: string;
  maxPointsPerDomain: number;
  domains: DomainScoreResult[];
  top3: DomainCode[];
  top3Tie: boolean;
  skippedCount: number;
  missingDisplayOrders: number[];
}
