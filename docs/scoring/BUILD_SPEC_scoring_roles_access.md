# GiveGoa build spec: scoring, roles, physical minimums, access (draft 17 Dec 2026)

Source of truth for numbers: this file, plus `scoring-model/evidence_step_model.py` (reference maths) and `src/data/seed/physical_minimums_draft.json`.

Status: DRAFT. Not yet approved by Glenn. Physical minimums are team proposals (URF files have no physical data). Saint told Glenn he would design the access hierarchy, schemas and step-up auth himself: the column names in section 5 are proposals for him to accept or change.

Glenn's constraints from the 17 Dec call (do not break these):
- One codebase, one server (aadhya-server, NestJS 11 + TypeORM + Postgres). New modules OK, no microservices.
- Questions load from a JSON seed into EXISTING tables: assessments, activities (one question each, options + points as JSON), responses, intelligences (per-person score per intelligence). Add columns, no NoSQL.
- PRs target `develop`. Fork + PR (repo is public).
- aadhya seeds three assessments by default: vision, physical, intelligence. Same MCQ/activity structure.
- Only URF admins change scores. Parents/teachers read only for now. ID + consent = stubs returning success.
- Relationship table (many-to-many person links) drives permissions LATER (last priority).
- Every activity answered updates the score in the backend (future learning-system use).

## 1. Scoring model ("evidence step")

Intelligence keys (Trajectory/TwinWorks): spa, kin, log, lin, mus, inter, intra, nat.
Lens domain codes map: S->spa, BK->kin, LM->log, L->lin, M->mus, IP->inter, IA->intra, N->nat.

State per (personId, intelligence):
- `score` float, range [FLOOR, CAP] = [5, 95], new record starts at START = 50.
- derived: `clearCount12m` (count of events with strength > 0 in last 365 days), `lastEvidenceAt`.

Event = (target, strength). target in {0, 100}. strength in (0, 1]. "No change" events are STORED (for history) but have strength 0 and do not move the score.

### 1.1 Single step

    share = RATE * strength            # RATE = 0.10
    score = clamp(score + share * (target - score), FLOOR, CAP)

Check values (must pass as unit tests), one "Completely agree" (target 100, strength 1):
    50 -> +5.0, 60 -> +4.0, 70 -> +3.0, 75 -> +2.5, 80 -> +2.0, 90 -> +1.0, 94 -> +0.6
One "Completely disagree": 50 -> -5.0, 70 -> -7.0, 90 -> -9.0

### 1.2 Batch (one visit / one open sitting; may include several respondents' sheets from that visit)

    ev      = events with strength > 0
    if ev empty: no change
    keep    = PRODUCT over ev of (1 - RATE * strength_i)
    alpha   = 1 - keep
    target  = SUM(strength_i * target_i) / SUM(strength_i)
    score   = clamp(scoreAtVisitStart + alpha * (target - scoreAtVisitStart), FLOOR, CAP)

Order-independent inside a batch. Visits are applied in date order.

Partial answers: while a visit is open, recompute the batch from `scoreAtVisitStart` after EVERY answer and write the result to intelligences.score (live approximate score). When the visit closes, nothing extra happens (the last recompute is final). Store `scoreAtVisitStart` on the visit/attempt. A visit = one assessment attempt (Lens) or one session date (Trajectory). Suggested: close a Lens attempt when all statements are answered OR 24 h after the last answer. Answers that arrive after close open a NEW visit.

### 1.3 Mapping answers to events

Lens answer code (responseScale in Lens_Seed.json):

| code | label               | target | strength |
|------|---------------------|--------|----------|
| 1    | Completely agree    | 100    | 1.0 |
| 2    | Somewhat agree      | 100    | 0.5 |
| 3    | Unsure              | -      | 0 (stored, no change) |
| 4    | Somewhat disagree   | 0      | 0.5 |
| 5    | Completely disagree | 0      | 1.0 |
| null | not answered        | no event | |

Trajectory observer score (observationScale in Trajectory_Seed.json):

| score | meaning                       | target | strength |
|-------|-------------------------------|--------|----------|
| 3     | Absorbed or leading           | 100    | 1.0 |
| 2     | Engaged                       | 100    | 0.5 |
| 1     | A glimpse                     | -      | 0 (stored) |
| 0     | Not engaged in this way today | 0      | 0.5 * roleWeight[k] if the session role lists k, else 0 |
| blank | not seen                      | no event | |

Modifiers: `profileHidden === false` -> strength * 0.5 (and keep the flag).
TwinWorks rehearsal: outcome 1 -> score 3, 0.5 -> score 2, 0 -> nothing sent (unchanged from TwinWorks reference model). Rehearsal observations then map like observer scores (roleWeight = none, so a 0 never occurs).

All respondents (TEACHER, PARENT, FACILITATOR, student self-report) have equal strength in this draft. Optional future setting `respondentWeight[role]` multiplies strength (default 1).

### 1.4 Display rule

    if clearCount12m < 5           -> "UNDER_RESEARCH" (score visible to URF admins only)
    elif score >= 70               -> "GREEN"
    elif score >= 50               -> "YELLOW"
    elif score >= 30               -> "LIGHT_RED"
    else                           -> "RED"
    reCheckDue = (now - lastEvidenceAt) > 182 days

No time decay of the score itself. Keep band guidance text from Lens_Seed.json bands.

### 1.5 All-64 rule and 50 start
- Keep START = 50 (neutral midpoint; gives Glenn's 5/3/1 numbers exactly; matches aadhya scale). Never DISPLAY 50 as a result (UNDER_RESEARCH rule covers it).
- The old locked Lens report keeps the all-64 rule (HTTP 422) until the new model is switched on (Glenn: enforce for now). The new model does not require it; feature flag `scoring.model = "LEGACY_SUM" | "EVIDENCE_STEP"` in settings, default LEGACY_SUM until Glenn approves.

### 1.6 Overrides
Override sets `score` directly, writes an audit row (section 4.3), does not delete events. Later events move the score from the override value. Implementation: store override as a special event row (`kind = OVERRIDE`, `setValue`) in the event sequence, and on recompute reset score to setValue at that point.

### 1.7 Recompute
Score must be reproducible: recompute(personId, k) = fold over events ordered by (visitDate, visitId) with batch rule per visit and OVERRIDE rows as resets. Provide an admin endpoint to recompute one person or all (needed when settings change).

### 1.8 Legacy import (old Lens totals without item answers)
One batch event: target = round(100 * points / max), alpha = 1 - 0.9^n where n = items per domain in that instrument (8 for Lens, 4 for the pictorial max-20 form). Flag `imported = true`.

### 1.9 Golden test values (from evidence_step_model.py; must match to 0.1)
- 8 x Unsure from 50                          -> 50, clearCount 0, UNDER_RESEARCH
- 4 x code1 + 4 x code5                       -> 50.0, clearCount 8, YELLOW
- 4 x code1 + 4 x code3                       -> 67.2, clearCount 4, UNDER_RESEARCH
- teacher [1,1,1,1,1,1,2,2]                   -> 76.0
- same + parent 8 x code3 (same visit)        -> 76.0
- same + parent 8 x code4 (same visit)        -> 59.3
- three full sittings of 8 x code1            -> 78.5, 90.7, 95.0 (cap)
- P-09 Musical, made-up visits from 50: [1,1,2] -> 61.5 (live: 55.0, 59.5, 61.5); then [1,3,1,2,1] -> 73.4; parent [3,3,3,3,3,3,1,2] -> 77.2; [2,2,3,4,4,5,3,2] -> 66.8; [4,5,5,4,3,5,4,5] -> 37.6. The 8 teacher answers as one visit also give 73.4.
- Trajectory_Seed observations 1-21 starting from the seed `base` profiles, each observation its own visit: e.g. obs 1 P-07 nat 85.0->86.5, intra 70.0->73.0, kin 82.0->82.9; obs 13 P-08 lin 30.0->28.8 (role Namer lin 0.8 -> strength 0.4); obs 15 P-07 kin 82.9->83.8 (profile seen, half strength); obs 18 P-06 log 81.2->83.1, kin 30.0->33.5.

## 2. Settings keys (settings table; URF admin editable; recompute after change)

| key                           | default | range |
|-------------------------------|---------|-------|
| scoring.model                 | LEGACY_SUM | LEGACY_SUM, EVIDENCE_STEP |
| scoring.stepRate              | 0.10 | 0.01-0.5 |
| scoring.start                 | 50 | 0-100 |
| scoring.cap / scoring.floor   | 95 / 5 | |
| scoring.partialStrength       | 0.5 | |
| scoring.profileSeenMultiplier | 0.5 | |
| scoring.zeroScoreStrength     | 0.5 | (times role weight) |
| scoring.minClearForBand       | 5 | |
| scoring.clearWindowDays       | 365 | |
| scoring.recheckAfterDays      | 182 | |
| scoring.bands                 | GREEN>=70, YELLOW>=50, LIGHT_RED>=30, else RED | |
| scoring.respondentWeight      | {TEACHER:1, PARENT:1, FACILITATOR:1, STUDENT:1} | 0-1 |
| lens.requireAll64             | true (legacy only) | |

Keep existing Trajectory/TwinWorks settings unchanged (strongMinPct 70, developingMinPct 40, minObservers 2, agreeWithin 1, driftFlag 0.5, rangeSpread 10, rangeRuns 200, rangeSeed 7, matchBands 90/75, travelBands 45/75, suggestIfGapAtLeast 10, suggestIfDemandAtLeast 50, performanceDemandMin 50). Re-check heldWithin 0.4 and flag-at-8-points with simulated terms after EVIDENCE_STEP is on.

## 3. Roles, weights, supports, physical minimums

### 3.1 Match (unchanged URF formula, TwinWorks_Reference_Model.js section 1)

    for k: gap = max(0, demand[k] - student[k]); closed = min(gap, sum(helps[s][k] for chosen s)); left = gap - closed
    w = demand[k] / 100
    match = round(100 * (1 - sum(w*left) / sum(w*demand)))

Role weight = demand / 100. Demands: keep TwinWorks_Seed.json `roles[].demand` exactly (33 roles, R01-R25 Livelihood Jobs, I01-I08 Livelihood Projects). Glenn approves; no number change proposed. Student profile values read from the intelligences table (the shared EVIDENCE_STEP score once on); use override value only once confirmed (unchanged rule: TwinWorks section 6).

### 3.2 Physical attributes
Attributes: vision, mobility, hearing; 0-100; read from aadhya's default vision and physical assessments (CHECK the seed for exact attribute keys and scale; Glenn: vision under 30 = purpleVISION). Store per person like intelligences (same table with an `attributeType` column, or a sibling table; Saint's call).

### 3.3 Physical minimums (draft; full per-role list in `src/data/seed/physical_minimums_draft.json`)

| group            | roles              | vision | mobility | hearing |
|------------------|--------------------|--------|----------|---------|
| assembly         | R01-R08            | 60 | 50 | - |
| wiring           | R09                | 70 | 50 | - |
| production       | R10-R13            | 60 | 60 | - |
| testing          | R14-R19            | 70 | 30 | - |
| repair           | R20-R21            | 60 | 60 | - |
| apprentice       | R22-R24            | 60 | 50 | - |
| intern           | R25                | 50 | 30 | - |
| outdoor          | I01, I03, I05, I07 | 60 | 75 | - |  (Glenn's own example)
| grading          | I02, I06           | 60 | 30 | - |
| processing_blade | I04                | 60 | 50 | - |
| processing_bench | I08                | 50 | 30 | - |

"-" = attribute not needed for the role (omit, per Glenn). Hearing: no minimum anywhere; workplace action "visual or vibrating alarm" when hearing < 30 (open point for URF).

### 3.4 Supports: physical helps (added to the 7 existing supports; intelligence helps unchanged)

| support    | physical helps |
|------------|----------------|
| storyboard | hearing 15 |
| tactile    | vision 20 |
| audio      | vision 15 |
| isl        | hearing 30 |
| seating    | mobility 25 |
| buddy      | vision 10, mobility 10 |
| routine    | none |

### 3.5 Physical check (never excludes a role)

    for attr, min in role.physicalMinimums:
        v = student.physical[attr]
        if v is null: line = UNDER_RESEARCH
        else: gap = max(0, min - v); closed = min(gap, sum(physicalHelps[s][attr] for chosen s)); left = gap - closed
    physicalReading = "OK" if all left == 0
                      else "WORKPLACE_CHANGE_NEEDED" (+ list supports not chosen that help attr)

Rehearsal sheet adds `physical: [{attr, min, value, gap, closed, left}]` and `physicalReading`. The intelligence `match` and its reading are NOT changed by the physical check. If left > 0 after all supports, the sheet reading shows "Not yet: workplace change needed" — role stays listed.

Golden: P-02 (made-up vision 25, mobility 70) as R01 with tactile+audio -> vision gap 35, closed 35, left 0; match 88 (no supports 76). P-06 (made-up vision 80, mobility 30) as I01 with seating+buddy -> mobility gap 45, closed 35, left 10 -> WORKPLACE_CHANGE_NEEDED.

## 4. Access (first release)

### 4.1 User roles
URF_ADMIN, TEACHER (incl. facilitator), PARENT, STUDENT, EMPLOYER (Talent Bridge read API). (School Administrator from the old seed: open point; default = not a separate role.)

### 4.2 Permission matrix

| action                                  | URF_ADMIN | TEACHER      | PARENT    | STUDENT | EMPLOYER |
|-----------------------------------------|-----------|--------------|-----------|---------|----------|
| submit Lens sheet                       | all       | own students | own child | self    | no |
| submit session observation              | all       | own students | no        | no      | no |
| read Lens results                       | all       | own students | no        | no*     | no |
| read living plan                        | all       | own students | own child | no*     | no |
| read score history / events / raw score | all       | no           | no        | no      | no |
| create override REQUEST                 | yes       | own students | no        | no      | no |
| apply override (raise)                  | yes       | no           | no        | no      | no |
| apply override (lower)                  | yes + 2nd URF_ADMIN confirm | no | no | no | no |
| edit settings / role weights / minimums | yes       | no           | no        | no      | no |
| read rehearsal results                  | all       | own students | no        | no      | only consent scope SHOWING_TO_EMPLOYERS, confirmed values only |
| fairness report (by shade, gender)      | yes       | no           | no        | no      | no |

*open point: child-friendly read-only plan view, no numbers.
"Own students" first release = assignment made by URF_ADMIN (simple table or relationship row type TEACHER_STUDENT created by admin). Later = relationship table drives it (4.5). Make the matrix data-driven (permission rows per role), not hard-coded, so URF can widen it.

### 4.3 Override workflow + audit fields
OverrideRequest: id, personId, intelligence, currentValue, requestedValue, reason (required), requestedBy, requestedAt, status (PENDING|APPLIED|CONFIRM_NEEDED|REJECTED), appliedBy, appliedAt, confirmedBy, confirmedAt, rejectedBy, rejectedReason.
Rule: requestedValue > currentValue -> one URF_ADMIN applies. requestedValue < currentValue -> APPLY sets CONFIRM_NEEDED; a different URF_ADMIN confirms; only then the OVERRIDE event is written. Talent Bridge/employers see an override only after APPLIED (and confirmed for lowering).

### 4.4 Stubs (until Project O exists)
- IdentityService.verifyStudentId(id): format check with URF's checkDigit/idIsValid (copy from TwinWorks_Reference_Model.js section 6), then returns {valid: true, stub: true}.
- ConsentService.check(studentId, scope): returns {allowed: true, stub: true}. Scopes: MATCHING (software rehearsal), SHOWING_TO_EMPLOYERS (workplace trial).
- Every stub answer logs "placeholder" and sets `consentStub = true` / `idStub = true` on records made.
- Guard: env flag `ALLOW_STUBS_FOR_REAL_DATA=false`; with stubs active, only sample students (P-01..P-12 / sample flag) may be written. Confirm with Glenn.

### 4.5 Later (after 5 Mar, last priority): relationship table
Link type -> permissions (admin-editable): TEACHER_STUDENT -> read Lens + plan, observe, request override. PARENT_CHILD -> read plan, submit parent Lens sheet. STUDENT_STUDENT -> nothing.

## 5. Proposed data changes (Saint to confirm; reuse existing tables)
- activities: already holds options + points JSON. Add `intelligence` (spa..nat), `assessmentKind` (INTELLIGENCE|VISION|PHYSICAL), optional `roleWeights` JSON for session roles.
- responses: add `visitId`, `respondentRole`, `target` (0|100|null), `strength` (0-1), `source` (LENS|SESSION|REHEARSAL|IMPORT|OVERRIDE), `profileHidden` bool, `observerId`, `imported` bool, `consentStub` bool, `setValue` (OVERRIDE only).
- intelligences: keep `score` (float 0-100). Add `clearCount12m`, `lastEvidenceAt`, `band`, `reCheckDue` (or compute on read).
- visits/attempts: `scoreAtVisitStart` JSON per intelligence, `openedAt`, `closedAt`.
- new: override_requests (4.3); role_physical_minimums (or JSON in role seed); support physicalHelps (extend support seed JSON).
- Questions + roles + supports + minimums load from JSON seed files via a seeder, idempotent by itemKey / role id / support id.

## 6. Dates (proposal; charter dates need Titus)
21 Dec Saint reviews drafts. 23 Dec written model + roles + access plan to Glenn; date note to Titus. 4 Jan Glenn's answers. 8 Jan Lens D2 (JSON seed -> aadhya tables, EVIDENCE_STEP behind flag, partial answers, history; PR on develop). 15 Jan checkpoint + Trajectory D2 (sessions module writes events into same scores). 29 Jan D4 + TwinWorks D1 (weights, physical minimums, access, stubs). 1-7 Feb exams. 19 Feb TwinWorks D2. 26 Feb D5 / TwinWorks D3 (fairness check, re-check limits). 5 Mar working product.

## 7. Open points (do not block the build; defaults above)
1. aadhya physical/vision seed: attribute keys + scale.
2. Hearing minimum / alarms; colour vision for wiring and grading.
3. School Administrator role: keep or drop.
4. Student self-view.
5. Respondent weights (default all 1).
6. "Seven or eight shades" (Glenn said eight once; files list seven).
7. Team 17 Ability Atlas: Lens D2 does not wait; leave a hook.
