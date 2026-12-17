// Trajectory Stage 1 · profile and session evidence functions.
// Pure functions taking a TwinContext; no file, DB, or screen access.

import {
  MIK,
  LENS_CODE_MAP,
  type Intelligence,
  type Profile,
  type Demand,
  type Scores,
  type Observation,
  type LensResult,
  type LensCode,
  type TwinContext,
  type FitResult,
  type Verdict,
  type Flag,
  type Celebration,
} from './types';

export type { FitResult, Verdict, Flag, Celebration };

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

/** Read every Lens result against its own max (r.max), never a fixed 40. */
export function seedFromLensResult(ctx: TwinContext, r: LensResult): Profile {
  const out = {} as Profile;
  for (const c of Object.keys(LENS_CODE_MAP) as LensCode[])
    out[LENS_CODE_MAP[c]] = lensToPct(ctx, r.scores[c], r.max);
  return out;
}

// ---------- 2. Fit and expected engagement ----------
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
