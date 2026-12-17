// Trajectory Stage 1 · shared types (D2: sections 1 to 10).
// Pure data types. No screen code and no file reading here (hook 1).

/** The eight intelligences, in URF's fixed order. */
export const MIK = ['spa', 'kin', 'log', 'lin', 'mus', 'inter', 'intra', 'nat'] as const;
export type Intelligence = (typeof MIK)[number];

/** Lens codes as Lens exports them. */
export type LensCode = 'S' | 'BK' | 'LM' | 'L' | 'M' | 'IP' | 'IA' | 'N';
export const LENS_CODE_MAP: Record<LensCode, Intelligence> = {
  S: 'spa',
  BK: 'kin',
  LM: 'log',
  L: 'lin',
  M: 'mus',
  IP: 'inter',
  IA: 'intra',
  N: 'nat',
};

/** A profile in percent (0 to 100) for each intelligence. */
export type Profile = Record<Intelligence, number>;
/** A role's demand: weight per intelligence. Only some intelligences appear. */
export type Demand = Partial<Record<Intelligence, number>>;
/** Observed scores on the 0 to 3 scale. Only some intelligences appear. */
export type Scores = Partial<Record<Intelligence, number>>;

export type SessionId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6';

export interface Session {
  title: string;
  ebaArea: string;
  roles: Record<string, Demand>;
}
export type Sessions = Record<string, Session>;

/**
 * One observation. Hook 3: source "rehearsal" (a task performance from Stage 2)
 * uses the same 0 to 3 scale as a teacher's session observation.
 */
export interface Observation {
  id?: number | string;
  date?: string;
  session?: string;
  code?: string;
  role?: string;
  scores: Scores;
  note?: string;
  observer?: string;
  observerRole?: string;
  profileHidden?: boolean;
  source?: 'session' | 'rehearsal';
  /** Hook 4: Talent Bridge role ID for a rehearsal, never free text. */
  roleId?: string;
  /** Hook 4: Ability Atlas support codes (SUP-*), never free text. */
  supportCodes?: string[];
  simulated?: boolean;
}

export interface PlanStep {
  session: string;
  role: string;
}

export interface Student {
  code: string;
  /** Hook 2: the ID that Project O issues. */
  studentId: string;
  gender: number;
  birthYear: number;
  shades: { shade: string; sub: string[] }[];
  base: Profile;
}

/** Hook 5: the one shared parameter table, dated, owned by Trajectory. */
export interface ParameterTable {
  asOf: string;
  decidedBy?: string;
  strongMinPct: number;
  developingMinPct: number;
  minObservers: number;
  agreeWithin: number;
  smallGroupMin: number;
  overrideConfirmer: string;
  driftFlag: number;
  lensDefaultMax: number;
  [k: string]: unknown;
}

/** Model settings from the reference PARAMS block (URF first draft, tunable, never hidden). */
export interface ModelSettings {
  baseWeight: number;
  flagPoints: number;
  heldBand: number;
  lift: number;
  noise: [number, number][];
  runs: number;
}

/** Reference PARAMS block. Kept as data so a reviewed URF decision can change it. */
export const REFERENCE_SETTINGS: ModelSettings = {
  baseWeight: 2,
  flagPoints: 8,
  heldBand: 0.4,
  lift: 0.5,
  noise: [
    [-1, 0.2],
    [0, 0.6],
    [1, 0.2],
  ],
  runs: 200,
};

export interface FitResult {
  score: number;
  because: Intelligence[];
}

export type Verdict = 'held' | 'above' | 'below';

export interface Flag {
  k: Intelligence;
  change: number;
}

export interface Celebration {
  date?: string;
  what: string;
}

export interface Range {
  p10: number;
  median: number;
  p90: number;
}

export interface Projection {
  seed: number;
  runs: number;
  profile: Record<Intelligence, Range>;
  meanExpectedEngagement: number;
}

export interface Calibration {
  twinNow: Profile;
  gaps: Profile;
  meanAbsGap: number;
  newBase: Profile;
}

export type NepStage = 'Foundational' | 'Preparatory' | 'Middle' | 'Secondary' | 'Post-Secondary';

/** A Lens result as Lens D2/D3 exports it (agreed profile schema). */
export interface LensResult {
  code?: string;
  date: string;
  instrumentVersion: string;
  nepStage: string;
  format: string;
  respondent: string;
  max: number;
  scores: Record<LensCode, number>;
}

export interface ChecklistItem {
  id: string;
  stages: string[];
  [k: string]: unknown;
}

/** Everything the engine reads from the seed. Passed in; never read from disk inside the engine. */
export interface TwinContext {
  sessions: Sessions;
  params: ParameterTable;
  settings: ModelSettings;
  checklist: ChecklistItem[];
  /** Reference year for nepStage (the reference model uses 2026). */
  year: number;
}

/** Hook 6: one consent gate through Project O. Stage 1 asks for ASSESSMENT only. */
export type ConsentPurpose = 'ASSESSMENT' | 'MATCHING' | 'SHOWING_TO_EMPLOYERS';
export interface ConsentService {
  allows(studentId: string, purpose: ConsentPurpose): boolean | Promise<boolean>;
}
