import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { DOMAIN_ORDER, DomainCode, InstrumentItem, ResponseCode } from './types/instrument';
import { LensSeedService } from './lens-seed.service';
import {
  IncompleteAssessmentError,
  LensScoringService,
  bandForAvgCode,
  pointsForCode,
  scoreDomainSummary,
} from './scoring.service';

function buildFixtureAnswers(
  items: readonly InstrumentItem[],
  opts: {
    domainCodes?: Partial<Record<DomainCode, ResponseCode>>;
    itemOverrides?: Partial<Record<DomainCode, ResponseCode[]>>;
    defaultCode?: ResponseCode;
  },
): Record<string, ResponseCode> {
  const answers: Record<string, ResponseCode> = {};
  const byDomain = new Map<DomainCode, InstrumentItem[]>();
  for (const d of DOMAIN_ORDER) byDomain.set(d, []);
  for (const it of items) byDomain.get(it.domainCode)?.push(it);

  for (const d of DOMAIN_ORDER) {
    const list = byDomain.get(d)!;
    const override = opts.itemOverrides?.[d];
    const domainCode = opts.domainCodes?.[d] ?? opts.defaultCode ?? 3;
    list.forEach((item, idx) => {
      answers[item.itemKey] = override ? override[idx] : domainCode;
    });
  }
  return answers;
}

describe('LensScoringService (ZERO_FLOOR_V1)', () => {
  const seedService = new LensSeedService();
  const scoringService = new LensScoringService();
  const seed = seedService.getInstrumentSeed('EBA_OBS');

  it('maps responseCode 1..5 using ZERO_FLOOR_V1 and rejects booleans/out-of-range with 400', () => {
    expect(pointsForCode(1)).toBe(5);
    expect(pointsForCode(2)).toBe(4);
    expect(pointsForCode(3)).toBe(3);
    expect(pointsForCode(4)).toBe(2);
    expect(pointsForCode(5)).toBe(0);

    for (const bad of [
      0,
      6,
      -1,
      2.5,
      NaN,
      Infinity,
      true as unknown as number,
      false as unknown as number,
    ]) {
      expect(() => pointsForCode(bad)).toThrow(BadRequestException);
    }
    expect(() =>
      scoringService.scoreAssessment({
        instrument: seed.instrument,
        items: seed.items,
        answers: { [seed.items[0].itemKey]: true as unknown as ResponseCode },
      }),
    ).toThrow(BadRequestException);
  });

  it('maps avgCode to EBA bands with 1e-9 tolerance, minAvgCode, and inclusiveMax', () => {
    expect(bandForAvgCode(1.0)).toBe('GREEN');
    expect(bandForAvgCode(2.0 + 5e-10)).toBe('GREEN');
    expect(bandForAvgCode(2.001)).toBe('YELLOW');
    expect(bandForAvgCode(3.0 + 5e-10)).toBe('YELLOW');
    expect(bandForAvgCode(3.001)).toBe('LIGHT_RED');
    expect(bandForAvgCode(4.0 + 5e-10)).toBe('LIGHT_RED');
    expect(bandForAvgCode(4.001)).toBe('RED');

    const exclusiveBands = [
      {
        code: 'GREEN' as const,
        minAvgCode: 1,
        maxAvgCode: 2,
        inclusiveMax: false,
        label: 'Strong',
        guidance: '',
      },
      {
        code: 'YELLOW' as const,
        minAvgCode: 2,
        maxAvgCode: 3,
        inclusiveMax: true,
        label: 'Emerging',
        guidance: '',
      },
    ];
    expect(bandForAvgCode(1.99, exclusiveBands)).toBe('GREEN');
    expect(bandForAvgCode(2.0, exclusiveBands)).toBe('YELLOW');
  });

  it('passes F1–F3 uniform fixtures (CA 40/40 GREEN, CD 0/40 RED, Unsure 24/40 YELLOW)', () => {
    const f1 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, { defaultCode: 1 }),
      bands: seed.bands,
    });
    expect(f1.domains.every((d) => d.points === 40 && d.pct === 100 && d.band === 'GREEN')).toBe(
      true,
    );
    expect(f1.top3).toEqual(['L', 'LM', 'S', 'BK', 'M', 'IP', 'IA', 'N']);
    expect(f1.top3Tie).toBe(true);

    const f2 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, { defaultCode: 5 }),
      bands: seed.bands,
    });
    expect(f2.domains.every((d) => d.points === 0 && d.pct === 0 && d.band === 'RED')).toBe(true);

    const f3 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, { defaultCode: 3 }),
      bands: seed.bands,
    });
    expect(f3.domains.every((d) => d.points === 24 && d.pct === 60 && d.band === 'YELLOW')).toBe(
      true,
    );
  });

  it('passes F4–F7 mixed tie, polarity, rounding, and P-07 Naturalist fixtures', () => {
    const f4 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, {
        domainCodes: { L: 5, LM: 5, S: 3, BK: 3, M: 2, IP: 5, IA: 5, N: 1 },
      }),
      bands: seed.bands,
    });
    expect(f4.top3).toEqual(['N', 'M', 'S', 'BK']);
    expect(f4.top3Tie).toBe(true);

    const f5 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, {
        defaultCode: 5,
        itemOverrides: { N: [1, 1, 1, 1, 5, 5, 5, 5] },
      }),
      bands: seed.bands,
    });
    const f5N = f5.domains.find((d) => d.code === 'N')!;
    expect(f5N.points).toBe(20);
    expect(f5N.avgCode).toBe(3.0);
    expect(f5N.band).toBe('YELLOW');

    const f6 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, {
        defaultCode: 5,
        itemOverrides: { N: [2, 2, 2, 2, 2, 2, 2, 3] },
      }),
      bands: seed.bands,
    });
    const f6N = f6.domains.find((d) => d.code === 'N')!;
    expect(f6N.points).toBe(31);
    expect(f6N.avgCode).toBe(2.125);
    expect(f6N.band).toBe('YELLOW');

    const f7 = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers: buildFixtureAnswers(seed.items, {
        defaultCode: 3,
        itemOverrides: { N: [1, 1, 2, 1, 3, 1, 2, 1] },
      }),
      bands: seed.bands,
    });
    const f7N = f7.domains.find((d) => d.code === 'N')!;
    expect(f7N.points).toBe(36);
    expect(f7N.pct).toBe(90);
    expect(f7N.avgCode).toBe(1.5);
    expect(f7N.band).toBe('GREEN');
  });

  it('passes F8 summary scaling and 20-pt instrument scoring without hardcoding 40', () => {
    expect(scoreDomainSummary(14, 20)).toEqual({ points: 14, maxPoints: 20, pct: 70 });
    expect(() => scoreDomainSummary(10, 0)).toThrow(BadRequestException);
  });

  it('throws 422 IncompleteAssessmentError (UnprocessableEntityException) when items are missing', () => {
    const answers: Record<string, ResponseCode> = {};
    for (const it of seed.items) {
      if (it.displayOrder !== 12 && it.displayOrder !== 40) {
        answers[it.itemKey] = 2;
      }
    }

    expect(() =>
      scoringService.scoreAssessment({
        instrument: seed.instrument,
        items: seed.items,
        answers,
      }),
    ).toThrow(IncompleteAssessmentError);

    try {
      scoringService.scoreAssessment({
        instrument: seed.instrument,
        items: seed.items,
        answers,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(UnprocessableEntityException);
      const e = err as IncompleteAssessmentError;
      expect(e.getStatus()).toBe(422);
      expect(e.code).toBe('INCOMPLETE');
      expect(e.missingDisplayOrders).toEqual([12, 40]);
    }
  });

  it('supports allowSkippedItems=true without penalizing denominator', () => {
    const answers = buildFixtureAnswers(seed.items, { defaultCode: 2 });
    const lItems = seed.items.filter((i) => i.domainCode === 'L');
    delete answers[lItems[0].itemKey];
    delete answers[lItems[1].itemKey];

    const res = scoringService.scoreAssessment({
      instrument: seed.instrument,
      items: seed.items,
      answers,
      options: { allowSkippedItems: true },
    });
    const lin = res.domains.find((d) => d.code === 'L')!;
    expect(lin.answeredCount).toBe(6);
    expect(lin.points).toBe(24);
    expect(lin.maxPoints).toBe(30);
    expect(lin.pct).toBe(80);
    expect(res.skippedCount).toBe(2);
    expect(res.missingDisplayOrders).toEqual(
      [lItems[0].displayOrder, lItems[1].displayOrder].sort((a, b) => a - b),
    );
  });
});
