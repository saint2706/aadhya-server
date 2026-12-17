import {
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type IntelligenceKey,
} from '../../constants/intelligence.constants';
import type {
  IntelligenceLine,
  IntelligenceMatchResult,
  IntelligenceOverrideEntry,
  IntelligenceProfile,
  TwinWorksRoleDefinition,
  TwinWorksSupportDefinition,
} from './types';

export interface MatchBand {
  min: number;
  label: string;
}

export const DEFAULT_MATCH_BANDS: ReadonlyArray<MatchBand> = Object.freeze([
  { min: 90, label: 'Good match with these supports' },
  { min: 75, label: 'Workable with more support or a bridge period' },
  { min: 0, label: 'Not yet: build towards it, or try another role' },
]);

function assertFiniteScore(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return Math.max(0, Math.min(100, value));
}

function assertNonNegativeHelp(value: unknown, label: string): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number`);
  }
  return value;
}

/**
 * Checks whether an override entry is confirmed and therefore eligible
 * to count in TwinWorks matching (spec 3.1 / 4.3).
 */
export function isConfirmedOverride(
  override: IntelligenceOverrideEntry | null | undefined,
): boolean {
  if (!override || typeof override !== 'object') {
    return false;
  }
  if (typeof override.value !== 'number' || !Number.isFinite(override.value)) {
    return false;
  }
  if (
    override.status === 'PENDING' ||
    override.status === 'CONFIRM_NEEDED' ||
    override.status === 'REJECTED'
  ) {
    return false;
  }
  return (
    override.confirmed === true ||
    override.forTalentBridge === true ||
    override.status === 'APPLIED'
  );
}

/**
 * Extracts a canonical 8-key intelligence profile from stored intelligence.data
 * (supporting legacy uppercase keys, canonical spa..nat keys, and lowercase activity keys)
 * and applies overrides only once confirmed.
 */
export function resolveIntelligenceProfile(
  rawData: Record<string, unknown> | null | undefined,
  rawMeta?: Record<string, any> | null,
  explicitOverrides?: Partial<Record<IntelligenceKey, IntelligenceOverrideEntry | null>>,
): IntelligenceProfile {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    throw new Error('Student intelligence data is missing');
  }

  const normalizedData: Partial<Record<IntelligenceKey, number>> = {};
  for (const [rawKey, rawVal] of Object.entries(rawData)) {
    const key = toIntelligenceKey(rawKey);
    if (!key) {
      continue;
    }
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
      normalizedData[key] = rawVal;
    }
  }

  const profile = {} as IntelligenceProfile;

  for (const k of INTELLIGENCE_KEYS) {
    const legacyKey = toLegacyIntelligenceKey(k);
    const attrKey = INTELLIGENCE_KEY_TO_ACTIVITY_ATTRIBUTE[k];

    // Prefer canonical legacy key (used by EVIDENCE_STEP), then canonical short key, then legacy lowercase attribute
    const rawCandidate =
      rawData[legacyKey] !== undefined
        ? rawData[legacyKey]
        : rawData[k] !== undefined
          ? rawData[k]
          : rawData[attrKey] !== undefined
            ? rawData[attrKey]
            : normalizedData[k];

    let score = assertFiniteScore(rawCandidate, `intelligence.${k}`);

    const metaEntry = rawMeta?.[legacyKey] ?? rawMeta?.[k];
    const metaOverride = metaEntry?.override as IntelligenceOverrideEntry | undefined;
    const explicitOverride = explicitOverrides?.[k];

    const overrideToCheck = explicitOverride ?? metaOverride;
    if (isConfirmedOverride(overrideToCheck)) {
      score = assertFiniteScore(overrideToCheck!.value, `intelligence.${k}.override`);
    }

    profile[k] = score;
  }

  return profile;
}

export function getMatchReading(
  match: number,
  bands: ReadonlyArray<MatchBand> = DEFAULT_MATCH_BANDS,
): string {
  const safeMatch = assertFiniteScore(match, 'match');
  const found = bands.find((b) => safeMatch >= b.min);
  return found ? found.label : bands[bands.length - 1].label;
}

/**
 * Pure intelligence match calculation matching TwinWorks_Reference_Model.js section 1.
 * Role weight = demand[k] / 100.
 * match = round(100 * (1 - sum(w * left) / sum(w * demand)))
 */
export function rehearseIntelligence(
  profile: IntelligenceProfile,
  role: Pick<TwinWorksRoleDefinition, 'id' | 'demand'>,
  supportIds: ReadonlyArray<string>,
  supportsById: Readonly<Record<string, TwinWorksSupportDefinition>>,
): IntelligenceMatchResult {
  const uniqueSupports: string[] = [];
  const seen = new Set<string>();
  for (const id of supportIds) {
    if (!supportsById[id]) {
      throw new Error(`Unknown support ID: "${id}"`);
    }
    if (!seen.has(id)) {
      seen.add(id);
      uniqueSupports.push(id);
    }
  }

  const rows: IntelligenceLine[] = [];
  let wLeft = 0;
  let wGap = 0;
  let wDem = 0;

  for (const k of INTELLIGENCE_KEYS) {
    const d = assertFiniteScore(role.demand?.[k], `role.${role.id}.demand.${k}`);
    const s = assertFiniteScore(profile?.[k], `profile.${k}`);
    const w = d / 100;
    const gap = Math.max(0, d - s);

    let can = 0;
    const by: string[] = [];
    for (const id of uniqueSupports) {
      const h = assertNonNegativeHelp(supportsById[id].helps?.[k], `support.${id}.helps.${k}`);
      if (h > 0) {
        can += h;
        by.push(id);
      }
    }

    const closed = Math.min(gap, can);
    const left = gap - closed;

    rows.push({
      k,
      demand: d,
      student: s,
      gap,
      closed,
      left,
      closedBy: closed > 0 ? by : [],
    });

    wLeft += w * left;
    wGap += w * gap;
    wDem += w * d;
  }

  if (wDem === 0) {
    return { rows, match: 100, matchNoSupports: 100 };
  }

  return {
    rows,
    match: Math.round(100 * (1 - wLeft / wDem)),
    matchNoSupports: Math.round(100 * (1 - wGap / wDem)),
  };
}
