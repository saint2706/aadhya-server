/*
 * TwinWorks: reference implementation for rehearsing a placement.
 * Plain JavaScript, no dependencies. Run:  node TwinWorks_Reference_Model.js
 *
 * This file is the reference for numbers. Your aadhya build must give the same
 * results as this script and as the TwinWorks page for the same inputs.
 * Role demands and support effects are URF's first draft; they live in the seed,
 * not in code, so they can be reviewed and changed without touching the rules.
 *
 * Sections 7 to 11 add what Program One Journey agreed: rehearsal results go back to
 * Trajectory as performance observations, in its format, by student ID only; roles come
 * from Talent Bridge with their status, codes and legal conditions, including the
 * Instrument roles XI to XIV; legal conditions are rehearsed as workplace actions, never
 * as exclusions; and nothing involving a real student runs without the right consent.
 * Fixtures T1 to T9 are unchanged.
 */
const fs = require("fs");
const path = require("path");
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "TwinWorks_Seed.json"), "utf8"));
const MIK = ["spa", "kin", "log", "lin", "mus", "inter", "intra", "nat"];
const SET = SEED.settings;

// ---------- 1. Rehearse one student in one role ----------
// gap = max(0, demand - student); a support closes up to its points on the intelligences it helps,
// but only where this student has a gap. Gaps are weighted by demand / 100.
// match = 100 x (1 - weighted gap left / weighted demand)
function rehearse(profile, role, supportIds) {
  const rows = []; let wLeft = 0, wGap = 0, wDem = 0;
  for (const k of MIK) {
    const d = role.demand[k], s = profile[k], w = d / 100, gap = Math.max(0, d - s);
    let can = 0; const by = [];
    for (const id of supportIds) { const h = SEED.supports[id].helps[k] || 0; if (h) { can += h; by.push(id); } }
    const closed = Math.min(gap, can), left = gap - closed;
    rows.push({ k, demand: d, student: s, gap, closed, left, closedBy: closed ? by : [] });
    wLeft += w * left; wGap += w * gap; wDem += w * d;
  }
  return { rows, match: Math.round(100 * (1 - wLeft / wDem)), matchWithoutChanges: Math.round(100 * (1 - wGap / wDem)) };
}

// ---------- 2. Likely range ----------
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function likelyRange(profile, role, supportIds, seed = SET.rangeSeed, runs = SET.rangeRuns, spread = SET.rangeSpread) {
  const R = rng(seed), v = [];
  for (let i = 0; i < runs; i++) {
    const p = {}; for (const k of MIK) p[k] = Math.max(0, Math.min(100, profile[k] + Math.round((R() * 2 - 1) * spread)));
    v.push(rehearse(p, role, supportIds).match);
  }
  v.sort((a, b) => a - b);
  return { p10: v[Math.floor(.1 * runs)], median: v[Math.floor(.5 * runs)], p90: v[Math.floor(.9 * runs)] };
}

// ---------- 3. Readings ----------
const reading = m => SET.matchBands.find(b => m >= b.min).label;
const travelNote = t => SET.travelBands.find(b => t <= b.max).note;
function stillToAddress(result, supportIds) {
  return result.rows.filter(r => r.left >= SET.suggestIfGapAtLeast && r.demand >= SET.suggestIfDemandAtLeast).map(r => ({
    k: r.k, left: r.left,
    couldAlsoTry: Object.entries(SEED.supports).filter(([id, s]) => !supportIds.includes(id) && s.helps[r.k]).map(([id]) => id),
  }));
}

// ---------- 4. Compare roles for one student ----------
function compareRoles(profile, supportIds, stream = "Livelihood Jobs") {
  const all = Object.keys(SEED.supports);
  return rolesOf(stream).map(r => ({ role: r.id, name: r.name,
    noChanges: rehearse(profile, r, []).match, chosen: rehearse(profile, r, supportIds).match, allChanges: rehearse(profile, r, all).match }))
    .sort((a, b) => b.chosen - a.chosen || b.allChanges - a.allChanges);
}

// ---------- 5. Evidence from trials ----------
// outcome: 1 completed independently, 0.5 with active support, 0 did not complete
function evidence(trials) {
  const m = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 100) / 100 : null;
  return Object.keys(SEED.supports).map(id => {
    const w = trials.filter(t => t.supports.includes(id)).map(t => t.outcome), o = trials.filter(t => !t.supports.includes(id)).map(t => t.outcome);
    return { support: id, trialsWith: w.length, avgWith: m(w), trialsWithout: o.length, avgWithout: m(o), readable: w.length >= 3 && o.length >= 3 };
  });
}

// ---------- 6. Student picture from Trajectory ----------
// Reads Trajectory's student picture (its section 8.3). For each intelligence TwinWorks uses the value,
// or an override only once the School Administrator has confirmed it (the value Talent Bridge would read),
// and keeps whether it is confirmed or Under Research, so a rehearsal never presents an unconfirmed value as fact.
function checkDigit(body) {
  const digits = body.replace(/[^0-9A-Z]/gi, "").toUpperCase().split("").map(c => parseInt(c, 36).toString()).join("");
  let t = 0; digits.split("").reverse().forEach((ch, i) => { let n = +ch; if (i % 2 === 0) { n *= 2; if (n > 9) n -= 9; } t += n; });
  return String((10 - t % 10) % 10);
}
const idIsValid = id => { const i = id.lastIndexOf("-"); return /^[A-Z]{2}-\d{2}-[A-Z]{3}-\d{5}-\d$/.test(id) && id.slice(i + 1) === checkDigit(id.slice(0, i)); };
function fromStudentPicture(pic, travelMinutes) {
  const I = pic.intelligences || {};
  if (!pic.studentId || !idIsValid(pic.studentId) || MIK.some(k => !I[k] || typeof I[k].value !== "number" || I[k].value < 0 || I[k].value > 100))
    throw new Error("Student picture needs a valid studentId and eight intelligences, each with a value 0-100");
  const profile = {}, evidence = {};
  for (const k of MIK) {
    const ov = I[k].override && I[k].override.forTalentBridge ? I[k].override : null;
    profile[k] = Math.round(ov ? ov.value : I[k].value);
    evidence[k] = { confirmed: !!I[k].confirmed, reason: I[k].reason, override: !!ov };
  }
  return { studentId: pic.studentId, profile, evidence, travelMinutes };
}

// ---------- 7. Roles from Talent Bridge ----------
// Each role carries stream (Livelihood Jobs or Livelihood Projects), source, tagging (baseline until HR confirms),
// NCO 2015 and NSQF codes where assigned, and legal conditions. TwinWorks reads them; Talent Bridge maintains them.
const rolesOf = stream => SEED.roles.filter(r => !stream || r.stream === stream);

// ---------- 8. Legal conditions as workplace actions ----------
// A legal condition never removes a role. It adds actions the workplace must take before placement.
function workplaceActions(role) {
  return (role.legalConditions || []).map(id => ({ condition: id, law: SEED.legalConditions[id].law, actions: SEED.legalConditions[id].workplaceActions }));
}

// ---------- 9. Consent ----------
// Sample students: always allowed. A real student: a software rehearsal needs consent scope MATCHING;
// a trial at a workplace needs SHOWING_TO_EMPLOYERS. Consent is held in Project O's record. No consent, no output.
function consentAllows(student, kind) {
  if (student.consent && student.consent.sample) return { allowed: true, reason: "sample student" };
  const need = SET.consentScopes[kind], scopes = (student.consent && !student.consent.withdrawn && student.consent.scopes) || [];
  return scopes.includes(need) ? { allowed: true, reason: "consent " + need } : { allowed: false, reason: "no consent with scope " + need };
}

// ---------- 10. Trial to Trajectory: a performance observation ----------
// In Trajectory's observation format, by student ID only. A trial completed independently scores 3, with active
// support 2, on each intelligence the role asks performanceDemandMin or more of. A trial not completed is evidence
// about the workplace changes and is not sent: the workplace is on trial, not the student.
function toPerformanceObservation(trial, student, role) {
  const score = SET.outcomeToScore[String(trial.outcome)];
  if (score == null) return null;
  const scores = {}; for (const k of MIK) if (role.demand[k] >= SET.performanceDemandMin) scores[k] = score;
  return { studentId: student.studentId, date: trial.date, source: "rehearsal", observerRole: "TWINWORKS_REHEARSAL",
    observer: trial.observer, profileHidden: true, task: `${role.name} (${role.id}) with: ${trial.supports.join(", ") || "no changes"}`,
    rehearsalRef: trial.ref, scores };
}

// ---------- 11. Rehearse with what still applies ----------
// The full picture of one rehearsal: match, range, reading, what is still to address, legal-condition actions,
// and which of the intelligences the role relies on are still Under Research in Trajectory.
function rehearsalSheet(student, role, supportIds) {
  const res = rehearse(student.profile, role, supportIds);
  const relied = MIK.filter(k => role.demand[k] >= SET.performanceDemandMin);
  return { studentId: student.studentId, role: role.id + " " + role.name, stream: role.stream, tagging: role.tagging,
    match: res.match, matchWithoutChanges: res.matchWithoutChanges, range: likelyRange(student.profile, role, supportIds), reading: reading(res.match),
    stillToAddress: stillToAddress(res, supportIds), workplaceActions: workplaceActions(role),
    underResearch: student.evidence ? relied.filter(k => !student.evidence[k].confirmed).map(k => ({ k, reason: student.evidence[k].reason })) : [] };
}

module.exports = { MIK, rehearse, likelyRange, reading, travelNote, stillToAddress, compareRoles, evidence, fromStudentPicture, rng,
  checkDigit, idIsValid, rolesOf, workplaceActions, consentAllows, toPerformanceObservation, rehearsalSheet };

// ---------- Fixtures ----------
