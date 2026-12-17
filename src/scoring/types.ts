export type ScoringModel = 'LEGACY_SUM' | 'EVIDENCE_STEP';

export type ScoringBand = 'UNDER_RESEARCH' | 'GREEN' | 'YELLOW' | 'LIGHT_RED' | 'RED';

export type RespondentRole = 'TEACHER' | 'PARENT' | 'FACILITATOR' | 'STUDENT';

export type ScoringEventKind = 'EVIDENCE' | 'OVERRIDE';

export type ScoringEventSource = 'LENS' | 'SESSION' | 'REHEARSAL' | 'IMPORT' | 'OVERRIDE';

export type LensAnswerCode = 1 | 2 | 3 | 4 | 5;

export type ObservationScore = 0 | 1 | 2 | 3;

export type RehearsalOutcome = 0 | 0.5 | 1;

export interface BandThresholds {
  GREEN: number;
  YELLOW: number;
  LIGHT_RED: number;
}

export type RespondentWeights = Record<RespondentRole, number>;

export interface ScoringSettings {
  model: ScoringModel;
  stepRate: number;
  start: number;
  cap: number;
  floor: number;
  partialStrength: number;
  profileSeenMultiplier: number;
  zeroScoreStrength: number;
  minClearForBand: number;
  clearWindowDays: number;
  recheckAfterDays: number;
  bands: BandThresholds;
  respondentWeight: RespondentWeights;
}

export interface PartialScoringSettings {
  model?: ScoringModel;
  stepRate?: number;
  start?: number;
  cap?: number;
  floor?: number;
  partialStrength?: number;
  profileSeenMultiplier?: number;
  zeroScoreStrength?: number;
  minClearForBand?: number;
  clearWindowDays?: number;
  recheckAfterDays?: number;
  bands?: Partial<BandThresholds>;
  respondentWeight?: Partial<RespondentWeights>;
}

export interface ScoringEvent {
  target: number | null;
  strength: number;
  /**
   * Optional direct step share (used by legacy import events per spec 1.8:
   * alpha = 1 - (1 - stepRate)^n). When omitted, applyBatch uses stepRate * strength.
   */
  alpha?: number;
  profileHidden?: boolean;
  imported?: boolean;
  itemCount?: number;
}

export interface RecomputeEvent {
  id?: string;
  visitId: string;
  visitDate: Date | string;
  kind?: ScoringEventKind;
  source?: ScoringEventSource;
  target?: number | null;
  strength?: number;
  alpha?: number;
  setValue?: number;
  imported?: boolean;
  profileHidden?: boolean;
  occurredAt?: Date | string;
}

export interface RecomputeHistoryEntry {
  visitId: string;
  visitDate: Date;
  kind: ScoringEventKind;
  scoreBefore: number;
  scoreAfter: number;
  eventCount: number;
  clearEventCount: number;
}

export interface RecomputeOptions {
  settings?: PartialScoringSettings;
  now?: Date | string;
  initialScore?: number;
}

export interface RecomputeResult {
  score: number;
  clearCount12m: number;
  lastEvidenceAt: Date | null;
  band: ScoringBand;
  reCheckDue: boolean;
  history: RecomputeHistoryEntry[];
}

export interface BandMetadata {
  code: ScoringBand;
  label: string;
  guidance: string;
}

export interface ScoreMetaEntry {
  clearCount12m: number;
  lastEvidenceAt: string | null;
  band: ScoringBand;
  reCheckDue: boolean;
}

export type ScoreMetaMap = Record<string, ScoreMetaEntry>;
