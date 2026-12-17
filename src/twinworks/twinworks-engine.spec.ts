import * as fs from 'fs';
import { readFileSync } from 'fs';
import * as path from 'path';
import { join } from 'path';
import * as vm from 'vm';
import {
  COLOUR_VISION_CHECK_TEXT,
  HEARING_ALARM_ACTION,
  HEARING_ALARM_REASON,
  WORKPLACE_CHANGE_READING_TEXT,
  evaluatePhysicalCheck,
  getMatchReading,
  rehearseIntelligence,
  rehearsePlacement,
  resolveIntelligenceProfile,
  type TwinWorksRoleDefinition,
  type TwinWorksSupportDefinition,
} from './engine';
import { validateTwinWorksSeedData } from './twinworks-seed.service';

function loadUrfReferenceModel(): {
  rehearse: (profile: any, role: any, supportIds: string[]) => any;
  reading: (match: number) => string;
} {
  const refPath = join(process.cwd(), 'docs/scoring/urf-reference/TwinWorks_Reference_Model.js');
  const seedPath = join(process.cwd(), 'src/data/seed/TwinWorks_Seed.json');
  const code = readFileSync(refPath, 'utf8');
  const mod: { exports: any } = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    __dirname: path.dirname(refPath),
    __filename: refPath,
    require: (id: string) => {
      if (id === 'fs') {
        return {
          ...fs,
          readFileSync: (p: string, enc: BufferEncoding) =>
            p.endsWith('TwinWorks_Seed.json')
              ? fs.readFileSync(seedPath, enc)
              : fs.readFileSync(p, enc),
        };
      }
      if (id === 'path') {
        return path;
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(id);
    },
  };
  vm.runInNewContext(code, sandbox);
  return mod.exports;
}

const refModel = loadUrfReferenceModel();

const rawTwinWorksSeed = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/TwinWorks_Seed.json'), 'utf8'),
);
const rawPhysicalDraft = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/physical_minimums_draft.json'), 'utf8'),
);

const seedBundle = validateTwinWorksSeedData(rawTwinWorksSeed, rawPhysicalDraft);
const rolesById: Record<string, TwinWorksRoleDefinition> = Object.fromEntries(
  seedBundle.roles.map((r) => [r.id, r]),
);
const supportsById: Record<string, TwinWorksSupportDefinition> = Object.fromEntries(
  seedBundle.supports.map((s) => [s.id, s]),
);
const studentsByCode: Record<string, any> = Object.fromEntries(
  rawTwinWorksSeed.students.map((st: any) => [st.code, st]),
);

describe('TwinWorks pure engine (D1 & D2)', () => {
  describe('Reference parity against TwinWorks_Reference_Model.js', () => {
    it('matches URF reference formula across all 12 students x 33 roles x support sets', () => {
      const supportSets = [
        [],
        ['tactile', 'audio'],
        ['seating', 'buddy'],
        ['storyboard', 'isl', 'routine'],
        Object.keys(supportsById),
      ];

      for (const student of rawTwinWorksSeed.students) {
        for (const role of rawTwinWorksSeed.roles) {
          for (const chosen of supportSets) {
            const expected = refModel.rehearse(student.profile, role, chosen);
            const actual = rehearseIntelligence(
              student.profile,
              rolesById[role.id],
              chosen,
              supportsById,
            );

            expect(actual.match).toBe(expected.match);
            expect(actual.matchNoSupports).toBe(expected.matchWithoutChanges);
            expect(actual.rows).toEqual(expected.rows);
            expect(getMatchReading(actual.match)).toBe(refModel.reading(expected.match));
          }
        }
      }
    });
  });

  describe('Golden unit tests (spec 3.5 / D2)', () => {
    it('P-02 with physical {vision: 25, movement: 70} as R01 with tactile+audio -> vision gap 35, closed 35, left 0, OK, match 88, matchNoSupports 76', () => {
      const p02 = studentsByCode['P-02'];
      const r01 = rolesById['R01'];

      const res = rehearsePlacement(
        p02.profile,
        { vision: 25, movement: 70 },
        r01,
        ['tactile', 'audio'],
        supportsById,
      );

      expect(res.match).toBe(88);
      expect(res.matchNoSupports).toBe(76);
      expect(res.intelligenceReading).toBe('Workable with more support or a bridge period');
      expect(res.physicalReading).toBe('OK');
      expect(res.readingText).toBe('Workable with more support or a bridge period');
      expect(res.draft).toBe(true);

      const visionLine = res.physical.find((l) => l.attr === 'vision');
      expect(visionLine).toMatchObject({
        attr: 'vision',
        min: 60,
        value: 25,
        gap: 35,
        closed: 35,
        left: 0,
        status: 'OK',
      });

      const movementLine = res.physical.find((l) => l.attr === 'movement');
      expect(movementLine).toMatchObject({
        attr: 'movement',
        min: 50,
        value: 70,
        gap: 0,
        closed: 0,
        left: 0,
        status: 'OK',
      });
    });

    it('P-06 with physical {vision: 80, movement: 30} as I01 with seating+buddy -> movement gap 45, closed 35, left 10, WORKPLACE_CHANGE_NEEDED', () => {
      const p06 = studentsByCode['P-06'];
      const i01 = rolesById['I01'];

      const intelOnly = rehearseIntelligence(p06.profile, i01, ['seating', 'buddy'], supportsById);
      const res = rehearsePlacement(
        p06.profile,
        { vision: 80, movement: 30 },
        i01,
        ['seating', 'buddy'],
        supportsById,
      );

      // Intelligence match & reading are NOT altered by physical check (golden P-06 I01 = 82 / 73)
      expect(res.match).toBe(82);
      expect(res.matchNoSupports).toBe(73);
      expect(res.match).toBe(intelOnly.match);
      expect(res.matchNoSupports).toBe(intelOnly.matchNoSupports);
      expect(res.intelligenceReading).toBe(getMatchReading(intelOnly.match));

      // Physical check flags WORKPLACE_CHANGE_NEEDED and sets sheet readingText
      expect(res.physicalReading).toBe('WORKPLACE_CHANGE_NEEDED');
      expect(res.readingText).toBe(WORKPLACE_CHANGE_READING_TEXT);
      expect(res.draft).toBe(true);

      const movementLine = res.physical.find((l) => l.attr === 'movement');
      expect(movementLine).toMatchObject({
        attr: 'movement',
        min: 75,
        value: 30,
        gap: 45,
        closed: 35,
        left: 10,
        status: 'WORKPLACE_CHANGE_NEEDED',
      });
    });

    it('lists not-chosen supports that help a short physical attribute', () => {
      const p06 = studentsByCode['P-06'];
      const i01 = rolesById['I01'];

      // Only seating chosen -> buddy (movement: 10) is not chosen and should be suggested
      const res = rehearsePlacement(
        p06.profile,
        { vision: 80, movement: 30 },
        i01,
        ['seating'],
        supportsById,
      );

      expect(res.physicalReading).toBe('WORKPLACE_CHANGE_NEEDED');
      const movementLine = res.physical.find((l) => l.attr === 'movement');
      expect(movementLine?.left).toBe(20);
      expect(movementLine?.couldAlsoTry).toContain('buddy');
      expect(res.physicalSuggestions).toEqual([
        { attr: 'movement', left: 20, couldAlsoTry: ['buddy'] },
      ]);
    });

    it('returns UNDER_RESEARCH when any required physical attribute is missing/null and never excludes the role', () => {
      const p02 = studentsByCode['P-02'];
      const r01 = rolesById['R01'];

      const res = rehearsePlacement(
        p02.profile,
        { vision: 25, movement: null },
        r01,
        ['tactile', 'audio'],
        supportsById,
      );

      expect(res.match).toBe(88);
      expect(res.physicalReading).toBe('UNDER_RESEARCH');
      const movementLine = res.physical.find((l) => l.attr === 'movement');
      expect(movementLine).toMatchObject({
        attr: 'movement',
        min: 50,
        value: null,
        gap: null,
        closed: null,
        left: null,
        status: 'UNDER_RESEARCH',
      });
    });

    it('returns OK with empty physical array for a role without physical minimums', () => {
      const p02 = studentsByCode['P-02'];
      const roleNoMins: TwinWorksRoleDefinition = {
        ...rolesById['R01'],
        id: 'R-NO-MINS',
        physicalMinimums: {},
      };

      const res = rehearsePlacement(p02.profile, {}, roleNoMins, ['tactile'], supportsById);
      expect(res.physical).toEqual([]);
      expect(res.physicalReading).toBe('OK');
      expect(res.readingText).toBe(res.intelligenceReading);
    });

    it('maps alias "mobility" to "movement" and adds required hearing < 30 alarm support for every role without blocking', () => {
      const p02 = studentsByCode['P-02'];
      const r01 = rolesById['R01'];
      const r09 = rolesById['R09'];

      const checkLow = evaluatePhysicalCheck(
        { vision: 70, mobility: 60, hearing: 25 },
        { vision: 60, mobility: 50 },
        [],
        supportsById,
      );

      expect(checkLow.physicalReading).toBe('OK');
      expect(checkLow.lines.find((l) => l.attr === 'movement')).toMatchObject({
        attr: 'movement',
        min: 50,
        value: 60,
        gap: 0,
        closed: 0,
        left: 0,
      });
      expect(checkLow.requiredSupports).toEqual([
        {
          support: HEARING_ALARM_ACTION,
          reason: HEARING_ALARM_REASON,
        },
      ]);
      expect(checkLow.workplaceActions).toEqual([
        {
          action: HEARING_ALARM_ACTION,
          reason: HEARING_ALARM_REASON,
          draft: false,
          openPoint: false,
        },
      ]);

      // Applies on any role via rehearsePlacement without lowering match or blocking
      const lowHearingR01 = rehearsePlacement(
        p02.profile,
        { vision: 25, movement: 70, hearing: 20 },
        r01,
        ['tactile', 'audio'],
        supportsById,
      );
      expect(lowHearingR01.match).toBe(88);
      expect(lowHearingR01.matchNoSupports).toBe(76);
      expect(lowHearingR01.physicalReading).toBe('OK');
      expect(lowHearingR01.requiredSupports).toEqual([
        { support: HEARING_ALARM_ACTION, reason: HEARING_ALARM_REASON },
      ]);

      // Hearing >= 30, missing, or null (UNDER_RESEARCH): no line, no block
      const checkOkHearing = evaluatePhysicalCheck(
        { vision: 70, movement: 60, hearing: 30 },
        { vision: 60, movement: 50 },
        [],
        supportsById,
      );
      expect(checkOkHearing.requiredSupports).toEqual([]);
      expect(checkOkHearing.workplaceActions).toEqual([]);

      const checkMissingHearing = rehearsePlacement(
        p02.profile,
        { vision: 80, movement: 80 },
        r09,
        [],
        supportsById,
      );
      expect(checkMissingHearing.requiredSupports).toEqual([]);

      const checkNullHearing = rehearsePlacement(
        p02.profile,
        { vision: 80, movement: 80, hearing: null },
        r09,
        [],
        supportsById,
      );
      expect(checkNullHearing.requiredSupports).toEqual([]);
      expect(checkNullHearing.physicalReading).toBe('OK');
    });

    it('adds non-blocking colour vision check line on seed roles R09, I02, I06 regardless of vision data without lowering match', () => {
      const p02 = studentsByCode['P-02'];
      const colourRoles = ['R09', 'I02', 'I06'];

      for (const roleId of colourRoles) {
        const role = rolesById[roleId];
        expect(role.colourVisionCheck).toBe(true);

        const intelOnly = rehearseIntelligence(p02.profile, role, [], supportsById);

        // With vision data present
        const withVision = rehearsePlacement(
          p02.profile,
          { vision: 85, movement: 80 },
          role,
          [],
          supportsById,
        );
        expect(withVision.match).toBe(intelOnly.match);
        expect(withVision.physicalReading).toBe('OK');
        expect(withVision.readingText).toBe(withVision.intelligenceReading);
        expect(withVision.checkLines).toHaveLength(1);
        expect(withVision.checkLines[0]).toMatchObject({
          check: COLOUR_VISION_CHECK_TEXT,
          blocking: false,
        });

        // With vision data missing
        const withoutVision = rehearsePlacement(p02.profile, null, role, [], supportsById);
        expect(withoutVision.match).toBe(intelOnly.match);
        expect(withoutVision.checkLines).toHaveLength(1);
        expect(withoutVision.checkLines[0]).toMatchObject({
          check: COLOUR_VISION_CHECK_TEXT,
          blocking: false,
        });
      }

      // Non-colour-vision roles (e.g. R01, I01) do NOT get the colour vision check line
      const r01Res = rehearsePlacement(
        p02.profile,
        { vision: 25, movement: 70 },
        rolesById['R01'],
        ['tactile', 'audio'],
        supportsById,
      );
      expect(r01Res.checkLines).toEqual([]);
      expect(r01Res.match).toBe(88);
      expect(r01Res.matchNoSupports).toBe(76);
    });
  });

  describe('Confirmed vs unconfirmed overrides and robustness', () => {
    it('applies intelligence overrides only once confirmed (spec 3.1 / 4.3)', () => {
      const baseData = {
        SPATIAL: 25,
        BODILY_KINESTHETIC: 60,
        LOGICAL_MATHEMATICAL: 65,
        LINGUISTIC: 80,
        MUSICAL: 88,
        INTERPERSONAL: 70,
        INTRAPERSONAL: 55,
        NATURALISTIC: 45,
      };

      // Unconfirmed / pending / CONFIRM_NEEDED overrides are ignored
      const withUnconfirmed = resolveIntelligenceProfile(baseData, {
        SPATIAL: { override: { value: 90, status: 'CONFIRM_NEEDED', confirmed: false } },
        BODILY_KINESTHETIC: { override: { value: 90, status: 'PENDING' } },
      });
      expect(withUnconfirmed.spa).toBe(25);
      expect(withUnconfirmed.kin).toBe(60);

      // Confirmed / APPLIED overrides take effect
      const withConfirmed = resolveIntelligenceProfile(baseData, {
        SPATIAL: { override: { value: 70, status: 'APPLIED', confirmed: true } },
        BODILY_KINESTHETIC: { override: { value: 85, forTalentBridge: true } },
      });
      expect(withConfirmed.spa).toBe(70);
      expect(withConfirmed.kin).toBe(85);
    });

    it('deduplicates supports and rejects NaN/Infinity or unknown support IDs', () => {
      const p02 = studentsByCode['P-02'];
      const r01 = rolesById['R01'];

      const once = rehearseIntelligence(p02.profile, r01, ['tactile'], supportsById);
      const twice = rehearseIntelligence(p02.profile, r01, ['tactile', 'tactile'], supportsById);
      expect(twice.match).toBe(once.match);

      expect(() => rehearseIntelligence(p02.profile, r01, ['nonexistent'], supportsById)).toThrow(
        /Unknown support ID/i,
      );

      expect(() =>
        rehearseIntelligence({ ...p02.profile, spa: Number.NaN }, r01, [], supportsById),
      ).toThrow(/finite number/i);

      expect(() =>
        evaluatePhysicalCheck(
          { vision: Number.POSITIVE_INFINITY },
          { vision: 60 },
          [],
          supportsById,
        ),
      ).toThrow(/finite number/i);
    });
  });
});
