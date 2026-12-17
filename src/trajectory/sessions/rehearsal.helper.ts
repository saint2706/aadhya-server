// Pure helper for TwinWorks rehearsal outcome mapping (Spec 1.3 & Section 2).
// Zero Nest or TypeORM imports.

import {
  INTELLIGENCE_KEYS,
  assertFiniteNumber,
  observationToEvent,
  rehearsalOutcomeToObservation,
  type IntelligenceKey,
  type ObservationScore,
  type PartialScoringSettings,
  type RespondentRole,
  type ScoringEvent,
} from '../../scoring';

/** Spec Section 2: keep existing TwinWorks performanceDemandMin unchanged (50). */
export const DEFAULT_PERFORMANCE_DEMAND_MIN = 50;

export interface RehearsalEventEntry {
  intelligence: IntelligenceKey;
  score: ObservationScore;
  event: ScoringEvent;
}

export interface RehearsalMappingOptions {
  performanceDemandMin?: number;
  profileHidden?: boolean;
  respondentRole?: RespondentRole;
  settings?: PartialScoringSettings;
}

/**
 * Maps a TwinWorks rehearsal outcome to a Trajectory observation score:
 * outcome 1 -> 3 (absorbed or leading)
 * outcome 0.5 -> 2 (engaged)
 * outcome 0 or null/undefined -> null (nothing sent; workplace is on trial, not the student)
 */
export function mapRehearsalOutcomeToScore(
  outcome: number | null | undefined,
): ObservationScore | null {
  return rehearsalOutcomeToObservation(outcome);
}

/**
 * Maps a TwinWorks rehearsal outcome and role demand map (0-100) to Trajectory observation scores.
 * Applies the mapped score to every intelligence where roleDemand[k] >= performanceDemandMin.
 * Returns null when outcome is 0/null/undefined or no intelligence meets performanceDemandMin.
 */
export function mapRehearsalToObservationScores(
  outcome: number | null | undefined,
  roleDemand: Partial<Record<IntelligenceKey, number>>,
  performanceDemandMin: number = DEFAULT_PERFORMANCE_DEMAND_MIN,
): Partial<Record<IntelligenceKey, ObservationScore>> | null {
  assertFiniteNumber(performanceDemandMin, 'performanceDemandMin');
  if (performanceDemandMin < 0 || performanceDemandMin > 100) {
    throw new RangeError('performanceDemandMin must be between 0 and 100');
  }

  const score = mapRehearsalOutcomeToScore(outcome);
  if (score === null) {
    return null;
  }

  const scores: Partial<Record<IntelligenceKey, ObservationScore>> = {};
  let matched = 0;

  for (const key of INTELLIGENCE_KEYS) {
    const demand = roleDemand[key];
    if (demand === undefined || demand === null) {
      continue;
    }
    assertFiniteNumber(demand, `roleDemand.${key}`);
    if (demand < 0 || demand > 100) {
      throw new RangeError(`roleDemand.${key} must be between 0 and 100`);
    }
    if (demand >= performanceDemandMin) {
      scores[key] = score;
      matched += 1;
    }
  }

  return matched > 0 ? scores : null;
}

/**
 * Maps a TwinWorks rehearsal outcome and role demand map directly to evidence-step scoring events.
 * Uses roleWeight = null per Spec 1.3 (a 0 score never occurs for rehearsals).
 */
export function mapRehearsalToEvents(
  outcome: number | null | undefined,
  roleDemand: Partial<Record<IntelligenceKey, number>>,
  options?: RehearsalMappingOptions,
): RehearsalEventEntry[] {
  const scores = mapRehearsalToObservationScores(
    outcome,
    roleDemand,
    options?.performanceDemandMin ?? DEFAULT_PERFORMANCE_DEMAND_MIN,
  );
  if (!scores) {
    return [];
  }

  const profileHidden = options?.profileHidden ?? true;
  const entries: RehearsalEventEntry[] = [];

  for (const key of INTELLIGENCE_KEYS) {
    const score = scores[key];
    if (score === undefined) {
      continue;
    }
    const event = observationToEvent(score, null, profileHidden, {
      respondentRole: options?.respondentRole,
      settings: options?.settings,
    });
    if (event) {
      entries.push({ intelligence: key, score, event });
    }
  }

  return entries;
}
