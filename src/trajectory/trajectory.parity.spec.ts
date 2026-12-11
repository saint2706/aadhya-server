// Parity test: the TypeScript engine must give exactly URF's reference fixtures F1 to F9
// (Trajectory_Reference_Model.js, 30 Nov 2026 Build Pack, kept read-only in test/fixtures/trajectory).
import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { join } from 'path';
import * as T from './engine/trajectory';
import { contextFromSeed } from './engine/context';
import type { Observation, PlanStep, Profile } from './engine/types';

const refDir = join(__dirname, '..', '..', 'test', 'fixtures', 'trajectory');
const refModel = join(refDir, 'Trajectory_Reference_Model.js');
const SEED = JSON.parse(readFileSync(join(refDir, 'Trajectory_Seed.json'), 'utf8'));
const REF = JSON.parse(execFileSync(process.execPath, [refModel], { encoding: 'utf8' }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PARAMS } = require(refModel);
const ctx = contextFromSeed(SEED);

const S = SEED.sessions;
const st = (c: string) => SEED.students.find((s: any) => s.code === c);
const P07 = st('P-07');
const obs07: Observation[] = SEED.observations.filter((o: any) => o.code === 'P-07');
const plan: PlanStep[] = [
  { session: 'S1', role: 'Waterer & checker' },
  { session: 'S3', role: 'Spotter' },
  { session: 'S4', role: 'Tank carer' },
  { session: 'S1', role: 'Sower' },
];

describe('Trajectory Stage 1 engine: parity with URF reference F1 to F9', () => {
  it('model settings equal the reference PARAMS block (no drift)', () => {
    expect(T.REFERENCE_SETTINGS).toEqual(PARAMS);
  });

  it('F1 lensToPct', () => {
    expect({ in: 34, out: T.lensToPct(ctx, 34) }).toEqual(REF.F1_lensToPct);
  });

  it('F2 fit and expected engagement', () => {
    const f = T.fit(P07.base, S.S1.roles['Waterer & checker']);
    expect({
      student: 'P-07',
      role: 'S1 Waterer & checker',
      score: Math.round(f.score * 10) / 10,
      expected: T.expected(f.score),
      because: f.because,
    }).toEqual(REF.F2_fit);
  });

  it('F3 observed engagement and verdict', () => {
    const o = T.observedForRole(S.S1.roles['Waterer & checker'], obs07[0].scores)!;
    expect({
      scores: obs07[0].scores,
      observed: o,
      verdict: T.verdict(ctx, REF.F2_fit.expected, o),
    }).toEqual(REF.F3_observed);
  });

  it('F4 profile update (rise)', () => {
    const now = T.emerging(ctx, P07.base, obs07);
    expect({
      student: 'P-07',
      intra_base: P07.base.intra,
      intra_now: now.intra,
      flags: T.flags(ctx, P07.base, now),
    }).toEqual(REF.F4_update);
  });

  it('F5 profile update (fall)', () => {
    const P08 = st('P-08');
    const now = T.emerging(
      ctx,
      P08.base,
      SEED.observations.filter((o: any) => o.code === 'P-08'),
    );
    expect({
      student: 'P-08',
      lin_base: P08.base.lin,
      lin_now: now.lin,
      flags: T.flags(ctx, P08.base, now),
    }).toEqual(REF.F5_update_down);
  });

  it('F6 projection without noise', () => {
    expect({
      student: 'P-07',
      plan,
      profile: T.simulateOnce(ctx, P07.base, obs07, plan, T.rng(1), null),
    }).toEqual(REF.F6_projection_no_noise);
  });

  it('F7 projection, seed 42, 200 runs', () => {
    const pr = T.project(ctx, P07.base, obs07, plan, 42);
    expect({
      student: 'P-07',
      plan,
      nat: pr.profile.nat,
      intra: pr.profile.intra,
      lin: pr.profile.lin,
      meanExpectedEngagement: pr.meanExpectedEngagement,
    }).toEqual(REF.F7_projection_seed42);
  });

  it('F8 calibration', () => {
    const newLens: Profile = {
      spa: 68,
      kin: 80,
      log: 48,
      lin: 28,
      mus: 18,
      inter: 58,
      intra: 78,
      nat: 88,
    };
    const c = T.calibrate(ctx, P07.base, obs07, newLens);
    expect({ student: 'P-07', twinNow: c.twinNow, gaps: c.gaps, meanAbsGap: c.meanAbsGap }).toEqual(
      REF.F8_calibration,
    );
  });

  it('F9 autoAssign S3 (same keys in the same order)', () => {
    const byCode: Record<string, Observation[]> = {};
    for (const o of SEED.observations) (byCode[o.code] = byCode[o.code] || []).push(o);
    const got = T.autoAssign(ctx, SEED.students, 'S3', byCode);
    expect(got).toEqual(REF.F9_autoAssign_S3);
    expect(Object.keys(got)).toEqual(Object.keys(REF.F9_autoAssign_S3));
  });

  it('Section 9: all 12 DEM student IDs pass the Luhn check', () => {
    for (const s of SEED.students)
      expect([s.studentId, T.idIsValid(s.studentId)]).toEqual([s.studentId, true]);
    expect(T.idIsValid('GA-05-DEM-00101-5')).toBe(false);
  });

  it('Section 10: Lens result read against its own max (matches F13 values)', () => {
    const r04 = SEED.lensResults.find((r: any) => r.code === 'P-04');
    expect(T.seedFromLensResult(ctx, r04).nat).toBe(REF.F13_lens_max_and_stage.nat);
    expect(T.checklistFor(ctx, 'Preparatory').map((i) => i.id)).toEqual(
      REF.F13_lens_max_and_stage.checklistPreparatory,
    );
    expect(T.checklistFor(ctx, 'Secondary').map((i) => i.id)).toEqual(
      REF.F13_lens_max_and_stage.checklistSecondary,
    );
  });

  it('Hook 5: no fixed 40 in the engine; lensDefaultMax comes from the parameter table', () => {
    const alt = { ...ctx, params: { ...ctx.params, lensDefaultMax: 50 } };
    expect(T.lensToPct(alt, 34)).toBe(68);
  });
});
