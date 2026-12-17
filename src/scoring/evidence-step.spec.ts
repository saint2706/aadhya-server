import {
  DEFAULT_LENS_REQUIRE_ALL_64,
  DEFAULT_SCORING_SETTINGS,
  INTELLIGENCE_KEYS,
  INTELLIGENCE_KEY_TO_LEGACY,
  INTELLIGENCE_KEY_TO_LENS_DOMAIN,
  LEGACY_TO_INTELLIGENCE_KEY,
  LENS_DOMAIN_TO_INTELLIGENCE_KEY,
  applyBatch,
  applyStep,
  countClearEventsInWindow,
  getBand,
  isReCheckDue,
  legacyImportEvent,
  lensAnswerToEvent,
  lensDomainToIntelligenceKey,
  observationToEvent,
  recompute,
  rehearsalOutcomeToEvent,
  rehearsalOutcomeToObservation,
  toIntelligenceKey,
  toLegacyIntelligenceKey,
  type RecomputeEvent,
  type ScoringEvent,
} from './index';

const round1 = (value: number): number => Math.round(value * 10) / 10;

const codesToEvents = (codes: number[]): ScoringEvent[] =>
  codes.map((code) => lensAnswerToEvent(code)).filter((ev): ev is ScoringEvent => ev !== null);

describe('Scoring Engine (Spec Section 1)', () => {
  describe('defaults and canonical intelligence key mappings', () => {
    it('matches section 2 default settings', () => {
      expect(DEFAULT_SCORING_SETTINGS).toEqual({
        model: 'LEGACY_SUM',
        stepRate: 0.1,
        start: 50,
        cap: 95,
        floor: 5,
        partialStrength: 0.5,
        profileSeenMultiplier: 0.5,
        zeroScoreStrength: 0.5,
        minClearForBand: 5,
        clearWindowDays: 365,
        recheckAfterDays: 182,
        bands: {
          GREEN: 70,
          YELLOW: 50,
          LIGHT_RED: 30,
        },
        respondentWeight: {
          TEACHER: 1,
          PARENT: 1,
          FACILITATOR: 1,
          STUDENT: 1,
        },
      });
      expect(DEFAULT_LENS_REQUIRE_ALL_64).toBe(true);
    });

    it('maps all 8 Lens domain codes and legacy keys bijectively to Trajectory keys', () => {
      expect(LENS_DOMAIN_TO_INTELLIGENCE_KEY).toEqual({
        S: 'spa',
        BK: 'kin',
        LM: 'log',
        L: 'lin',
        M: 'mus',
        IP: 'inter',
        IA: 'intra',
        N: 'nat',
      });

      expect(LEGACY_TO_INTELLIGENCE_KEY).toEqual({
        SPATIAL: 'spa',
        BODILY_KINESTHETIC: 'kin',
        LOGICAL_MATHEMATICAL: 'log',
        LINGUISTIC: 'lin',
        MUSICAL: 'mus',
        INTERPERSONAL: 'inter',
        INTRAPERSONAL: 'intra',
        NATURALISTIC: 'nat',
      });

      for (const key of INTELLIGENCE_KEYS) {
        const legacy = toLegacyIntelligenceKey(key);
        const lensCode = INTELLIGENCE_KEY_TO_LENS_DOMAIN[key];
        expect(INTELLIGENCE_KEY_TO_LEGACY[key]).toBe(legacy);
        expect(toIntelligenceKey(key)).toBe(key);
        expect(toIntelligenceKey(legacy)).toBe(key);
        expect(toIntelligenceKey(lensCode)).toBe(key);
        expect(lensDomainToIntelligenceKey(lensCode)).toBe(key);
      }

      expect(toIntelligenceKey('UNKNOWN')).toBeNull();
    });
  });

  describe('Spec 1.1 single step check values', () => {
    const agree = lensAnswerToEvent(1)!;
    const disagree = lensAnswerToEvent(5)!;

    it.each([
      [50, 5.0, 55.0],
      [60, 4.0, 64.0],
      [70, 3.0, 73.0],
      [75, 2.5, 77.5],
      [80, 2.0, 82.0],
      [90, 1.0, 91.0],
      [94, 0.6, 94.6],
    ])('one Completely agree from %d adds +%d -> %d', (start, expectedDelta, expectedScore) => {
      const next = applyStep(start, agree);
      expect(next - start).toBeCloseTo(expectedDelta, 6);
      expect(next).toBeCloseTo(expectedScore, 6);
    });

    it.each([
      [50, -5.0, 45.0],
      [70, -7.0, 63.0],
      [90, -9.0, 81.0],
    ])('one Completely disagree from %d adds %d -> %d', (start, expectedDelta, expectedScore) => {
      const next = applyStep(start, disagree);
      expect(next - start).toBeCloseTo(expectedDelta, 6);
      expect(next).toBeCloseTo(expectedScore, 6);
    });

    it('clamps to [FLOOR, CAP] = [5, 95]', () => {
      expect(applyStep(94.8, agree)).toBe(95);
      expect(applyStep(5.2, disagree)).toBe(5);
    });

    it('leaves score unchanged for null or strength-0 events', () => {
      expect(applyStep(62, null)).toBe(62);
      expect(applyStep(62, lensAnswerToEvent(3))).toBe(62);
    });
  });

  describe('Spec 1.3 event mappers', () => {
    it('maps Lens codes 1..5 and null', () => {
      expect(lensAnswerToEvent(1)).toEqual({ target: 100, strength: 1 });
      expect(lensAnswerToEvent(2)).toEqual({ target: 100, strength: 0.5 });
      expect(lensAnswerToEvent(3)).toEqual({ target: null, strength: 0 });
      expect(lensAnswerToEvent(4)).toEqual({ target: 0, strength: 0.5 });
      expect(lensAnswerToEvent(5)).toEqual({ target: 0, strength: 1 });
      expect(lensAnswerToEvent(null)).toBeNull();
      expect(lensAnswerToEvent(undefined)).toBeNull();
    });

    it('applies optional respondentWeight setting to Lens answers', () => {
      expect(
        lensAnswerToEvent(1, {
          respondentRole: 'PARENT',
          settings: { respondentWeight: { PARENT: 0.5 } },
        }),
      ).toEqual({ target: 100, strength: 0.5 });
    });

    it('maps observation scores 0..3 with roleWeight and profileHidden modifier', () => {
      expect(observationToEvent(3, null, true)).toEqual({
        target: 100,
        strength: 1,
        profileHidden: true,
      });
      expect(observationToEvent(2, null, true)).toEqual({
        target: 100,
        strength: 0.5,
        profileHidden: true,
      });
      expect(observationToEvent(1, 0.8, true)).toEqual({
        target: null,
        strength: 0,
        profileHidden: true,
      });
      expect(observationToEvent(0, 0.8, true)).toEqual({
        target: 0,
        strength: 0.4,
        profileHidden: true,
      });
      expect(observationToEvent(0, null, true)).toEqual({
        target: 0,
        strength: 0,
        profileHidden: true,
      });
      expect(observationToEvent(3, null, false)).toEqual({
        target: 100,
        strength: 0.5,
        profileHidden: false,
      });
      expect(observationToEvent(0, 0.8, false)).toEqual({
        target: 0,
        strength: 0.2,
        profileHidden: false,
      });
      expect(observationToEvent(null, 0.8, true)).toBeNull();
    });

    it('maps TwinWorks rehearsal outcomes per spec 1.3', () => {
      expect(rehearsalOutcomeToObservation(1)).toBe(3);
      expect(rehearsalOutcomeToObservation(0.5)).toBe(2);
      expect(rehearsalOutcomeToObservation(0)).toBeNull();
      expect(rehearsalOutcomeToObservation(null)).toBeNull();
      expect(rehearsalOutcomeToEvent(1)).toEqual({
        target: 100,
        strength: 1,
        profileHidden: true,
      });
      expect(rehearsalOutcomeToEvent(0.5)).toEqual({
        target: 100,
        strength: 0.5,
        profileHidden: true,
      });
      expect(rehearsalOutcomeToEvent(0)).toBeNull();
    });
  });

  describe('Spec 1.9 Lens golden values (within 0.1)', () => {
    const now = new Date('2026-12-17T12:00:00Z');

    it('8 x Unsure from 50 -> 50, clearCount 0, UNDER_RESEARCH', () => {
      const codes = [3, 3, 3, 3, 3, 3, 3, 3];
      const events: RecomputeEvent[] = codesToEvents(codes).map((ev) => ({
        visitId: 'v1',
        visitDate: '2026-12-10T10:00:00Z',
        ...ev,
      }));
      const result = recompute(events, { now });
      expect(round1(result.score)).toBe(50.0);
      expect(result.clearCount12m).toBe(0);
      expect(result.band).toBe('UNDER_RESEARCH');
      expect(result.lastEvidenceAt).toBeNull();
    });

    it('4 x code1 + 4 x code5 -> 50.0, clearCount 8, YELLOW', () => {
      const codes = [1, 1, 1, 1, 5, 5, 5, 5];
      const events: RecomputeEvent[] = codesToEvents(codes).map((ev) => ({
        visitId: 'v1',
        visitDate: '2026-12-10T10:00:00Z',
        ...ev,
      }));
      const result = recompute(events, { now });
      expect(round1(result.score)).toBe(50.0);
      expect(result.clearCount12m).toBe(8);
      expect(result.band).toBe('YELLOW');
    });

    it('4 x code1 + 4 x code3 -> 67.2, clearCount 4, UNDER_RESEARCH', () => {
      const codes = [1, 1, 1, 1, 3, 3, 3, 3];
      const events: RecomputeEvent[] = codesToEvents(codes).map((ev) => ({
        visitId: 'v1',
        visitDate: '2026-12-10T10:00:00Z',
        ...ev,
      }));
      const result = recompute(events, { now });
      expect(round1(result.score)).toBe(67.2);
      expect(result.clearCount12m).toBe(4);
      expect(result.band).toBe('UNDER_RESEARCH');
    });

    it('teacher [1,1,1,1,1,1,2,2] -> 76.0, +parent 8x3 -> 76.0, +parent 8x4 -> 59.3', () => {
      const teacher = codesToEvents([1, 1, 1, 1, 1, 1, 2, 2]);
      const parentUnsure = codesToEvents([3, 3, 3, 3, 3, 3, 3, 3]);
      const parentSomewhatDisagree = codesToEvents([4, 4, 4, 4, 4, 4, 4, 4]);

      const teacherOnly = applyBatch(50, teacher);
      expect(round1(teacherOnly)).toBe(76.0);
      expect(getBand(teacherOnly, 8)).toBe('GREEN');

      const withParentUnsure = applyBatch(50, [...teacher, ...parentUnsure]);
      expect(round1(withParentUnsure)).toBe(76.0);

      const withParentDisagree = applyBatch(50, [...teacher, ...parentSomewhatDisagree]);
      expect(round1(withParentDisagree)).toBe(59.3);
    });

    it('three full sittings of 8 x code1 -> 78.5, 90.7, 95.0 (cap)', () => {
      const sitting = codesToEvents([1, 1, 1, 1, 1, 1, 1, 1]);
      const s1 = applyBatch(50, sitting);
      const s2 = applyBatch(s1, sitting);
      const s3 = applyBatch(s2, sitting);

      expect(round1(s1)).toBe(78.5);
      expect(round1(s2)).toBe(90.7);
      expect(round1(s3)).toBe(95.0);
      expect(s3).toBe(95);
    });

    it('P-09 Musical live updates (55.0, 59.5, 61.5), multi-visit (73.4, 77.2, 66.8, 37.6), and one-visit 73.4', () => {
      // Live approximate score while Visit 1 is open: [1, 1, 2]
      expect(round1(applyBatch(50, codesToEvents([1])))).toBe(55.0);
      expect(round1(applyBatch(50, codesToEvents([1, 1])))).toBe(59.5);
      const afterV1 = applyBatch(50, codesToEvents([1, 1, 2]));
      expect(round1(afterV1)).toBe(61.5);

      // Visit 2: [1, 3, 1, 2, 1]
      const afterV2 = applyBatch(afterV1, codesToEvents([1, 3, 1, 2, 1]));
      expect(round1(afterV2)).toBe(73.4);

      // All 8 teacher answers in one visit also give 73.4
      const oneVisit = applyBatch(50, codesToEvents([1, 1, 2, 1, 3, 1, 2, 1]));
      expect(round1(oneVisit)).toBe(73.4);
      expect(oneVisit).toBeCloseTo(afterV2, 10);

      // Visit 3 (parent): [3, 3, 3, 3, 3, 3, 1, 2]
      const afterV3 = applyBatch(afterV2, codesToEvents([3, 3, 3, 3, 3, 3, 1, 2]));
      expect(round1(afterV3)).toBe(77.2);

      // Visit 4: [2, 2, 3, 4, 4, 5, 3, 2]
      const afterV4 = applyBatch(afterV3, codesToEvents([2, 2, 3, 4, 4, 5, 3, 2]));
      expect(round1(afterV4)).toBe(66.8);

      // Visit 5: [4, 5, 5, 4, 3, 5, 4, 5]
      const afterV5 = applyBatch(afterV4, codesToEvents([4, 5, 5, 4, 3, 5, 4, 5]));
      expect(round1(afterV5)).toBe(37.6);

      // Verify full recompute over the 5 visits reproduces the exact trajectory
      const visits: Array<{ visitId: string; visitDate: string; codes: number[] }> = [
        { visitId: 'v1', visitDate: '2026-01-10T10:00:00Z', codes: [1, 1, 2] },
        { visitId: 'v2', visitDate: '2026-01-12T10:00:00Z', codes: [1, 3, 1, 2, 1] },
        { visitId: 'v3', visitDate: '2026-02-01T10:00:00Z', codes: [3, 3, 3, 3, 3, 3, 1, 2] },
        { visitId: 'v4', visitDate: '2026-06-01T10:00:00Z', codes: [2, 2, 3, 4, 4, 5, 3, 2] },
        { visitId: 'v5', visitDate: '2026-10-01T10:00:00Z', codes: [4, 5, 5, 4, 3, 5, 4, 5] },
      ];
      const recomputeEvents: RecomputeEvent[] = visits.flatMap((v) =>
        codesToEvents(v.codes).map((ev) => ({
          visitId: v.visitId,
          visitDate: v.visitDate,
          ...ev,
        })),
      );
      const folded = recompute(recomputeEvents, { now });
      expect(folded.history.map((h) => round1(h.scoreAfter))).toEqual([
        61.5, 73.4, 77.2, 66.8, 37.6,
      ]);
      expect(round1(folded.score)).toBe(37.6);
      expect(folded.band).toBe('LIGHT_RED');
    });
  });

  describe('order-independence, NaN/Infinity rejection, bands, and reCheckDue', () => {
    it('applyBatch is strictly order-independent across permutations', () => {
      const base = codesToEvents([1, 2, 3, 4, 5, 1, 4, 2, 3, 5]);
      const reversed = [...base].reverse();
      const interleaved = [
        base[4],
        base[0],
        base[9],
        base[2],
        base[7],
        base[1],
        base[6],
        base[3],
        base[8],
        base[5],
      ];

      const sBase = applyBatch(62.5, base);
      expect(applyBatch(62.5, reversed)).toBeCloseTo(sBase, 12);
      expect(applyBatch(62.5, interleaved)).toBeCloseTo(sBase, 12);
    });

    it('rejects NaN and Infinity inputs everywhere', () => {
      const validEv = lensAnswerToEvent(1)!;
      expect(() => applyStep(Number.NaN, validEv)).toThrow(RangeError);
      expect(() => applyStep(Number.POSITIVE_INFINITY, validEv)).toThrow(RangeError);
      expect(() => applyStep(50, { target: Number.NaN, strength: 1 })).toThrow(RangeError);
      expect(() => applyStep(50, { target: 100, strength: Number.NaN })).toThrow(RangeError);
      expect(() => applyStep(50, { target: 100, strength: Number.POSITIVE_INFINITY })).toThrow(
        RangeError,
      );
      expect(() => applyBatch(Number.NaN, [validEv])).toThrow(RangeError);
      expect(() => applyBatch(50, [{ target: 100, strength: Number.NaN }])).toThrow(RangeError);
      expect(() => lensAnswerToEvent(Number.NaN)).toThrow(RangeError);
      expect(() => observationToEvent(Number.NaN)).toThrow(RangeError);
      expect(() => observationToEvent(0, Number.NaN)).toThrow(RangeError);
      expect(() => rehearsalOutcomeToObservation(Number.NaN)).toThrow(RangeError);
      expect(() => legacyImportEvent(Number.NaN, 40)).toThrow(RangeError);
      expect(() => legacyImportEvent(20, Number.POSITIVE_INFINITY)).toThrow(RangeError);
      expect(() => getBand(Number.NaN, 8)).toThrow(RangeError);
      expect(() => getBand(60, Number.NaN)).toThrow(RangeError);
      expect(() =>
        recompute([
          {
            visitId: 'ov-1',
            visitDate: '2026-12-01T00:00:00Z',
            kind: 'OVERRIDE',
            setValue: Number.NaN,
          },
        ]),
      ).toThrow(RangeError);
    });

    it('evaluates bands, configurable clearWindowDays, and reCheckDue (182 days)', () => {
      expect(getBand(85, 4)).toBe('UNDER_RESEARCH');
      expect(getBand(70, 5)).toBe('GREEN');
      expect(getBand(69.9, 5)).toBe('YELLOW');
      expect(getBand(50, 5)).toBe('YELLOW');
      expect(getBand(49.9, 5)).toBe('LIGHT_RED');
      expect(getBand(30, 5)).toBe('LIGHT_RED');
      expect(getBand(29.9, 5)).toBe('RED');

      const now = new Date('2026-12-17T00:00:00Z');
      const dayMs = 86_400_000;
      expect(isReCheckDue(null, now)).toBe(false);
      expect(isReCheckDue(new Date(now.getTime() - 182 * dayMs), now)).toBe(false);
      expect(isReCheckDue(new Date(now.getTime() - (182 * dayMs + 1)), now)).toBe(true);
      expect(
        isReCheckDue(new Date(now.getTime() - 100 * dayMs), now, { recheckAfterDays: 90 }),
      ).toBe(true);

      const recentEvents = [
        { strength: 1, occurredAt: new Date(now.getTime() - 400 * dayMs) },
        { strength: 1, occurredAt: new Date(now.getTime() - 200 * dayMs) },
        { strength: 0, occurredAt: new Date(now.getTime() - 10 * dayMs) },
        { strength: 0.5, occurredAt: new Date(now.getTime() - 5 * dayMs) },
      ];
      expect(countClearEventsInWindow(recentEvents, now, 365)).toBe(2);
      expect(countClearEventsInWindow(recentEvents, now, 30)).toBe(1);
    });
  });

  describe('Spec 1.6 & 1.7 recompute with visit ordering and OVERRIDE resets', () => {
    it('sorts shuffled visits by (visitDate, visitId) and resets score on OVERRIDE', () => {
      const now = new Date('2026-12-17T00:00:00Z');
      const v1Events: RecomputeEvent[] = codesToEvents([1, 1, 1, 1, 1, 1, 1, 1]).map((ev) => ({
        visitId: 'visit-1',
        visitDate: '2026-06-01T10:00:00Z',
        ...ev,
      }));
      const overrideEvent: RecomputeEvent = {
        visitId: 'override-1',
        visitDate: '2026-07-01T10:00:00Z',
        kind: 'OVERRIDE',
        source: 'OVERRIDE',
        setValue: 40,
      };
      const v2Event: RecomputeEvent = {
        visitId: 'visit-2',
        visitDate: '2026-08-01T10:00:00Z',
        ...lensAnswerToEvent(1)!,
      };

      // Pass out of chronological order to verify deterministic sorting
      const result = recompute([v2Event, overrideEvent, ...v1Events], { now });

      expect(result.history).toHaveLength(3);
      expect(result.history[0].visitId).toBe('visit-1');
      expect(round1(result.history[0].scoreAfter)).toBe(78.5);

      expect(result.history[1].visitId).toBe('override-1');
      expect(result.history[1].kind).toBe('OVERRIDE');
      expect(result.history[1].scoreAfter).toBe(40);

      // Subsequent single code 1 from 40: 40 + 0.1 * (100 - 40) = 46.0
      expect(result.history[2].visitId).toBe('visit-2');
      expect(result.score).toBeCloseTo(46.0, 6);
      expect(result.clearCount12m).toBe(9);
      expect(result.lastEvidenceAt?.toISOString()).toBe('2026-08-01T10:00:00.000Z');
      expect(result.band).toBe('LIGHT_RED');
      expect(result.reCheckDue).toBe(false);
    });

    it('breaks ties on identical visitDate using visitId order and clamps override setValue', () => {
      const result = recompute(
        [
          {
            visitId: 'b-step',
            visitDate: '2026-10-01T00:00:00Z',
            ...lensAnswerToEvent(5)!,
          },
          {
            visitId: 'a-override',
            visitDate: '2026-10-01T00:00:00Z',
            kind: 'OVERRIDE',
            setValue: 120,
          },
        ],
        { now: '2026-12-17T00:00:00Z' },
      );

      // Clamped override to 95, then 1x code 5: 95 + 0.1 * (0 - 95) = 85.5
      expect(result.history[0].scoreAfter).toBe(95);
      expect(result.score).toBeCloseTo(85.5, 6);
    });
  });

  describe('Spec 1.8 legacy import', () => {
    it('builds legacy import event for Lens 8-item form (max 40) and pictorial 4-item form (max 20)', () => {
      const lensImport = legacyImportEvent(34, 40, 8);
      expect(lensImport.target).toBe(85);
      expect(lensImport.alpha).toBeCloseTo(1 - Math.pow(0.9, 8), 10);
      expect(lensImport.imported).toBe(true);
      expect(lensImport.itemCount).toBe(8);

      // Applying from 50: 50 + (1 - 0.9^8) * (85 - 50)
      const expectedLens = 50 + (1 - Math.pow(0.9, 8)) * (85 - 50);
      expect(applyBatch(50, [lensImport])).toBeCloseTo(expectedLens, 10);

      // Full 40/40 Lens import equals one full sitting of 8 x code1 -> 78.5
      const maxLens = legacyImportEvent(40, 40, 8);
      expect(round1(applyBatch(50, [maxLens]))).toBe(78.5);

      const pictorial = legacyImportEvent(15, 20, 4);
      expect(pictorial.target).toBe(75);
      expect(pictorial.alpha).toBeCloseTo(1 - Math.pow(0.9, 4), 10);
      expect(pictorial.imported).toBe(true);

      const expectedPic = 50 + (1 - Math.pow(0.9, 4)) * (75 - 50);
      const folded = recompute(
        [
          {
            visitId: 'import-1',
            visitDate: '2026-11-01T00:00:00Z',
            source: 'IMPORT',
            ...pictorial,
          },
        ],
        { now: '2026-12-17T00:00:00Z' },
      );
      expect(folded.score).toBeCloseTo(expectedPic, 10);
    });

    it('rejects invalid legacy import bounds', () => {
      expect(() => legacyImportEvent(-1, 40, 8)).toThrow(RangeError);
      expect(() => legacyImportEvent(41, 40, 8)).toThrow(RangeError);
      expect(() => legacyImportEvent(10, 0, 8)).toThrow(RangeError);
      expect(() => legacyImportEvent(10, 40, 0)).toThrow(RangeError);
      expect(() => legacyImportEvent(10, 40, 2.5)).toThrow(RangeError);
    });
  });

  describe('Phase F1 respondent weights', () => {
    it('matches exact hand-computed score for a mixed-respondent batch with unequal weights and preserves UNDER_RESEARCH', () => {
      const weights = {
        TEACHER: 1.5,
        PARENT: 0.5,
        FACILITATOR: 1.2,
        STUDENT: 0.8,
      };
      const settings = { respondentWeight: weights };

      const eTeacher = lensAnswerToEvent(1, { respondentRole: 'TEACHER', settings })!;
      const eParent = lensAnswerToEvent(4, { respondentRole: 'PARENT', settings })!;
      const eStudent = lensAnswerToEvent(2, { respondentRole: 'STUDENT', settings })!;
      const eFacilitator = observationToEvent(3, null, true, {
        respondentRole: 'FACILITATOR',
        settings,
      })!;

      expect(eTeacher).toEqual({ target: 100, strength: 1.5 });
      expect(eParent).toEqual({ target: 0, strength: 0.25 });
      expect(eStudent).toEqual({ target: 100, strength: 0.4 });
      expect(eFacilitator).toEqual({ target: 100, strength: 1.2, profileHidden: true });

      // Hand-computed: keep = 0.85 * 0.975 * 0.96 * 0.88 = 0.700128, alpha = 0.299872
      // target = (150 + 0 + 40 + 120) / 3.35 = 310 / 3.35 = 92.53731343283582
      // score = 50 + 0.299872 * (310 / 3.35 - 50) = 62.75574925373134
      const expected = 50 + (1 - 0.85 * 0.975 * 0.96 * 0.88) * (310 / 3.35 - 50);
      const events = [eTeacher, eParent, eStudent, eFacilitator];
      expect(applyBatch(50, events)).toBeCloseTo(expected, 10);
      // Order-independent inside a batch
      expect(applyBatch(50, [...events].reverse())).toBeCloseTo(expected, 10);

      // High weights (up to 2.0) still cannot bypass UNDER_RESEARCH when clearCount12m < 5
      const folded = recompute(
        events.map((ev, idx) => ({
          id: `ev-${idx}`,
          visitId: 'visit-mixed',
          visitDate: '2026-12-10T10:00:00Z',
          target: ev.target,
          strength: ev.strength,
        })),
        { settings, now: '2026-12-17T00:00:00Z' },
      );
      expect(folded.score).toBeCloseTo(expected, 10);
      expect(folded.clearCount12m).toBe(4);
      expect(folded.band).toBe('UNDER_RESEARCH');
    });

    it('accepts boundary weights 0.1 and 2.0 and rejects weights outside [0.1, 2.0]', () => {
      expect(
        lensAnswerToEvent(1, {
          respondentRole: 'STUDENT',
          settings: { respondentWeight: { STUDENT: 0.1 } },
        }),
      ).toEqual({ target: 100, strength: 0.1 });

      expect(
        observationToEvent(3, null, true, {
          respondentRole: 'FACILITATOR',
          settings: { respondentWeight: { FACILITATOR: 2 } },
        }),
      ).toEqual({ target: 100, strength: 2, profileHidden: true });

      expect(() =>
        lensAnswerToEvent(1, {
          respondentRole: 'STUDENT',
          settings: { respondentWeight: { STUDENT: 0 } },
        }),
      ).toThrow(RangeError);

      expect(() =>
        lensAnswerToEvent(1, {
          respondentRole: 'TEACHER',
          settings: { respondentWeight: { TEACHER: 2.1 } },
        }),
      ).toThrow(RangeError);
    });
  });
});
