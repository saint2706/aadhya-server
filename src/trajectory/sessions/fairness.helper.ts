// Pure fairness report helper (C4).
// Computes mean observer scores per intelligence grouped by shade and by gender,
// flagging small groups (n < smallGroupMin, default 5) as "too few to compare".
// Zero Nest or TypeORM imports. Never includes PII in returned output.

import { INTELLIGENCE_KEYS, type IntelligenceKey } from '../../constants/intelligence.constants';

export const DEFAULT_SMALL_GROUP_MIN = 5;
export const TOO_FEW_TO_COMPARE_FLAG = 'too few to compare';

export interface FairnessObservationRecord {
  personId: string;
  intelligence: IntelligenceKey;
  score: number;
  shade?: string | null;
  shades?: ReadonlyArray<string | { shade: string }>;
  gender?: string | null;
}

export interface FairnessIntelligenceStat {
  meanScore: number;
  count: number;
  studentCount: number;
  tooFewToCompare: boolean;
  flag: string | null;
}

export interface FairnessGroupSummary {
  studentCount: number;
  observationCount: number;
  tooFewToCompare: boolean;
  flag: string | null;
  intelligences: Partial<Record<IntelligenceKey, FairnessIntelligenceStat>>;
}

export interface FairnessReport {
  smallGroupMin: number;
  totalObservations: number;
  totalStudents: number;
  observationsWithoutShade: number;
  observationsWithoutGender: number;
  byShade: Record<string, FairnessGroupSummary>;
  byGender: Record<string, FairnessGroupSummary>;
}

interface IntelligenceAccumulator {
  sum: number;
  count: number;
  students: Set<string>;
}

interface GroupAccumulator {
  students: Set<string>;
  observationCount: number;
  byIntelligence: Map<IntelligenceKey, IntelligenceAccumulator>;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function extractShades(record: FairnessObservationRecord): string[] {
  const result = new Set<string>();
  if (typeof record.shade === 'string' && record.shade.trim().length > 0) {
    result.add(record.shade.trim());
  }
  if (Array.isArray(record.shades)) {
    for (const entry of record.shades) {
      if (typeof entry === 'string' && entry.trim().length > 0) {
        result.add(entry.trim());
      } else if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.shade === 'string' &&
        entry.shade.trim().length > 0
      ) {
        result.add(entry.shade.trim());
      }
    }
  }
  return Array.from(result);
}

function addToGroup(
  groups: Map<string, GroupAccumulator>,
  groupKey: string,
  personId: string,
  intelligence: IntelligenceKey,
  score: number,
): void {
  let group = groups.get(groupKey);
  if (!group) {
    group = {
      students: new Set<string>(),
      observationCount: 0,
      byIntelligence: new Map<IntelligenceKey, IntelligenceAccumulator>(),
    };
    groups.set(groupKey, group);
  }

  group.students.add(personId);
  group.observationCount += 1;

  let intelAcc = group.byIntelligence.get(intelligence);
  if (!intelAcc) {
    intelAcc = { sum: 0, count: 0, students: new Set<string>() };
    group.byIntelligence.set(intelligence, intelAcc);
  }
  intelAcc.sum += score;
  intelAcc.count += 1;
  intelAcc.students.add(personId);
}

function finalizeGroups(
  groups: Map<string, GroupAccumulator>,
  smallGroupMin: number,
): Record<string, FairnessGroupSummary> {
  const sortedKeys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));
  const out: Record<string, FairnessGroupSummary> = {};

  for (const key of sortedKeys) {
    const acc = groups.get(key)!;
    const studentCount = acc.students.size;
    const groupTooFew = studentCount < smallGroupMin;

    const intelligences: Partial<Record<IntelligenceKey, FairnessIntelligenceStat>> = {};
    for (const k of INTELLIGENCE_KEYS) {
      const intelAcc = acc.byIntelligence.get(k);
      if (!intelAcc || intelAcc.count === 0) {
        continue;
      }
      const intelStudentCount = intelAcc.students.size;
      const intelTooFew = intelStudentCount < smallGroupMin;
      intelligences[k] = {
        meanScore: round2(intelAcc.sum / intelAcc.count),
        count: intelAcc.count,
        studentCount: intelStudentCount,
        tooFewToCompare: intelTooFew,
        flag: intelTooFew ? TOO_FEW_TO_COMPARE_FLAG : null,
      };
    }

    out[key] = {
      studentCount,
      observationCount: acc.observationCount,
      tooFewToCompare: groupTooFew,
      flag: groupTooFew ? TOO_FEW_TO_COMPARE_FLAG : null,
      intelligences,
    };
  }

  return out;
}

export function buildFairnessReport(
  records: ReadonlyArray<FairnessObservationRecord>,
  options?: { smallGroupMin?: number },
): FairnessReport {
  const smallGroupMin = options?.smallGroupMin ?? DEFAULT_SMALL_GROUP_MIN;
  if (typeof smallGroupMin !== 'number' || !Number.isInteger(smallGroupMin) || smallGroupMin < 1) {
    throw new RangeError('smallGroupMin must be a positive integer');
  }

  const validKeys = new Set<string>(INTELLIGENCE_KEYS);
  const byShadeAcc = new Map<string, GroupAccumulator>();
  const byGenderAcc = new Map<string, GroupAccumulator>();
  const allStudents = new Set<string>();
  let observationsWithoutShade = 0;
  let observationsWithoutGender = 0;

  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!validKeys.has(record.intelligence)) {
      throw new RangeError(
        `records[${i}].intelligence "${String(record.intelligence)}" is invalid`,
      );
    }
    if (
      typeof record.score !== 'number' ||
      !Number.isFinite(record.score) ||
      record.score < 0 ||
      record.score > 3
    ) {
      throw new RangeError(`records[${i}].score must be a finite number between 0 and 3`);
    }

    allStudents.add(record.personId);

    const shades = extractShades(record);
    if (shades.length === 0) {
      observationsWithoutShade += 1;
    } else {
      for (const shade of shades) {
        addToGroup(byShadeAcc, shade, record.personId, record.intelligence, record.score);
      }
    }

    const gender =
      typeof record.gender === 'string' && record.gender.trim().length > 0
        ? record.gender.trim()
        : null;
    if (!gender) {
      observationsWithoutGender += 1;
    } else {
      addToGroup(byGenderAcc, gender, record.personId, record.intelligence, record.score);
    }
  }

  return {
    smallGroupMin,
    totalObservations: records.length,
    totalStudents: allStudents.size,
    observationsWithoutShade,
    observationsWithoutGender,
    byShade: finalizeGroups(byShadeAcc, smallGroupMin),
    byGender: finalizeGroups(byGenderAcc, smallGroupMin),
  };
}
