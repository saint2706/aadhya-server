/*
 * Trajectory: reference implementation of URF's Learning Simulation Model.
 * Plain JavaScript, no dependencies. Run:  node Trajectory_Reference_Model.js
 *
 * This file is the reference for numbers. Your aadhya build must give the same
 * results for the same inputs (see the fixtures printed at the end).
 * The rules for fit, expectation, observation and update match the Student Twin page.
 * The projection and calibration rules are URF's first draft: their parameters are
 * listed in PARAMS and are meant to be tuned, never hidden.
 *
 * Sections 9 to 15 add the evidence rules agreed across Program One Journey:
 * a strength counts only when two different observers agree or a task performance
 * backs it; a teacher's override sits beside the model's value, never in its place;
 * Lens results are read against their own maximum; C's rehearsals arrive as
 * performance observations; and Trajectory publishes a student picture that
 * Talent Bridge reads. Their settings live in the seed's parameter table
 * (SEED.parameters), never in code. Fixtures F1 to F9 are unchanged.
 */
const fs = require("fs");
const path = require("path");
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "Trajectory_Seed.json"), "utf8"));

const MIK = ["spa", "kin", "log", "lin", "mus", "inter", "intra", "nat"];
const PARAMS = {
  baseWeight: 2,        // the first profile counts as this many observations
  flagPoints: 8,        // a change of this many points or more is flagged
  heldBand: 0.4,        // |observed - expected| below this counts as "held"
  lift: 0.5,            // projection: how much a well-fitted role lifts the expected score (0-3 scale)
  noise: [[-1, 0.2], [0, 0.6], [1, 0.2]], // projection: spread of simulated scores around the centre
  runs: 200,            // projection: number of simulated runs
};

const PT = SEED.parameters; // the parameter table: named, dated, changed only by a reviewed decision

// ---------- 1. Lens to twin ----------
// A Lens score is read against the maximum its own instrument version gives (40 for the current
// 64-statement Lens). The twin works in percent. Never assume 40.
const lensToPct = (s, max = PT.lensDefaultMax) => Math.round(s / max * 100);
function seedFromLens(lensScores) { // lensScores uses Lens codes
  const map = { S: "spa", BK: "kin", LM: "log", L: "lin", M: "mus", IP: "inter", IA: "intra", N: "nat" };
  const out = {}; for (const c in map) out[map[c]] = lensToPct(lensScores[c]); return out;
}

// ---------- 2. Fit and expected engagement ----------
function fit(profile, demand) {
  let num = 0, den = 0; const parts = [];
  for (const k in demand) { num += demand[k] * profile[k]; den += demand[k]; parts.push([k, demand[k] * profile[k]]); }
  parts.sort((a, b) => b[1] - a[1]);
  return { score: num / den, because: parts.slice(0, 2).map(p => p[0]) };
}
const expected = score => Math.round(score / 100 * 3 * 10) / 10; // 0-3, one decimal

// ---------- 3. Observed engagement for a role ----------
function observedForRole(demand, scores) {
  let num = 0, den = 0;
  for (const k in demand) if (scores[k] != null) { num += demand[k] * scores[k]; den += demand[k]; }
  return den ? Math.round(num / den * 10) / 10 : null;
}
function verdict(exp, obs) {
  const d = obs - exp;
  return Math.abs(d) < PARAMS.heldBand ? "held" : d > 0 ? "above" : "below";
}

// ---------- 4. Profile update ----------
// Each observed score 0-3 counts as 0/33/67/100 percent. The base counts as baseWeight observations.
function emerging(base, observations) {
  const out = {};
  for (const k of MIK) {
    const vals = observations.filter(o => o.scores[k] != null).map(o => o.scores[k] * 100 / 3);
    out[k] = vals.length ? Math.round((base[k] * PARAMS.baseWeight + vals.reduce((a, b) => a + b, 0)) / (PARAMS.baseWeight + vals.length)) : base[k];
  }
  return out;
}
const flags = (base, now) => MIK.filter(k => Math.abs(now[k] - base[k]) >= PARAMS.flagPoints).map(k => ({ k, change: now[k] - base[k] }));
const top3 = p => MIK.slice().sort((a, b) => p[b] - p[a] || MIK.indexOf(a) - MIK.indexOf(b)).slice(0, 3);

// ---------- 5. Celebrations ----------
// A moment worth celebrating: an observation of 3 (absorbed or leading) in a role, or a rise of flagPoints or more.
function celebrations(base, observations) {
  const out = [];
  for (const o of observations) for (const k in o.scores) if (o.scores[k] === 3) out.push({ date: o.date, what: `Absorbed or leading in ${k} as ${o.role}` });
  const now = emerging(base, observations);
  for (const f of flags(base, now)) if (f.change > 0) out.push({ what: `${f.k} rose ${f.change} points` });
  return out;
}

// ---------- 6. Projection (first draft) ----------
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function drawNoise(r, noise) { let x = r(), acc = 0; for (const [v, p] of noise) { acc += p; if (x < acc) return v; } return noise[noise.length - 1][0]; }
// plan = [{session, role}, ...] in order. Returns the profile after the plan.
function simulateOnce(base, history, plan, r, noise) {
  const obs = history.slice();
  for (const step of plan) {
    const demand = SEED.sessions[step.session].roles[step.role];
    const prof = emerging(base, obs);
    const E = fit(prof, demand).score / 100 * 3;
    const scores = {};
    for (const k in demand) {
      const centre = prof[k] / 100 * 3 + PARAMS.lift * demand[k] * (E / 3);
      scores[k] = Math.max(0, Math.min(3, Math.round(centre + (noise ? drawNoise(r, noise) : 0))));
    }
    obs.push({ scores, role: step.role, session: step.session, simulated: true });
  }
  return emerging(base, obs);
}
function project(base, history, plan, seed, runs = PARAMS.runs) {
  const r = rng(seed); const all = [];
  for (let i = 0; i < runs; i++) all.push(simulateOnce(base, history, plan, r, PARAMS.noise));
  const q = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const out = {};
  for (const k of MIK) { const v = all.map(a => a[k]); out[k] = { p10: q(v, .1), median: q(v, .5), p90: q(v, .9) }; }
  const meanExpect = Math.round(plan.reduce((a, s) => a + expected(fit(emerging(base, history), SEED.sessions[s.session].roles[s.role]).score), 0) / plan.length * 10) / 10;
  return { seed, runs, profile: out, meanExpectedEngagement: meanExpect };
}

// ---------- 7. Calibration on a new Lens assessment ----------
// Compare what the twin expected with what Lens found, then re-base the twin on Lens.
function calibrate(base, observations, newLensPct) {
  const twinNow = emerging(base, observations);
  const gaps = {}; let sum = 0;
  for (const k of MIK) { gaps[k] = newLensPct[k] - twinNow[k]; sum += Math.abs(gaps[k]); }
  return { twinNow, gaps, meanAbsGap: Math.round(sum / MIK.length * 10) / 10, newBase: { ...newLensPct } };
}

// ---------- 8. Plan for a group ----------
function autoAssign(students, sessionId, obsByCode) {
  const roles = Object.keys(SEED.sessions[sessionId].roles);
  const cap = Math.ceil(students.length / roles.length); const count = Object.fromEntries(roles.map(r => [r, 0]));
  const ranked = students.map(st => {
    const prof = emerging(st.base, obsByCode[st.code] || []);
    const sug = roles.map(r => ({ role: r, ...fit(prof, SEED.sessions[sessionId].roles[r]) })).sort((a, b) => b.score - a.score);
    return { st, sug, margin: sug[0].score - (sug[1] ? sug[1].score : 0) };
  }).sort((a, b) => b.margin - a.margin);
  const out = {};
  for (const x of ranked) { const pick = x.sug.find(s => count[s.role] < cap) || x.sug[0]; count[pick.role]++; out[x.st.code] = pick.role; }
  return out;
}

// ---------- 9. Student IDs (issued by Project O) ----------
// STATE-RTO-SCHOOL-SERIAL-CHECK. The check is a Luhn digit over the ID body, letters read in base 36.
function checkDigit(body) {
  const digits = body.replace(/[^0-9A-Z]/gi, "").toUpperCase().split("").map(c => parseInt(c, 36).toString()).join("");
  let total = 0;
  digits.split("").reverse().forEach((ch, i) => { let n = +ch; if (i % 2 === 0) { n *= 2; if (n > 9) n -= 9; } total += n; });
  return String((10 - total % 10) % 10);
}
const idIsValid = id => { const i = id.lastIndexOf("-"); return id.slice(i + 1) === checkDigit(id.slice(0, i)); };
const YEAR = 2026;
const nepStage = by => { const a = YEAR - by; return a < 8 ? "Foundational" : a < 11 ? "Preparatory" : a < 14 ? "Middle" : a < 18 ? "Secondary" : "Post-Secondary"; };

// ---------- 10. Lens results and the observation checklist ----------
// Every Lens result carries instrumentVersion, nepStage, format, respondent and max.
function seedFromLensResult(r) { const out = seedFromLens(Object.fromEntries(Object.entries(r.scores))); for (const k in out) out[k] = null;
  const map = { S: "spa", BK: "kin", LM: "log", L: "lin", M: "mus", IP: "inter", IA: "intra", N: "nat" };
  for (const c in map) out[map[c]] = lensToPct(r.scores[c], r.max); return out; }
// Observers work from A's statements, filtered to the student's NEP stage. Nobody rates an intelligence directly.
const checklistFor = stage => SEED.checklist.items.filter(i => i.stages.includes(stage));

// ---------- 11. Evidence rule ----------
// For one student and one intelligence: confirmed when a task performance (a rehearsal from C) scores it,
// or when at least minObservers different observers, with the profile hidden, agree within agreeWithin points (0-3).
// Each observer's latest score made with the profile hidden counts. Scores made after seeing the profile update it but never confirm it.
const band = v => v >= PT.strongMinPct ? "strong" : v >= PT.developingMinPct ? "developing" : "not yet a strength";
function evidence(observations, k) {
  const perf = observations.filter(o => o.source === "rehearsal" && o.scores[k] != null);
  const latest = {};
  for (const o of observations.filter(o => o.source !== "rehearsal" && o.profileHidden && o.scores[k] != null).sort((a, b) => a.date.localeCompare(b.date))) latest[o.observer] = o.scores[k];
  const vals = Object.values(latest), profileSeen = observations.filter(o => o.source !== "rehearsal" && !o.profileHidden && o.scores[k] != null).length;
  const spread = vals.length ? Math.max(...vals) - Math.min(...vals) : null;
  let confirmed = false, reason;
  if (perf.length) { confirmed = true; reason = "backed by a task performance"; }
  else if (vals.length >= PT.minObservers && spread <= PT.agreeWithin) { confirmed = true; reason = `${vals.length} observers agree`; }
  else if (vals.length >= PT.minObservers) reason = "observers disagree";
  else if (vals.length === 1) reason = "single observer";
  else reason = "not yet observed";
  return { observers: vals.length, performances: perf.length, profileSeen, spread, confirmed, reason };
}

// ---------- 12. Teacher overrides ----------
// An override is recorded beside the model's value, with a reason. A raise applies to planning at once;
// a lowering applies to planning only once a second, different person confirms it. Talent Bridge sees an
// override only once the overrideConfirmer role (School Administrator) confirms it. An override expires
// at the next Lens result for that student.
function overrideState(ov, lensDates = []) {
  const expired = lensDates.some(d => d > ov.date);
  const secondPerson = !!ov.confirmedBy && ov.confirmedBy !== ov.by;
  const raise = ov.value > ov.modelValue;
  return { id: ov.id, expired, raise, secondPerson,
    forPlanning: !expired && (raise || secondPerson),
    forTalentBridge: !expired && secondPerson && ov.confirmedRole === PT.overrideConfirmer };
}
function planningValue(modelValue, ovs, lensDates) { const live = ovs.filter(o => overrideState(o, lensDates).forPlanning); return live.length ? live[live.length - 1].value : modelValue; }

// ---------- 13. Skills from EBA roles ----------
// Each role carries skill codes from E's vocabulary. A skill is confirmed when the student's observed engagement
// in a role that uses it is 2 or more from minObservers different observers (profile hidden) agreeing, or from a rehearsal.
// A skill is predicted when the role's fit is at least strongMinPct and it is not yet confirmed. Predicted skills
// are always listed separately.
function skills(st, observations) {
  const prof = emerging(st.base, observations), confirmed = new Set(), predicted = new Set();
  for (const sid in SEED.sessions) for (const role in SEED.sessions[sid].roles) {
    const sk = SEED.roleSkills.bySession[sid][role], d = SEED.sessions[sid].roles[role];
    const latest = {};
    for (const o of observations.filter(o => o.session === sid && o.role === role && o.profileHidden && o.source === "session")) latest[o.observer] = observedForRole(d, o.scores);
    const v = Object.values(latest);
    if (v.length >= PT.minObservers && Math.max(...v) - Math.min(...v) <= PT.agreeWithin && Math.min(...v) >= 2) sk.forEach(s => confirmed.add(s));
    else if (fit(prof, d).score >= PT.strongMinPct) sk.forEach(s => predicted.add(s));
  }
  for (const s of confirmed) predicted.delete(s);
  return { confirmed: [...confirmed].sort(), predicted: [...predicted].sort() };
}

// ---------- 14. Observer drift check ----------
// For each observer, the average of (observed - expected) on the 0-3 scale, by Shade and by gender.
// Gender is O's ISO/IEC 5218 code: 0 not known, 1 male, 2 female, 9 not applicable.
// Groups with fewer than smallGroupMin students are merged and never shown alone. A gap of driftFlag
// or more is a prompt for a calibration conversation, never a finding about a teacher or a student.
// If even the merged group is under smallGroupMin students, it is reported only as "too few to report".
function observerDrift(students, observations) {
  const byCode = Object.fromEntries(students.map(s => [s.code, s]));
  const out = {};
  for (const o of observations.filter(o => o.source === "session")) {
    const st = byCode[o.code], d = SEED.sessions[o.session].roles[o.role];
    const gap = observedForRole(d, o.scores) - expected(fit(st.base, d).score);
    const r = out[o.observer] = out[o.observer] || { shade: {}, gender: {} };
    for (const sh of st.shades.map(s => s.shade)) (r.shade[sh] = r.shade[sh] || { students: new Set(), gaps: [] }), r.shade[sh].students.add(o.code), r.shade[sh].gaps.push(gap);
    (r.gender[st.gender] = r.gender[st.gender] || { students: new Set(), gaps: [] }), r.gender[st.gender].students.add(o.code), r.gender[st.gender].gaps.push(gap);
  }
  const fold = groups => { const shown = {}, merged = { students: new Set(), gaps: [] };
    for (const g in groups) { const x = groups[g]; if (x.students.size >= PT.smallGroupMin) shown[g] = x; else { x.students.forEach(s => merged.students.add(s)); merged.gaps.push(...x.gaps); } }
    if (merged.gaps.length) shown[merged.students.size >= PT.smallGroupMin ? "merged (groups under " + PT.smallGroupMin + ")" : "too few to report"] = merged;
    const res = {}; for (const g in shown) { const m = Math.round(shown[g].gaps.reduce((a, b) => a + b, 0) / shown[g].gaps.length * 100) / 100;
      res[g] = g === "too few to report" ? { students: "under " + PT.smallGroupMin } : { students: shown[g].students.size, meanGap: m, flag: Math.abs(m) >= PT.driftFlag }; }
    return res; };
  const res = {}; for (const ob in out) res[ob] = { byShade: fold(out[ob].shade), byGender: fold(out[ob].gender) };
  return res;
}

// ---------- 15. The student picture Trajectory publishes ----------
// Talent Bridge reads this and nothing else from Trajectory. For every intelligence: the value, its band,
// the number of observers, whether it is confirmed and why, and any override with its status.
// Trajectory never decides fit; Talent Bridge does.
function studentPicture(st, observations, lensResults, overrides, asOf) {
  const lr = lensResults.filter(r => r.code === st.code && r.date <= asOf).sort((a, b) => a.date.localeCompare(b.date));
  const lensDates = lr.map(r => r.date);
  const last = lr[lr.length - 1];
  const base = last ? seedFromLensResult(last) : st.base;
  const obs = observations.filter(o => o.code === st.code && o.date <= asOf && (!last || o.date > last.date));
  const prof = emerging(base, obs);
  const intelligences = {};
  for (const k of MIK) {
    const ev = evidence(obs, k);
    const ovs = overrides.filter(o => o.code === st.code && o.k === k && o.date <= asOf);
    const e = { value: prof[k], band: band(prof[k]), observers: ev.observers, confirmed: ev.confirmed, reason: ev.reason };
    if (ovs.length) { const o = ovs[ovs.length - 1], s = overrideState(o, lensDates);
      e.override = { value: o.value, reason: o.reason, status: s.expired ? "expired at new Lens result" : s.forTalentBridge ? "confirmed by " + PT.overrideConfirmer : s.forPlanning ? (s.raise ? "raise: planning only, awaiting " + PT.overrideConfirmer : "lowering confirmed by a second person: planning only") : "lowering awaiting a second person", forTalentBridge: s.forTalentBridge }; }
    intelligences[k] = e;
  }
  return { studentId: st.studentId, idValid: idIsValid(st.studentId), asOf, nepStage: nepStage(st.birthYear),
    lens: last ? { date: last.date, instrumentVersion: last.instrumentVersion, nepStage: last.nepStage, format: last.format, respondent: last.respondent, max: last.max } : { note: "first profile (sample)" },
    intelligences, skills: skills({ ...st, base }, obs) };
}

module.exports = { PARAMS, PT, MIK, lensToPct, seedFromLens, fit, expected, observedForRole, verdict, emerging, flags, top3, celebrations, simulateOnce, project, calibrate, autoAssign, rng,
  checkDigit, idIsValid, nepStage, seedFromLensResult, checklistFor, band, evidence, overrideState, planningValue, skills, observerDrift, studentPicture };

// ---------- Fixtures ----------
if (require.main === module) {
  const S = SEED.sessions, st = c => SEED.students.find(s => s.code === c);
  const P07 = st("P-07");
  const obs07 = SEED.observations.filter(o => o.code === "P-07");
  const fx = {};
  fx.F1_lensToPct = { in: 34, out: lensToPct(34) };
  fx.F2_fit = { student: "P-07", role: "S1 Waterer & checker", score: Math.round(fit(P07.base, S.S1.roles["Waterer & checker"]).score * 10) / 10, expected: expected(fit(P07.base, S.S1.roles["Waterer & checker"]).score), because: fit(P07.base, S.S1.roles["Waterer & checker"]).because };
  fx.F3_observed = { scores: obs07[0].scores, observed: observedForRole(S.S1.roles["Waterer & checker"], obs07[0].scores), verdict: verdict(fx.F2_fit.expected, observedForRole(S.S1.roles["Waterer & checker"], obs07[0].scores)) };
  const now07 = emerging(P07.base, obs07);
  fx.F4_update = { student: "P-07", intra_base: P07.base.intra, intra_now: now07.intra, flags: flags(P07.base, now07) };
  const P08 = st("P-08"); const now08 = emerging(P08.base, SEED.observations.filter(o => o.code === "P-08"));
  fx.F5_update_down = { student: "P-08", lin_base: P08.base.lin, lin_now: now08.lin, flags: flags(P08.base, now08) };
  const plan = [{ session: "S1", role: "Waterer & checker" }, { session: "S3", role: "Spotter" }, { session: "S4", role: "Tank carer" }, { session: "S1", role: "Sower" }];
  fx.F6_projection_no_noise = { student: "P-07", plan, profile: simulateOnce(P07.base, obs07, plan, rng(1), null) };
  const pr = project(P07.base, obs07, plan, 42);
  fx.F7_projection_seed42 = { student: "P-07", plan, nat: pr.profile.nat, intra: pr.profile.intra, lin: pr.profile.lin, meanExpectedEngagement: pr.meanExpectedEngagement };
  const newLens = { spa: 68, kin: 80, log: 48, lin: 28, mus: 18, inter: 58, intra: 78, nat: 88 };
  const cal = calibrate(P07.base, obs07, newLens);
  fx.F8_calibration = { student: "P-07", twinNow: cal.twinNow, gaps: cal.gaps, meanAbsGap: cal.meanAbsGap };
  const obsByCode = {}; for (const o of SEED.observations) (obsByCode[o.code] = obsByCode[o.code] || []).push(o);
  fx.F9_autoAssign_S3 = autoAssign(SEED.students, "S3", obsByCode);

  // ----- F10 to F15: evidence rules (F1 to F9 above are unchanged) -----
  const ALL = SEED.observations.concat(SEED.laterObservations);
  const of = c => ALL.filter(o => o.code === c);
  fx.F10_evidence = {
    "P-07 nat": evidence(of("P-07"), "nat"), "P-07 spa": evidence(of("P-07"), "spa"),
    "P-07 kin": evidence(of("P-07"), "kin"), "P-08 lin": evidence(of("P-08"), "lin"), "P-07 mus": evidence(of("P-07"), "mus") };
  const ov = id => SEED.overrides.find(o => o.id === id);
  fx.F11_overrides = Object.fromEntries(["OV-1", "OV-2", "OV-4"].map(id => { const o = ov(id);
    return [id, { k: o.k, model: o.modelValue, override: o.value, ...overrideState(o), planningValue: planningValue(o.modelValue, [o], []) }]; }));
  const p02 = st("P-02");
  fx.F12_confirmed_then_expired = {
    beforeLens: studentPicture(p02, ALL, SEED.lensResults, SEED.overrides, "2027-01-31").intelligences.spa,
    afterLens: studentPicture(p02, ALL, SEED.lensResults, SEED.overrides, "2027-02-28").intelligences.spa };
  const r04 = SEED.lensResults.find(r => r.code === "P-04");
  fx.F13_lens_max_and_stage = { student: "P-04", instrument: r04.instrumentVersion, max: r04.max, N: r04.scores.N, nat: seedFromLensResult(r04).nat,
    F1_still: lensToPct(34), checklistPreparatory: checklistFor("Preparatory").map(i => i.id), checklistSecondary: checklistFor("Secondary").map(i => i.id) };
  fx.F14_rehearsal_and_drift = { "P-06 log": evidence(of("P-06"), "log"), "P-06 kin": evidence(of("P-06"), "kin"),
    drift: observerDrift(SEED.students, ALL) };
  fx.F15_student_picture = studentPicture(P07, ALL, SEED.lensResults, SEED.overrides, "2026-12-31");
  console.log(JSON.stringify(fx, null, 2));
}
