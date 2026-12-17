import {
  DEFAULT_SCORING_SETTINGS,
  MAX_RESPONDENT_WEIGHT,
  MIN_RESPONDENT_WEIGHT,
  MS_PER_DAY,
} from './constants';
import type {
  ObservationScore,
  PartialScoringSettings,
  RecomputeEvent,
  RecomputeHistoryEntry,
  RecomputeOptions,
  RecomputeResult,
  RespondentRole,
  ScoringBand,
  ScoringEvent,
  ScoringSettings,
} from './types';

export function assertFiniteNumber(value: number, name: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

export function clamp(value: number, min: number, max: number): number {
  assertFiniteNumber(value, 'value');
  assertFiniteNumber(min, 'min');
  assertFiniteNumber(max, 'max');
  if (min > max) {
    throw new RangeError(`min (${min}) cannot exceed max (${max})`);
  }
  return Math.min(max, Math.max(min, value));
}

export function resolveScoringSettings(overrides?: PartialScoringSettings): ScoringSettings {
  if (!overrides) {
    return DEFAULT_SCORING_SETTINGS;
  }

  const resolved: ScoringSettings = {
    model: overrides.model ?? DEFAULT_SCORING_SETTINGS.model,
    stepRate: overrides.stepRate ?? DEFAULT_SCORING_SETTINGS.stepRate,
    start: overrides.start ?? DEFAULT_SCORING_SETTINGS.start,
    cap: overrides.cap ?? DEFAULT_SCORING_SETTINGS.cap,
    floor: overrides.floor ?? DEFAULT_SCORING_SETTINGS.floor,
    partialStrength: overrides.partialStrength ?? DEFAULT_SCORING_SETTINGS.partialStrength,
    profileSeenMultiplier:
      overrides.profileSeenMultiplier ?? DEFAULT_SCORING_SETTINGS.profileSeenMultiplier,
    zeroScoreStrength: overrides.zeroScoreStrength ?? DEFAULT_SCORING_SETTINGS.zeroScoreStrength,
    minClearForBand: overrides.minClearForBand ?? DEFAULT_SCORING_SETTINGS.minClearForBand,
    clearWindowDays: overrides.clearWindowDays ?? DEFAULT_SCORING_SETTINGS.clearWindowDays,
    recheckAfterDays: overrides.recheckAfterDays ?? DEFAULT_SCORING_SETTINGS.recheckAfterDays,
    bands: {
      GREEN: overrides.bands?.GREEN ?? DEFAULT_SCORING_SETTINGS.bands.GREEN,
      YELLOW: overrides.bands?.YELLOW ?? DEFAULT_SCORING_SETTINGS.bands.YELLOW,
      LIGHT_RED: overrides.bands?.LIGHT_RED ?? DEFAULT_SCORING_SETTINGS.bands.LIGHT_RED,
    },
    respondentWeight: {
      TEACHER:
        overrides.respondentWeight?.TEACHER ?? DEFAULT_SCORING_SETTINGS.respondentWeight.TEACHER,
      PARENT:
        overrides.respondentWeight?.PARENT ?? DEFAULT_SCORING_SETTINGS.respondentWeight.PARENT,
      FACILITATOR:
        overrides.respondentWeight?.FACILITATOR ??
        DEFAULT_SCORING_SETTINGS.respondentWeight.FACILITATOR,
      STUDENT:
        overrides.respondentWeight?.STUDENT ?? DEFAULT_SCORING_SETTINGS.respondentWeight.STUDENT,
    },
  };

  assertFiniteNumber(resolved.stepRate, 'settings.stepRate');
  assertFiniteNumber(resolved.start, 'settings.start');
  assertFiniteNumber(resolved.cap, 'settings.cap');
  assertFiniteNumber(resolved.floor, 'settings.floor');
  assertFiniteNumber(resolved.partialStrength, 'settings.partialStrength');
  assertFiniteNumber(resolved.profileSeenMultiplier, 'settings.profileSeenMultiplier');
  assertFiniteNumber(resolved.zeroScoreStrength, 'settings.zeroScoreStrength');
  assertFiniteNumber(resolved.minClearForBand, 'settings.minClearForBand');
  assertFiniteNumber(resolved.clearWindowDays, 'settings.clearWindowDays');
  assertFiniteNumber(resolved.recheckAfterDays, 'settings.recheckAfterDays');

  if (resolved.stepRate <= 0 || resolved.stepRate > 1) {
    throw new RangeError('settings.stepRate must be in (0, 1]');
  }
  if (resolved.floor > resolved.cap) {
    throw new RangeError('settings.floor cannot exceed settings.cap');
  }

  return resolved;
}

function getRespondentMultiplier(
  respondentRole: RespondentRole | undefined,
  settings: ScoringSettings,
): number {
  if (!respondentRole) {
    return 1;
  }
  const weight = settings.respondentWeight[respondentRole];
  assertFiniteNumber(weight, `settings.respondentWeight.${respondentRole}`);
  if (weight < MIN_RESPONDENT_WEIGHT || weight > MAX_RESPONDENT_WEIGHT) {
    throw new RangeError(
      `settings.respondentWeight.${respondentRole} must be in [${MIN_RESPONDENT_WEIGHT}, ${MAX_RESPONDENT_WEIGHT}]`,
    );
  }
  return weight;
}

function toValidDate(value: Date | string, name: string): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`${name} must be a valid date`);
  }
  return date;
}

/**
 * Spec 1.3: Map a Lens answer code (1-5 or null) to an evidence event.
 * 1: Completely agree -> (100, 1.0)
 * 2: Somewhat agree -> (100, partialStrength)
 * 3: Unsure -> (null, 0) stored, no change
 * 4: Somewhat disagree -> (0, partialStrength)
 * 5: Completely disagree -> (0, 1.0)
 * null/undefined: not answered -> null (no event)
 */
export function lensAnswerToEvent(
  code: number | null | undefined,
  options?: {
    respondentRole?: RespondentRole;
    settings?: PartialScoringSettings;
  },
): ScoringEvent | null {
  if (code === null || code === undefined) {
    return null;
  }

  assertFiniteNumber(code, 'code');
  const settings = resolveScoringSettings(options?.settings);
  const roleMultiplier = getRespondentMultiplier(options?.respondentRole, settings);

  switch (code) {
    case 1:
      return { target: 100, strength: 1 * roleMultiplier };
    case 2:
      return { target: 100, strength: settings.partialStrength * roleMultiplier };
    case 3:
      return { target: null, strength: 0 };
    case 4:
      return { target: 0, strength: settings.partialStrength * roleMultiplier };
    case 5:
      return { target: 0, strength: 1 * roleMultiplier };
    default:
      throw new RangeError(`Invalid Lens answer code: ${code}`);
  }
}

/**
 * Spec 1.3: Map a Trajectory observer score (0-3 or null) to an evidence event.
 * 3: Absorbed or leading -> (100, 1.0)
 * 2: Engaged -> (100, partialStrength)
 * 1: A glimpse -> (null, 0) stored, no change
 * 0: Not engaged in this way today -> (0, zeroScoreStrength * roleWeight) if role lists k, else (0, 0)
 * null/undefined: not seen -> null (no event)
 * Modifier: profileHidden === false -> strength * profileSeenMultiplier (flag preserved).
 */
export function observationToEvent(
  score: number | null | undefined,
  roleWeight: number | null | undefined = null,
  profileHidden = true,
  options?: {
    respondentRole?: RespondentRole;
    settings?: PartialScoringSettings;
  },
): ScoringEvent | null {
  if (score === null || score === undefined) {
    return null;
  }

  assertFiniteNumber(score, 'score');
  const settings = resolveScoringSettings(options?.settings);
  const roleMultiplier = getRespondentMultiplier(options?.respondentRole, settings);
  const seenMultiplier = profileHidden === false ? settings.profileSeenMultiplier : 1;

  switch (score) {
    case 3:
      return {
        target: 100,
        strength: 1 * seenMultiplier * roleMultiplier,
        profileHidden,
      };
    case 2:
      return {
        target: 100,
        strength: settings.partialStrength * seenMultiplier * roleMultiplier,
        profileHidden,
      };
    case 1:
      return {
        target: null,
        strength: 0,
        profileHidden,
      };
    case 0: {
      if (roleWeight === null || roleWeight === undefined) {
        return {
          target: 0,
          strength: 0,
          profileHidden,
        };
      }
      assertFiniteNumber(roleWeight, 'roleWeight');
      if (roleWeight < 0) {
        throw new RangeError('roleWeight must be non-negative');
      }
      if (roleWeight === 0) {
        return {
          target: 0,
          strength: 0,
          profileHidden,
        };
      }
      return {
        target: 0,
        strength: settings.zeroScoreStrength * roleWeight * seenMultiplier * roleMultiplier,
        profileHidden,
      };
    }
    default:
      throw new RangeError(`Invalid observation score: ${score}`);
  }
}

/**
 * Spec 1.3: TwinWorks rehearsal outcome mapping.
 * outcome 1 -> observer score 3
 * outcome 0.5 -> observer score 2
 * outcome 0 or null/undefined -> null (nothing sent)
 */
export function rehearsalOutcomeToObservation(
  outcome: number | null | undefined,
): ObservationScore | null {
  if (outcome === null || outcome === undefined) {
    return null;
  }
  assertFiniteNumber(outcome, 'outcome');
  if (outcome === 1) {
    return 3;
  }
  if (outcome === 0.5) {
    return 2;
  }
  if (outcome === 0) {
    return null;
  }
  throw new RangeError(`Invalid rehearsal outcome: ${outcome}`);
}

/**
 * Convenience helper composing rehearsalOutcomeToObservation + observationToEvent (roleWeight = null).
 */
export function rehearsalOutcomeToEvent(
  outcome: number | null | undefined,
  profileHidden = true,
  options?: {
    respondentRole?: RespondentRole;
    settings?: PartialScoringSettings;
  },
): ScoringEvent | null {
  const obsScore = rehearsalOutcomeToObservation(outcome);
  return observationToEvent(obsScore, null, profileHidden, options);
}

/**
 * Spec 1.8: Legacy import from old Lens totals without item answers.
 * One batch event: target = round(100 * points / max), alpha = 1 - (1 - stepRate)^n, imported = true.
 */
export function legacyImportEvent(
  points: number,
  max: number,
  itemCount = 8,
  settingsOverrides?: PartialScoringSettings,
): ScoringEvent {
  assertFiniteNumber(points, 'points');
  assertFiniteNumber(max, 'max');
  assertFiniteNumber(itemCount, 'itemCount');

  if (max <= 0) {
    throw new RangeError('max must be positive');
  }
  if (points < 0 || points > max) {
    throw new RangeError(`points (${points}) must be between 0 and max (${max})`);
  }
  if (!Number.isInteger(itemCount) || itemCount <= 0) {
    throw new RangeError('itemCount must be a positive integer');
  }

  const settings = resolveScoringSettings(settingsOverrides);
  const target = Math.round((100 * points) / max);
  const alpha = 1 - Math.pow(1 - settings.stepRate, itemCount);

  return {
    target,
    strength: 1,
    alpha,
    imported: true,
    itemCount,
  };
}

function validateEventForApply(
  event: ScoringEvent,
  stepRate: number,
): {
  effectiveStrength: number;
  keepFactor: number;
  target: number | null;
} {
  assertFiniteNumber(event.strength, 'event.strength');
  if (event.strength < 0) {
    throw new RangeError('event.strength must be non-negative');
  }

  if (event.alpha !== undefined) {
    assertFiniteNumber(event.alpha, 'event.alpha');
    if (event.alpha < 0 || event.alpha > 1) {
      throw new RangeError('event.alpha must be in [0, 1]');
    }
  }

  if (event.strength === 0) {
    return { effectiveStrength: 0, keepFactor: 1, target: event.target };
  }

  if (event.target === null || event.target === undefined) {
    throw new RangeError('event.target is required when event.strength > 0');
  }
  assertFiniteNumber(event.target, 'event.target');
  if (event.target < 0 || event.target > 100) {
    throw new RangeError('event.target must be in [0, 100]');
  }

  if (event.alpha !== undefined) {
    const keepFactor = 1 - event.alpha;
    const effectiveStrength = event.alpha / stepRate;
    return { effectiveStrength, keepFactor, target: event.target };
  }

  const share = stepRate * event.strength;
  if (share < 0 || share > 1) {
    throw new RangeError('stepRate * event.strength must be in [0, 1]');
  }

  return {
    effectiveStrength: event.strength,
    keepFactor: 1 - share,
    target: event.target,
  };
}

/**
 * Spec 1.1: Single step update.
 * share = RATE * strength (or event.alpha for legacy import)
 * score = clamp(score + share * (target - score), FLOOR, CAP)
 */
export function applyStep(
  score: number,
  event: ScoringEvent | null | undefined,
  settingsOverrides?: PartialScoringSettings,
): number {
  assertFiniteNumber(score, 'score');
  const settings = resolveScoringSettings(settingsOverrides);

  if (!event) {
    return score;
  }

  const validated = validateEventForApply(event, settings.stepRate);
  if (validated.effectiveStrength === 0) {
    return score;
  }

  const share = 1 - validated.keepFactor;
  const next = score + share * ((validated.target as number) - score);
  return clamp(next, settings.floor, settings.cap);
}

/**
 * Spec 1.2: Order-independent batch update for one visit/sitting.
 * Ignores null/undefined and strength === 0 events; clamps output to [FLOOR, CAP].
 */
export function applyBatch(
  scoreAtVisitStart: number,
  events: ReadonlyArray<ScoringEvent | null | undefined>,
  settingsOverrides?: PartialScoringSettings,
): number {
  assertFiniteNumber(scoreAtVisitStart, 'scoreAtVisitStart');
  const settings = resolveScoringSettings(settingsOverrides);

  let keep = 1;
  let weightedTargetSum = 0;
  let totalWeight = 0;

  for (const event of events) {
    if (!event) {
      continue;
    }
    const validated = validateEventForApply(event, settings.stepRate);
    if (validated.effectiveStrength === 0) {
      continue;
    }
    keep *= validated.keepFactor;
    weightedTargetSum += validated.effectiveStrength * (validated.target as number);
    totalWeight += validated.effectiveStrength;
  }

  if (totalWeight === 0) {
    return scoreAtVisitStart;
  }

  const alpha = 1 - keep;
  const target = weightedTargetSum / totalWeight;
  const next = scoreAtVisitStart + alpha * (target - scoreAtVisitStart);
  return clamp(next, settings.floor, settings.cap);
}

/**
 * Spec 1.4: Display band based on score and clearCount12m.
 * Never labels a child when evidence is short (returns UNDER_RESEARCH).
 */
export function getBand(
  score: number,
  clearCount12m: number,
  settingsOverrides?: PartialScoringSettings,
): ScoringBand {
  assertFiniteNumber(score, 'score');
  assertFiniteNumber(clearCount12m, 'clearCount12m');
  if (clearCount12m < 0) {
    throw new RangeError('clearCount12m must be non-negative');
  }

  const settings = resolveScoringSettings(settingsOverrides);
  if (clearCount12m < settings.minClearForBand) {
    return 'UNDER_RESEARCH';
  }
  if (score >= settings.bands.GREEN) {
    return 'GREEN';
  }
  if (score >= settings.bands.YELLOW) {
    return 'YELLOW';
  }
  if (score >= settings.bands.LIGHT_RED) {
    return 'LIGHT_RED';
  }
  return 'RED';
}

/**
 * Spec 1.4: reCheckDue = (now - lastEvidenceAt) > recheckAfterDays (default 182 days).
 */
export function isReCheckDue(
  lastEvidenceAt: Date | string | null | undefined,
  now: Date | string = new Date(),
  settingsOverrides?: PartialScoringSettings,
): boolean {
  if (lastEvidenceAt === null || lastEvidenceAt === undefined) {
    return false;
  }
  const settings = resolveScoringSettings(settingsOverrides);
  const nowDate = toValidDate(now, 'now');
  const lastDate = toValidDate(lastEvidenceAt, 'lastEvidenceAt');
  return nowDate.getTime() - lastDate.getTime() > settings.recheckAfterDays * MS_PER_DAY;
}

/**
 * Count clear evidence events (strength > 0) within [now - clearWindowDays, now].
 */
export function countClearEventsInWindow(
  events: ReadonlyArray<{ strength: number; occurredAt: Date | string }>,
  now: Date | string = new Date(),
  windowDays: number = DEFAULT_SCORING_SETTINGS.clearWindowDays,
): number {
  assertFiniteNumber(windowDays, 'windowDays');
  if (windowDays <= 0) {
    throw new RangeError('windowDays must be positive');
  }
  const nowDate = toValidDate(now, 'now');
  const cutoffMs = nowDate.getTime() - windowDays * MS_PER_DAY;

  let count = 0;
  for (const event of events) {
    assertFiniteNumber(event.strength, 'event.strength');
    if (event.strength < 0) {
      throw new RangeError('event.strength must be non-negative');
    }
    const eventDate = toValidDate(event.occurredAt, 'event.occurredAt');
    if (
      event.strength > 0 &&
      eventDate.getTime() >= cutoffMs &&
      eventDate.getTime() <= nowDate.getTime()
    ) {
      count += 1;
    }
  }
  return count;
}

interface OrderedStep {
  visitId: string;
  visitDate: Date;
  kind: 'EVIDENCE' | 'OVERRIDE';
  events?: ScoringEvent[];
  setValue?: number;
  orderTieBreaker: number;
}

/**
 * Spec 1.6 & 1.7: Recompute score from full event history.
 * - Evidence events are grouped by visitId and applied via applyBatch in (visitDate, visitId) order.
 * - OVERRIDE events reset the score to setValue (clamped to [floor, cap]) at their (visitDate, visitId) position.
 * - Computes clearCount12m over settings.clearWindowDays relative to `options.now`.
 */
export function recompute(
  events: ReadonlyArray<RecomputeEvent>,
  options?: RecomputeOptions,
): RecomputeResult {
  const settings = resolveScoringSettings(options?.settings);
  const nowDate = toValidDate(options?.now ?? new Date(), 'now');
  const initialScore = options?.initialScore ?? settings.start;
  assertFiniteNumber(initialScore, 'initialScore');

  const visitMap = new Map<
    string,
    {
      visitId: string;
      visitDate: Date;
      events: ScoringEvent[];
    }
  >();
  const overrideSteps: OrderedStep[] = [];
  const clearEvidenceTimestamps: Array<{ strength: number; occurredAt: Date }> = [];
  let lastEvidenceAt: Date | null = null;

  events.forEach((raw, index) => {
    const visitDate = toValidDate(raw.visitDate, `events[${index}].visitDate`);
    const occurredAt = raw.occurredAt
      ? toValidDate(raw.occurredAt, `events[${index}].occurredAt`)
      : visitDate;
    const isOverride = raw.kind === 'OVERRIDE' || raw.source === 'OVERRIDE';

    if (isOverride) {
      if (raw.setValue === undefined || raw.setValue === null) {
        throw new RangeError(`OVERRIDE event at index ${index} requires setValue`);
      }
      assertFiniteNumber(raw.setValue, `events[${index}].setValue`);
      overrideSteps.push({
        visitId: raw.visitId,
        visitDate,
        kind: 'OVERRIDE',
        setValue: raw.setValue,
        orderTieBreaker: 1,
      });
      return;
    }

    const strength = raw.strength ?? 0;
    assertFiniteNumber(strength, `events[${index}].strength`);
    if (strength < 0) {
      throw new RangeError(`events[${index}].strength must be non-negative`);
    }

    const scoringEvent: ScoringEvent = {
      target: raw.target ?? null,
      strength,
      alpha: raw.alpha,
      imported: raw.imported,
      profileHidden: raw.profileHidden,
    };

    if (strength > 0) {
      clearEvidenceTimestamps.push({ strength, occurredAt });
      if (!lastEvidenceAt || occurredAt.getTime() > lastEvidenceAt.getTime()) {
        lastEvidenceAt = occurredAt;
      }
    }

    const existing = visitMap.get(raw.visitId);
    if (existing) {
      existing.events.push(scoringEvent);
      if (visitDate.getTime() < existing.visitDate.getTime()) {
        existing.visitDate = visitDate;
      }
    } else {
      visitMap.set(raw.visitId, {
        visitId: raw.visitId,
        visitDate,
        events: [scoringEvent],
      });
    }
  });

  const orderedSteps: OrderedStep[] = [
    ...Array.from(visitMap.values()).map((visit) => ({
      visitId: visit.visitId,
      visitDate: visit.visitDate,
      kind: 'EVIDENCE' as const,
      events: visit.events,
      orderTieBreaker: 0,
    })),
    ...overrideSteps,
  ];

  orderedSteps.sort((a, b) => {
    const timeDiff = a.visitDate.getTime() - b.visitDate.getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    const idDiff = a.visitId.localeCompare(b.visitId);
    if (idDiff !== 0) {
      return idDiff;
    }
    return a.orderTieBreaker - b.orderTieBreaker;
  });

  let currentScore = initialScore;
  const history: RecomputeHistoryEntry[] = [];

  for (const step of orderedSteps) {
    if (step.kind === 'OVERRIDE') {
      const nextScore = clamp(step.setValue as number, settings.floor, settings.cap);
      history.push({
        visitId: step.visitId,
        visitDate: step.visitDate,
        kind: 'OVERRIDE',
        scoreBefore: currentScore,
        scoreAfter: nextScore,
        eventCount: 1,
        clearEventCount: 0,
      });
      currentScore = nextScore;
    } else {
      const batchEvents = step.events ?? [];
      const nextScore = applyBatch(currentScore, batchEvents, settings);
      const clearEventCount = batchEvents.filter((e) => e.strength > 0).length;
      history.push({
        visitId: step.visitId,
        visitDate: step.visitDate,
        kind: 'EVIDENCE',
        scoreBefore: currentScore,
        scoreAfter: nextScore,
        eventCount: batchEvents.length,
        clearEventCount,
      });
      currentScore = nextScore;
    }
  }

  const clearCount12m = countClearEventsInWindow(
    clearEvidenceTimestamps,
    nowDate,
    settings.clearWindowDays,
  );
  const band = getBand(currentScore, clearCount12m, settings);
  const reCheckDue = isReCheckDue(lastEvidenceAt, nowDate, settings);

  return {
    score: currentScore,
    clearCount12m,
    lastEvidenceAt,
    band,
    reCheckDue,
    history,
  };
}
