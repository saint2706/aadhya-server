// Trajectory Stage 1 · simulation, projection, calibration, and group role assignment.
// Pure functions taking a TwinContext; no file, DB, or screen access.

import {
  MIK,
  type Intelligence,
  type Profile,
  type Demand,
  type Scores,
  type Observation,
  type PlanStep,
  type Student,
  type TwinContext,
  type Range,
  type Projection,
  type Calibration,
} from './types';
import { emerging, expected, fit } from './profile';

export type { Range, Projection, Calibration };

const demandOf = (ctx: TwinContext, session: string, role: string): Demand => {
  const s = ctx.sessions[session];
  if (!s) throw new Error(`Unknown session ${session}`);
  const d = s.roles[role];
  if (!d) throw new Error(`Unknown role ${role} in session ${session}`);
  return d;
};

const keysOf = (d: Demand | Scores) => Object.keys(d) as Intelligence[];

// ---------- 6. Projection (URF first draft) ----------
/** mulberry32, as in the reference. Same seed gives the same runs. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function drawNoise(r: () => number, noise: [number, number][]): number {
  const x = r();
  let acc = 0;
  for (const [v, p] of noise) {
    acc += p;
    if (x < acc) return v;
  }
  return noise[noise.length - 1][0];
}

export function simulateOnce(
  ctx: TwinContext,
  base: Profile,
  history: Observation[],
  plan: PlanStep[],
  r: () => number,
  noise: [number, number][] | null,
): Profile {
  const obs = history.slice();
  for (const step of plan) {
    const demand = demandOf(ctx, step.session, step.role);
    const prof = emerging(ctx, base, obs);
    const E = (fit(prof, demand).score / 100) * 3;
    const scores: Scores = {};
    for (const k of keysOf(demand)) {
      const centre = (prof[k] / 100) * 3 + ctx.settings.lift * demand[k]! * (E / 3);
      scores[k] = Math.max(0, Math.min(3, Math.round(centre + (noise ? drawNoise(r, noise) : 0))));
    }
    obs.push({ scores, role: step.role, session: step.session, simulated: true });
  }
  return emerging(ctx, base, obs);
}

export function project(
  ctx: TwinContext,
  base: Profile,
  history: Observation[],
  plan: PlanStep[],
  seed: number,
  runs: number = ctx.settings.runs,
): Projection {
  const r = rng(seed);
  const all: Profile[] = [];
  for (let i = 0; i < runs; i++)
    all.push(simulateOnce(ctx, base, history, plan, r, ctx.settings.noise));
  const q = (arr: number[], p: number) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  };
  const out = {} as Record<Intelligence, Range>;
  for (const k of MIK) {
    const v = all.map((a) => a[k]);
    out[k] = { p10: q(v, 0.1), median: q(v, 0.5), p90: q(v, 0.9) };
  }
  const now = emerging(ctx, base, history);
  const meanExpect =
    Math.round(
      (plan.reduce((a, s) => a + expected(fit(now, demandOf(ctx, s.session, s.role)).score), 0) /
        plan.length) *
        10,
    ) / 10;
  return { seed, runs, profile: out, meanExpectedEngagement: meanExpect };
}

// ---------- 7. Calibration on a new Lens assessment ----------
export function calibrate(
  ctx: TwinContext,
  base: Profile,
  observations: Observation[],
  newLensPct: Profile,
): Calibration {
  const twinNow = emerging(ctx, base, observations);
  const gaps = {} as Profile;
  let sum = 0;
  for (const k of MIK) {
    gaps[k] = newLensPct[k] - twinNow[k];
    sum += Math.abs(gaps[k]);
  }
  return {
    twinNow,
    gaps,
    meanAbsGap: Math.round((sum / MIK.length) * 10) / 10,
    newBase: { ...newLensPct },
  };
}

// ---------- 8. Plan for a group ----------
export function autoAssign(
  ctx: TwinContext,
  students: Pick<Student, 'code' | 'base'>[],
  sessionId: string,
  obsByCode: Record<string, Observation[]>,
): Record<string, string> {
  const roles = Object.keys(ctx.sessions[sessionId].roles);
  const cap = Math.ceil(students.length / roles.length);
  const count: Record<string, number> = Object.fromEntries(roles.map((r) => [r, 0]));
  const ranked = students
    .map((st) => {
      const prof = emerging(ctx, st.base, obsByCode[st.code] || []);
      const sug = roles
        .map((r) => ({ role: r, ...fit(prof, demandOf(ctx, sessionId, r)) }))
        .sort((a, b) => b.score - a.score);
      return { st, sug, margin: sug[0].score - (sug[1] ? sug[1].score : 0) };
    })
    .sort((a, b) => b.margin - a.margin);
  const out: Record<string, string> = {};
  for (const x of ranked) {
    const pick = x.sug.find((s) => count[s.role] < cap) || x.sug[0];
    count[pick.role]++;
    out[x.st.code] = pick.role;
  }
  return out;
}
