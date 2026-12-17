import {
  toPhysicalAttributeKey,
  type PhysicalAttributeKey,
} from '../../constants/physical.constants';
import type {
  PhysicalCheckResult,
  PhysicalLine,
  PhysicalProfile,
  PhysicalReading,
  PhysicalSuggestion,
  PlacementCheckLine,
  RequiredSupportLine,
  TwinWorksSupportDefinition,
  WorkplaceAction,
} from './types';

export const WORKPLACE_CHANGE_READING_TEXT = 'Not yet: workplace change needed';
export const HEARING_ALARM_THRESHOLD = 30;
export const HEARING_ALARM_ACTION = 'visual or vibrating alarm';
export const HEARING_ALARM_REASON = 'Safety alarms: hearing score is below 30 (0-100 scale)';
export const COLOUR_VISION_CHECK_TEXT = 'colour vision check needed before placement';
export const COLOUR_VISION_CHECK_REASON =
  'Role requires colour discrimination and no colour-vision attribute is recorded in aadhya';

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function assertFinitePhysicalValue(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return clampScore(value);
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
 * Normalizes a raw physical attribute map (from physical.data or tests) to canonical
 * PhysicalAttributeKey entries (mapping alias "mobility" -> "movement").
 */
export function normalizePhysicalProfile(
  raw: Record<string, unknown> | null | undefined,
): PhysicalProfile {
  const result: PhysicalProfile = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }

  for (const [rawKey, rawVal] of Object.entries(raw)) {
    const attr = toPhysicalAttributeKey(rawKey);
    if (!attr) {
      continue;
    }
    if (rawVal === null || rawVal === undefined) {
      result[attr] = null;
      continue;
    }
    result[attr] = assertFinitePhysicalValue(rawVal, `physical.${attr}`);
  }

  return result;
}

export function normalizePhysicalMap(
  raw: Record<string, unknown> | null | undefined,
  labelPrefix: string,
): Partial<Record<PhysicalAttributeKey, number>> {
  const result: Partial<Record<PhysicalAttributeKey, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }

  for (const [rawKey, rawVal] of Object.entries(raw)) {
    if (rawVal === null || rawVal === undefined) {
      continue;
    }
    const attr = toPhysicalAttributeKey(rawKey);
    if (!attr) {
      throw new Error(`Unknown physical attribute "${rawKey}" in ${labelPrefix}`);
    }
    result[attr] = assertFinitePhysicalValue(rawVal, `${labelPrefix}.${attr}`);
  }

  return result;
}

/**
 * Pure physical check (spec 3.5). Never excludes a role.
 * - Missing attribute (null/undefined) -> UNDER_RESEARCH line.
 * - gap = max(0, min - value), closed = min(gap, sum(physicalHelps[s][attr])), left = gap - closed.
 * - physicalReading: UNDER_RESEARCH when any line is UNDER_RESEARCH; else WORKPLACE_CHANGE_NEEDED
 *   when any line has left > 0 (with list of not-chosen supports that help); else OK.
 * - hearing < 30 adds draft open-point action "visual or vibrating alarm".
 */
export interface EvaluatePhysicalCheckOptions {
  colourVisionCheck?: boolean;
}

export function evaluatePhysicalCheck(
  rawPhysicalProfile: Record<string, unknown> | null | undefined,
  rawPhysicalMinimums: Record<string, unknown> | null | undefined,
  supportIds: ReadonlyArray<string>,
  supportsById: Readonly<Record<string, TwinWorksSupportDefinition>>,
  options?: EvaluatePhysicalCheckOptions,
): PhysicalCheckResult {
  const physicalProfile = normalizePhysicalProfile(rawPhysicalProfile);
  const minimums = normalizePhysicalMap(rawPhysicalMinimums, 'physicalMinimums');

  const uniqueChosen: string[] = [];
  const chosenSet = new Set<string>();
  for (const id of supportIds) {
    if (!supportsById[id]) {
      throw new Error(`Unknown support ID: "${id}"`);
    }
    if (!chosenSet.has(id)) {
      chosenSet.add(id);
      uniqueChosen.push(id);
    }
  }

  const normalizedSupportsPhysicalHelps: Record<
    string,
    Partial<Record<PhysicalAttributeKey, number>>
  > = {};
  for (const [id, support] of Object.entries(supportsById)) {
    const helps: Partial<Record<PhysicalAttributeKey, number>> = {};
    if (support.physicalHelps && typeof support.physicalHelps === 'object') {
      for (const [rawKey, rawVal] of Object.entries(support.physicalHelps)) {
        const attr = toPhysicalAttributeKey(rawKey);
        if (!attr) {
          continue;
        }
        const num = assertNonNegativeHelp(rawVal, `support.${id}.physicalHelps.${attr}`);
        if (num > 0) {
          helps[attr] = (helps[attr] ?? 0) + num;
        }
      }
    }
    normalizedSupportsPhysicalHelps[id] = helps;
  }

  const lines: PhysicalLine[] = [];
  const physicalSuggestions: PhysicalSuggestion[] = [];
  let hasUnderResearch = false;
  let hasRemainingPhysicalGap = false;

  for (const [attrKey, minVal] of Object.entries(minimums)) {
    const attr = attrKey as PhysicalAttributeKey;
    const min = minVal!;
    const rawStudentValue = physicalProfile[attr];
    const value = rawStudentValue === undefined ? null : rawStudentValue;

    if (value === null) {
      hasUnderResearch = true;
      lines.push({
        attr,
        min,
        value: null,
        gap: null,
        closed: null,
        left: null,
        status: 'UNDER_RESEARCH',
        closedBy: [],
        couldAlsoTry: [],
      });
      continue;
    }

    const gap = Math.max(0, min - value);
    let can = 0;
    const by: string[] = [];

    for (const id of uniqueChosen) {
      const h = normalizedSupportsPhysicalHelps[id]?.[attr] ?? 0;
      if (h > 0) {
        can += h;
        by.push(id);
      }
    }

    const closed = Math.min(gap, can);
    const left = gap - closed;

    let couldAlsoTry: string[] = [];
    if (left > 0) {
      hasRemainingPhysicalGap = true;
      couldAlsoTry = Object.keys(supportsById).filter(
        (id) => !chosenSet.has(id) && (normalizedSupportsPhysicalHelps[id]?.[attr] ?? 0) > 0,
      );
      physicalSuggestions.push({
        attr,
        left,
        couldAlsoTry,
      });
    }

    lines.push({
      attr,
      min,
      value,
      gap,
      closed,
      left,
      status: left > 0 ? 'WORKPLACE_CHANGE_NEEDED' : 'OK',
      closedBy: closed > 0 ? by : [],
      couldAlsoTry,
    });
  }

  let physicalReading: PhysicalReading;
  if (hasUnderResearch) {
    physicalReading = 'UNDER_RESEARCH';
  } else if (hasRemainingPhysicalGap) {
    physicalReading = 'WORKPLACE_CHANGE_NEEDED';
  } else {
    physicalReading = 'OK';
  }

  const requiredSupports: RequiredSupportLine[] = [];
  const checkLines: PlacementCheckLine[] = [];
  const workplaceActions: WorkplaceAction[] = [];
  const hearingValue = physicalProfile.hearing;
  if (
    hearingValue !== null &&
    hearingValue !== undefined &&
    hearingValue < HEARING_ALARM_THRESHOLD
  ) {
    requiredSupports.push({
      support: HEARING_ALARM_ACTION,
      reason: HEARING_ALARM_REASON,
    });
    workplaceActions.push({
      action: HEARING_ALARM_ACTION,
      reason: HEARING_ALARM_REASON,
      draft: false,
      openPoint: false,
    });
  }

  if (options?.colourVisionCheck === true) {
    checkLines.push({
      check: COLOUR_VISION_CHECK_TEXT,
      reason: COLOUR_VISION_CHECK_REASON,
      blocking: false,
    });
  }

  return {
    lines,
    physicalReading,
    physicalSuggestions,
    requiredSupports,
    checkLines,
    workplaceActions,
    hasRemainingPhysicalGap,
  };
}
