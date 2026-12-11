// Trajectory Stage 1 · core engine, sections 1 to 10 (Trajectory D2).
// A TypeScript port of URF's Trajectory_Reference_Model.js (30 Nov 2026 Build Pack).
// Rule: same inputs give the same numbers as the reference (fixtures F1 to F9).
// Hook 1: pure functions. Each function takes a TwinContext; nothing reads files or screens.

import {
  MIK,
  LENS_CODE_MAP,
  type Intelligence,
  type Profile,
  type Demand,
  type Scores,
  type Observation,
  type PlanStep,
  type Student,
  type LensResult,
  type LensCode,
  type TwinContext,
  type ModelSettings,
} from './types';

/** Reference PARAMS block. Kept as data so a reviewed URF decision can change it. */
export const REFERENCE_SETTINGS: ModelSettings = {
  baseWeight: 2,
  flagPoints: 8,
  heldBand: 0.4,
  lift: 0.5,
  noise: [
    [-1, 0.2],
    [0, 0.6],
    [1, 0.2],
  ],
  runs: 200,
};

const demandOf = (ctx: TwinContext, session: string, role: string): Demand => {
  const s = ctx.sessions[session];
  if (!s) throw new Error(`Unknown session ${session}`);
  const d = s.roles[role];
  if (!d) throw new Error(`Unknown role ${role} in session ${session}`);
  return d;
};
const keysOf = (d: Demand | Scores) => Object.keys(d) as Intelligence[];

// ---------- 1. Lens to twin ----------
/** Read a Lens score against its own maximum. Never assume 40. */
export const lensToPct = (
  ctx: TwinContext,
  s: number,
  max: number = ctx.params.lensDefaultMax,
): number => Math.round((s / max) * 100);

export function seedFromLens(ctx: TwinContext, lensScores: Record<LensCode, number>): Profile {
  const out = {} as Profile;
  for (const c of Object.keys(LENS_CODE_MAP) as LensCode[])
    out[LENS_CODE_MAP[c]] = lensToPct(ctx, lensScores[c]);
  return out;
}

// ---------- 2. Fit and expected engagement ----------
export interface FitResult {
  score: number;
  because: Intelligence[];
}
export function fit(profile: Profile, demand: Demand): FitResult {
  let num = 0,
    den = 0;
  const parts: [Intelligence, number][] = [];
  for (const k of keysOf(demand)) {
    const w = demand[k]!;
    num += w * profile[k];
    den += w;
    parts.push([k, w * profile[k]]);
  }
  parts.sort((a, b) => b[1] - a[1]);
  return { score: num / den, because: parts.slice(0, 2).map((p) => p[0]) };
}
/** Expected engagement on the 0 to 3 scale, one decimal. */
export const expected = (score: number): number => Math.round((score / 100) * 3 * 10) / 10;

// ---------- 3. Observed engagement for a role ----------
export function observedForRole(demand: Demand, scores: Scores): number | null {
  let num = 0,
    den = 0;
  for (const k of keysOf(demand)) {
    const v = scores[k];
    if (v != null) {
      num += demand[k]! * v;
      den += demand[k]!;
    }
  }
  return den ? Math.round((num / den) * 10) / 10 : null;
}
export type Verdict = 'held' | 'above' | 'below';
export function verdict(ctx: TwinContext, exp: number, obs: number): Verdict {
  const d = obs - exp;
  return Math.abs(d) < ctx.settings.heldBand ? 'held' : d > 0 ? 'above' : 'below';
}

// ---------- 4. Profile update ----------
/** Each observed 0 to 3 score counts as 0/33/67/100 %. The base counts as baseWeight observations. */
export function emerging(ctx: TwinContext, base: Profile, observations: Observation[]): Profile {
  const bw = ctx.settings.baseWeight;
  const out = {} as Profile;
  for (const k of MIK) {
    const vals = observations
      .filter((o) => o.scores[k] != null)
      .map((o) => (o.scores[k]! * 100) / 3);
    out[k] = vals.length
      ? Math.round((base[k] * bw + vals.reduce((a, b) => a + b, 0)) / (bw + vals.length))
      : base[k];
  }
  return out;
}
export interface Flag {
  k: Intelligence;
  change: number;
}
export const flags = (ctx: TwinContext, base: Profile, now: Profile): Flag[] =>
  MIK.filter((k) => Math.abs(now[k] - base[k]) >= ctx.settings.flagPoints).map((k) => ({
    k,
    change: now[k] - base[k],
  }));
export const top3 = (p: Profile): Intelligence[] =>
  MIK.slice()
    .sort((a, b) => p[b] - p[a] || MIK.indexOf(a) - MIK.indexOf(b))
    .slice(0, 3);

// ---------- 5. Celebrations ----------
export interface Celebration {
  date?: string;
  what: string;
}
export function celebrations(
  ctx: TwinContext,
  base: Profile,
  observations: Observation[],
): Celebration[] {
  const out: Celebration[] = [];
  for (const o of observations)
    for (const k of keysOf(o.scores))
      if (o.scores[k] === 3)
        out.push({ date: o.date, what: `Absorbed or leading in ${k} as ${o.role}` });
  const now = emerging(ctx, base, observations);
  for (const f of flags(ctx, base, now))
    if (f.change > 0) out.push({ what: `${f.k} rose ${f.change} points` });
  return out;
}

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
function drawNoise(r: () => number, noise: [number, number][]): number {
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
export interface Range {
  p10: number;
  median: number;
  p90: number;
}
export interface Projection {
  seed: number;
  runs: number;
  profile: Record<Intelligence, Range>;
  meanExpectedEngagement: number;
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
export interface Calibration {
  twinNow: Profile;
  gaps: Profile;
  meanAbsGap: number;
  newBase: Profile;
}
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

// ---------- 9. Student IDs (issued by Project O) ----------
/** STATE-RTO-SCHOOL-SERIAL-CHECK. Luhn digit over the ID body, letters read in base 36. */
export function checkDigit(body: string): string {
  const digits = body
    .replace(/[^0-9A-Z]/gi, '')
    .toUpperCase()
    .split('')
    .map((c) => parseInt(c, 36).toString())
    .join('');
  let total = 0;
  digits
    .split('')
    .reverse()
    .forEach((ch, i) => {
      let n = +ch;
      if (i % 2 === 0) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      total += n;
    });
  return String((10 - (total % 10)) % 10);
}
export const idIsValid = (id: string): boolean => {
  const i = id.lastIndexOf('-');
  return id.slice(i + 1) === checkDigit(id.slice(0, i));
};
export type NepStage = 'Foundational' | 'Preparatory' | 'Middle' | 'Secondary' | 'Post-Secondary';
export const nepStage = (ctx: TwinContext, birthYear: number): NepStage => {
  const a = ctx.year - birthYear;
  return a < 8
    ? 'Foundational'
    : a < 11
      ? 'Preparatory'
      : a < 14
        ? 'Middle'
        : a < 18
          ? 'Secondary'
          : 'Post-Secondary';
};

// ---------- 10. Lens results and the observation checklist ----------
/** Read every Lens result against its own max (r.max), never a fixed 40. */
export function seedFromLensResult(ctx: TwinContext, r: LensResult): Profile {
  const out = {} as Profile;
  for (const c of Object.keys(LENS_CODE_MAP) as LensCode[])
    out[LENS_CODE_MAP[c]] = lensToPct(ctx, r.scores[c], r.max);
  return out;
}
/** Observers work from Lens statements, filtered to the student's NEP stage. */
export const checklistFor = (ctx: TwinContext, stage: string) =>
  ctx.checklist.filter((i) => i.stages.includes(stage));
