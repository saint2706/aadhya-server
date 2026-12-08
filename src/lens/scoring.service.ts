import { BadRequestException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  AnswerInput,
  BandCode,
  BandDefinition,
  DOMAIN_ORDER,
  DomainCode,
  DomainScoreResult,
  InstrumentDefinition,
  InstrumentItem,
  ResponseCode,
  ScoringOptions,
  ScoringResult,
} from './types/instrument';

/**
 * Authoritative server-side LensScoringService for Project A (Lens) inside LensModule.
 * Implements URF-locked ZERO_FLOOR_V1 single-assessment scoring with zero hardcoded 64/8/40 bounds.
 * Owners: SRS (Scoring & Validity) & AB (TypeScript Engine).
 */

export const DEFAULT_BANDS: readonly BandDefinition[] = [
  {
    code: 'GREEN',
    minAvgCode: 1,
    maxAvgCode: 2,
    inclusiveMax: true,
    label: 'Strong',
    guidance: 'Dominant in EBA settings. Prioritise for pathway planning.',
  },
  {
    code: 'YELLOW',
    minAvgCode: 2,
    maxAvgCode: 3,
    inclusiveMax: true,
    label: 'Emerging',
    guidance: 'Emerging strength. Support with EBA activities; re-assess in 6 months.',
  },
  {
    code: 'LIGHT_RED',
    minAvgCode: 3,
    maxAvgCode: 4,
    inclusiveMax: true,
    label: 'Limited',
    guidance: 'Little seen so far. Try other settings or allow more time.',
  },
  {
    code: 'RED',
    minAvgCode: 4,
    maxAvgCode: 5,
    inclusiveMax: true,
    label: 'Not yet dominant',
    guidance: 'Not a leading area for now. Not a deficit; re-assess later.',
  },
];

export class IncompleteAssessmentError extends UnprocessableEntityException {
  public readonly statusCode = 422;
  public readonly code = 'INCOMPLETE';
  public readonly missingDisplayOrders: number[];

  constructor(missingDisplayOrders: number[]) {
    super({
      message: `Assessment is incomplete; missing displayOrders: ${missingDisplayOrders.join(', ')}`,
      code: 'INCOMPLETE',
      missingDisplayOrders,
    });
    this.name = 'IncompleteAssessmentError';
    this.missingDisplayOrders = missingDisplayOrders;
  }
}

/**
 * Rule ZERO_FLOOR_V1: 1->5, 2->4, 3->3, 4->2, 5->0.
 * Matches URF Google Sheet `=IF(code=5, 0, 6-code)`.
 */
export function pointsForCode(code: number): number {
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 1 || code > 5) {
    throw new BadRequestException(`Invalid responseCode ${String(code)}; expected integer 1..5`);
  }
  return code === 5 ? 0 : 6 - code;
}

/**
 * Maps an average response code (1.000..5.000) to its EBA band with 1e-9 tolerance (Tech Spec §6.3),
 * enforcing both minAvgCode and inclusiveMax bounds.
 */
export function bandForAvgCode(
  avgCode: number,
  bands: readonly BandDefinition[] = DEFAULT_BANDS,
): BandCode {
  if (bands.length === 0) {
    throw new BadRequestException('At least one BandDefinition is required');
  }
  if (avgCode < bands[0].minAvgCode - 1e-9) {
    return bands[0].code;
  }
  for (const band of bands) {
    const aboveMin = avgCode >= band.minAvgCode - 1e-9;
    const withinMax = band.inclusiveMax
      ? avgCode <= band.maxAvgCode + 1e-9
      : avgCode < band.maxAvgCode - 1e-9;
    if (aboveMin && withinMax) {
      return band.code;
    }
  }
  return bands[bands.length - 1].code;
}

export function normalizeAnswerMap(
  items: readonly InstrumentItem[],
  answers: AnswerInput,
): Map<string, ResponseCode | null> {
  const byDisplayOrder = new Map<number, InstrumentItem>();
  const byItemKey = new Map<string, InstrumentItem>();
  for (const item of items) {
    byDisplayOrder.set(item.displayOrder, item);
    byItemKey.set(item.itemKey, item);
  }

  const out = new Map<string, ResponseCode | null>();

  const recordAnswer = (key: string, val: unknown) => {
    if (val === null || val === undefined) return;
    if (typeof val === 'boolean' || (typeof val === 'string' && val.trim() === '')) {
      throw new BadRequestException(
        `Invalid responseCode ${String(val)} for ${key}; expected integer 1..5`,
      );
    }
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isInteger(num) || num < 1 || num > 5) {
      throw new BadRequestException(
        `Invalid responseCode ${String(val)} for ${key}; expected integer 1..5`,
      );
    }
    out.set(key, num as ResponseCode);
  };

  if (Array.isArray(answers)) {
    for (const entry of answers) {
      if (entry.itemKey && byItemKey.has(entry.itemKey)) {
        recordAnswer(entry.itemKey, entry.responseCode);
      } else if (entry.displayOrder !== undefined && byDisplayOrder.has(entry.displayOrder)) {
        const item = byDisplayOrder.get(entry.displayOrder)!;
        recordAnswer(item.itemKey, entry.responseCode);
      }
    }
  } else {
    for (const [k, v] of Object.entries(answers)) {
      if (byItemKey.has(k)) {
        recordAnswer(k, v);
      } else {
        const ord = Number(k);
        if (Number.isInteger(ord) && byDisplayOrder.has(ord)) {
          recordAnswer(byDisplayOrder.get(ord)!.itemKey, v);
        }
      }
    }
  }

  return out;
}

/**
 * Scores a completed (or optionally skipped-item) assessment against instrument items using ZERO_FLOOR_V1.
 */
export function scoreAssessment(params: {
  instrument: Pick<InstrumentDefinition, 'code' | 'version' | 'maxPointsPerDomain'>;
  items: readonly InstrumentItem[];
  answers: AnswerInput;
  bands?: readonly BandDefinition[];
  options?: ScoringOptions;
}): ScoringResult {
  const { instrument, items, answers, bands = DEFAULT_BANDS, options = {} } = params;
  const allowSkippedItems = options.allowSkippedItems ?? false;
  const scoringRuleVersion = options.scoringRuleVersion ?? 'ZERO_FLOOR_V1';
  const maxPointPerItem = 5;

  const answerMap = normalizeAnswerMap(items, answers);
  const missingDisplayOrders: number[] = [];

  for (const item of items) {
    const code = answerMap.get(item.itemKey);
    if (code === undefined || code === null) {
      missingDisplayOrders.push(item.displayOrder);
    }
  }
  missingDisplayOrders.sort((a, b) => a - b);

  if (!allowSkippedItems && missingDisplayOrders.length > 0) {
    throw new IncompleteAssessmentError(missingDisplayOrders);
  }

  const domainBuckets = new Map<DomainCode, InstrumentItem[]>();
  for (const d of DOMAIN_ORDER) {
    domainBuckets.set(d, []);
  }
  for (const item of items) {
    domainBuckets.get(item.domainCode)?.push(item);
  }

  const rawResults: Array<Omit<DomainScoreResult, 'rank' | 'inTop3'>> = [];

  for (const code of DOMAIN_ORDER) {
    const domainItems = domainBuckets.get(code) ?? [];
    let pts = 0;
    let codeSum = 0;
    let answeredCount = 0;

    for (const item of domainItems) {
      const resp = answerMap.get(item.itemKey);
      if (resp !== undefined && resp !== null) {
        pts += pointsForCode(resp);
        codeSum += resp;
        answeredCount += 1;
      }
    }

    let domainMax = instrument.maxPointsPerDomain;
    if (allowSkippedItems) {
      domainMax = answeredCount * maxPointPerItem;
    } else if (domainItems.length > 0) {
      domainMax = domainItems.length * maxPointPerItem;
    }

    const rawAvg = answeredCount > 0 ? codeSum / answeredCount : null;
    const avgCode = rawAvg !== null ? Math.round(rawAvg * 1000) / 1000 : null;
    const band = avgCode !== null ? bandForAvgCode(avgCode, bands) : null;
    const pct = domainMax > 0 ? Math.round((pts / domainMax) * 100) : 0;

    rawResults.push({
      code,
      points: pts,
      maxPoints: domainMax,
      pct,
      avgCode,
      band,
      answeredCount,
      totalItems: domainItems.length,
    });
  }

  // Sort by points descending, then fixed DOMAIN_ORDER for stability (Tech Spec §6.2)
  const sorted = rawResults.slice().sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return DOMAIN_ORDER.indexOf(a.code) - DOMAIN_ORDER.indexOf(b.code);
  });

  // Competition ranking (1, 2, 2, 4) and Top 3 cutoff (includes all ties for 3rd place)
  const thirdPlace = sorted[Math.min(2, sorted.length - 1)];
  const thirdPlacePoints = thirdPlace.points;
  let currentRank = 1;
  const ranked: DomainScoreResult[] = sorted.map((entry, idx) => {
    if (idx > 0 && entry.points < sorted[idx - 1].points) {
      currentRank = idx + 1;
    }
    const inTop3 = entry.points >= thirdPlacePoints;
    return {
      ...entry,
      rank: currentRank,
      inTop3,
    };
  });

  const top3 = ranked.filter((d) => d.inTop3).map((d) => d.code);
  const top3Tie = top3.length > 3;

  return {
    instrument: `${instrument.code}@${instrument.version}`,
    scoringRuleVersion,
    maxPointsPerDomain: instrument.maxPointsPerDomain,
    domains: ranked,
    top3,
    top3Tie,
    skippedCount: missingDisplayOrders.length,
    missingDisplayOrders,
  };
}

/**
 * Summary-level domain percentage helper for future instruments with arbitrary maxPoints (e.g. 14 of 20 -> 70%).
 */
export function scoreDomainSummary(
  points: number,
  maxPoints: number,
): {
  points: number;
  maxPoints: number;
  pct: number;
} {
  if (!Number.isFinite(points) || !Number.isFinite(maxPoints) || maxPoints <= 0) {
    throw new BadRequestException(`maxPoints must be positive; got ${String(maxPoints)}`);
  }
  return {
    points,
    maxPoints,
    pct: Math.round((points / maxPoints) * 100),
  };
}

@Injectable()
export class LensScoringService {
  scoreAssessment = scoreAssessment;
  pointsForCode = pointsForCode;
  bandForAvgCode = bandForAvgCode;
  scoreDomainSummary = scoreDomainSummary;
}
