# Lens D2, Scoring, and Access Implementation Notes

This document lists every module, database change, endpoint, setting, permission, and open point added for Lens D2, Trajectory sessions, TwinWorks rehearsal, Project O stubs, and role-based access control.

## 1. New NestJS Modules

- `SettingsModule` (`src/settings/`): Stores and validates runtime settings in the `settings` table. Exposes URF_ADMIN endpoints to read and update settings.
- `ScoringModule` (`src/scoring/`): Holds the pure evidence-step maths (`evidence-step.ts`), canonical intelligence and physical mappings (`src/constants/`), and the transactional recompute service (`ScoringRecomputeService`).
- `LensModule` (`src/lens/`): Seeds the 64 Lens statements into `assessments` and `activities`, serves active questions, and returns Lens reports and strength-based results.
- `TrajectoryModule` (`src/trajectory/`): Pure TypeScript port of the URF Trajectory reference model.
- `SessionsModule` (`src/trajectory/sessions/`): Records session observations as evidence rows into shared visits and intelligence scores, maps rehearsal outcomes, and generates fairness reports.
- `TwinWorksModule` (`src/twinworks/`): Seeds 33 roles, 7 supports, and draft physical minimums. Computes intelligence match and non-excluding physical readiness checks.
- `ProjectOModule` (`src/project-o/`): Provides stub implementations of `IdentityService` and `ConsentService` plus the sample-student write guard (`ProjectOStubGuardService`).
- `AccessModule` (`src/access/`): Global module providing data-driven `role_permissions`, `link_type_permissions`, `@RequirePermission`, `PermissionsGuard`, and URF_ADMIN link management over `relationships`.
- `OverridesModule` (`src/overrides/`): Manages score override requests, single-admin raises, two-admin lowers, rejections, and audit trails.
- `PlanModule` (`src/plan/`): Serves the read-only living plan per student with role-appropriate redaction.

## 2. Database Tables and Columns

All schema changes live in TypeORM migrations under `src/migrations/` starting at timestamp `1768500600000`.

### New Tables

1. `settings` (`1768500600000`, seeded in `1768500601000`):
   - `key` (varchar 128, PK), `value` (jsonb), `updatedAt` (timestamp), `updatedBy` (uuid, nullable), `effectiveFrom` (timestamp).
2. `visits` (`1768500602000`, extended in `1768500604000`):
   - `id` (uuid, PK), `personId` (uuid, FK -> `person`), `assessmentId` (uuid, nullable, FK -> `assessments`), `source` (varchar 32: `LENS | SESSION | REHEARSAL | IMPORT`), `visitDate` (timestamptz), `openedAt` (timestamptz), `closedAt` (timestamptz, nullable), `scoreAtVisitStart` (jsonb), `instrumentVersion` (integer, nullable), `respondentRoles` (jsonb, nullable), `observerId` (uuid, nullable), `sessionCode` (varchar 32, nullable), `sessionRole` (varchar 128, nullable), `idStub` (boolean), `consentStub` (boolean), `createdAt`, `updatedAt`, `deletedAt`.
3. `roles` (`1768500605000`, extended in `1768500610000`):
   - `id` (varchar 32, PK), `name`, `family`, `stream`, `demand` (jsonb), `physicalMinimums` (jsonb), `colourVisionCheck` (boolean, default false), `source`, `tagging`, `legalConditions` (jsonb), `createdAt`, `updatedAt`.
4. `supports` (`1768500605000`):
   - `id` (varchar 64, PK), `label`, `what` (text), `helps` (jsonb), `physicalHelps` (jsonb), `source`, `createdAt`, `updatedAt`.
5. `role_permissions` (`1768500607000`):
   - `id` (uuid, PK), `role` (varchar 32), `action` (varchar 64), `scope` (varchar 32), `createdAt`, `updatedAt`. Unique on `(role, action)`. Seeded idempotently with 55 rows.
6. `link_type_permissions` (`1768500607000`):
   - `id` (uuid, PK), `linkType` (varchar 64), `action` (varchar 64), `active` (boolean), `createdAt`, `updatedAt`. Unique on `(linkType, action)`. Seeded idempotently with active rows for `TEACHER_STUDENT` and `PARENT_CHILD`.
7. `override_requests` (`1768500608000`):
   - `id` (uuid, PK), `personId` (uuid, FK -> `person`), `intelligence` (varchar 32), `currentValue` (numeric 6,2), `requestedValue` (numeric 6,2), `reason` (text), `requestedBy` (uuid, FK -> `person`), `requestedAt` (timestamptz), `status` (varchar 32: `PENDING | APPLIED | CONFIRM_NEEDED | REJECTED`), `appliedBy` (uuid, nullable), `appliedAt` (timestamptz, nullable), `confirmedBy` (uuid, nullable), `confirmedAt` (timestamptz, nullable), `rejectedBy` (uuid, nullable), `rejectedReason` (text, nullable), `responseId` (uuid, nullable, FK -> `responses`), `createdAt`, `updatedAt`.

### Columns Added to Existing Tables

- `assessments` (`1768500603000`): `code` (unique varchar 64), `activeVersion` (integer).
- `activities` (`1768500603000`): `itemKey` (varchar 128), `version` (integer, default 1), `isActive` (boolean, default true), `intelligence` (varchar 32), `assessmentKind` (varchar 32), `roleWeights` (jsonb), `contentHash` (varchar 64).
- `responses` (`1768500603000`, `1768500606000`): `activityId` made nullable for override/session/import rows; added `visitId` (FK -> `visits`), `respondentRole` (varchar 32), `target` (smallint), `strength` (numeric 4,3), `source` (varchar 32), `profileHidden` (boolean), `observerId` (uuid), `imported` (boolean), `idStub` (boolean), `consentStub` (boolean), `setValue` (numeric 6,2), `kind` (varchar 16: `ANSWER | OVERRIDE`), `answerCode` (smallint), `activityVersion` (integer).
- `intelligence` (`1768500603000`): `meta` (jsonb storing `clearCount12m`, `lastEvidenceAt`, `band`, `reCheckDue` per intelligence).
- `physical` (`1768500603000`): `meta` (jsonb).
- `person` (`1768500604000`, `1768500606000`, `1768500607000`): `gender` (varchar 32), `shade` (varchar 64), `metadata` (jsonb). Legacy `role` values are migrated (`user` -> `STUDENT`, `educator`/`facilitator` -> `TEACHER`, `admin` -> `URF_ADMIN`), and default is set to `STUDENT`.
- `relationships` (`1768500607000`): Reused for `TEACHER_STUDENT` and `PARENT_CHILD` links; added composite index `IDX_relationships_person_related_type`.

## 3. Endpoints (all under `/api/v1`)

### Lens

- `GET /lens/questions`: Returns active Lens statements for the current `activeVersion`. Authenticated users.
- `GET /lens/:personId/report`: Returns full Lens report. Requires `lens.read` (`URF_ADMIN` all, `TEACHER` own students). Enforces all-64 completion (`422`) when `scoring.model = LEGACY_SUM` and `lens.requireAll64 = true`.
- `GET /lens/:personId/results`: Returns per-intelligence `{ band, bandLabel, guidance, top3, reCheckDue }`. Requires `lens.read`. Numeric `score` is included for `URF_ADMIN` only. `UNDER_RESEARCH` rows never expose a number to non-admins.

### Living Plan

- `GET /plan/:personId`: Read-only living plan. Requires `plan.read` (`URF_ADMIN` all, `TEACHER` own students, `PARENT` own child). `PARENT` and non-admins receive bands and guidance only with zero numeric scores.

### Responses

- `POST /responses/submit-answer`: Submits an answer. Requires `lens.submit` (`URF_ADMIN` all, `TEACHER` own students, `PARENT` own child, `STUDENT` self only). Server derives `observerId` (`user.id`; admin delegation audited) and `respondentRole` (`STUDENT`, `TEACHER`, `PARENT`). Only `URF_ADMIN` and `TEACHER` may set `profileHidden`.
- `GET /responses`, `GET /responses/person/:personId`, `GET /responses/person/:personId/stats`: Require `score.history.read` (`URF_ADMIN`) or self (`personId === user.id`).
- `GET /responses/my-responses`, `GET /responses/my-stats`: Scoped to authenticated user id.
- `POST /responses`, `GET /responses/:id`, `GET /responses/activity/:activityId`: `URF_ADMIN` only.

### Scoring and Settings

- `POST /scoring/recompute/:personId`: Recomputes one person from full event history inside a locked transaction. `URF_ADMIN` only (`settings.edit`).
- `POST /scoring/recompute-all`: Recomputes all persons. `URF_ADMIN` only (`settings.edit`).
- `GET /settings`, `PATCH /settings/:key`: Reads or updates validated settings. `URF_ADMIN` only (`settings.edit`).

### Sessions and Fairness

- `POST /sessions/observations`: Records a Trajectory session observation. Requires `session.observe` (`URF_ADMIN` all, `TEACHER` own students). Server sets `observerId = user.id` (admin delegation audited). Non-admins receive an acknowledgement only with no student score record.
- `GET /sessions/fairness`: Mean observer score per intelligence grouped by shade and gender, flagging groups with fewer than 5 students. `URF_ADMIN` only (`fairness.read`).

### TwinWorks

- `GET /twinworks/roles`, `GET /twinworks/supports`: Lists seeded roles and supports. Authenticated users.
- `POST /twinworks/rehearse` and `GET /twinworks/:personId/rehearsal`: Runs placement rehearsal and physical minimums check. Requires `rehearsal.read` (`URF_ADMIN` all, `TEACHER` own students, `EMPLOYER` only when `ConsentService.check(..., SHOWING_TO_EMPLOYERS)` allows). Uses confirmed score values only.

### Overrides

- `POST /overrides`: Creates a `PENDING` override request (reason required). Requires `override.request` (`URF_ADMIN` all, `TEACHER` own students). Never changes scores directly.
- `GET /overrides/person/:personId`: Lists override requests for a student. Requires `override.request`.
- `POST /overrides/:id/apply`: `URF_ADMIN` only. Raises immediately move to `APPLIED`, write a `responses` row with `kind = OVERRIDE` and `setValue`, and recompute. Lowers move to `CONFIRM_NEEDED` without touching scores. Double-apply returns `409`.
- `POST /overrides/:id/confirm`: `URF_ADMIN` only (`override.apply.lower`). Must be a different `URF_ADMIN` than `appliedBy` (same admin returns `403`). Writes the `OVERRIDE` row, recomputes, and sets `APPLIED`. Double-confirm returns `409`.
- `POST /overrides/:id/reject`: `URF_ADMIN` only. Rejects `PENDING` or `CONFIRM_NEEDED` requests without changing scores.

### Access Links and Permissions

- `POST /access/links`, `DELETE /access/links`, `DELETE /access/links/:id`, `GET /access/links`: Manage active `TEACHER_STUDENT` and `PARENT_CHILD` links in `relationships`. `URF_ADMIN` only (`settings.edit`).
- `GET /access/permissions`, `PATCH /access/link-type-permissions`: Inspect matrix and toggle data-driven link-type permissions. `URF_ADMIN` only (`settings.edit`).

### Hardened Upstream Endpoints

- `GET /persons`, `POST /persons`, `PUT /persons/:personId`, `DELETE /persons/:personId`: `URF_ADMIN` only (`settings.edit`).
- `GET /persons/:personId`: Requires `plan.read` or self.
- `GET /activities/intelligences/:personId`, `GET /activities/physical/:personId`: Require `score.history.read` or self.
- `POST/PATCH/DELETE /activities/entity` and `POST/PATCH/DELETE /assessments`: `URF_ADMIN` only (`settings.edit`).

## 4. Settings Keys

| Key                             | Default                                                 | Valid Range / Values                                                                     |
| ------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `scoring.model`                 | `LEGACY_SUM`                                            | `LEGACY_SUM`, `EVIDENCE_STEP`                                                            |
| `scoring.stepRate`              | `0.10`                                                  | `0.01` to `0.5`                                                                          |
| `scoring.start`                 | `50`                                                    | `0` to `100`                                                                             |
| `scoring.cap`                   | `95`                                                    | `0` to `100` (must be > floor)                                                           |
| `scoring.floor`                 | `5`                                                     | `0` to `100` (must be < cap)                                                             |
| `scoring.partialStrength`       | `0.5`                                                   | `(0, 1]`                                                                                 |
| `scoring.profileSeenMultiplier` | `0.5`                                                   | `[0, 1]`                                                                                 |
| `scoring.zeroScoreStrength`     | `0.5`                                                   | `[0, 1]`                                                                                 |
| `scoring.minClearForBand`       | `5`                                                     | integer >= 0                                                                             |
| `scoring.clearWindowDays`       | `365`                                                   | integer >= 1                                                                             |
| `scoring.recheckAfterDays`      | `182`                                                   | integer >= 1                                                                             |
| `scoring.bands`                 | `{ GREEN: 70, YELLOW: 50, LIGHT_RED: 30 }`              | `GREEN > YELLOW > LIGHT_RED` in `[0, 100]`                                               |
| `scoring.respondentWeight`      | `{ TEACHER: 1, PARENT: 1, FACILITATOR: 1, STUDENT: 1 }` | each `[0.1, 2]` (all 4 roles required; `stepRate * max <= 1`; migration `1768500609000`) |
| `lens.requireAll64`             | `true`                                                  | boolean (applies in `LEGACY_SUM` only)                                                   |

## 5. Permissions Matrix

Stored in `role_permissions` (default deny on missing row, unknown role, or `NONE`):

| Action                 | URF_ADMIN | TEACHER        | PARENT      | STUDENT | EMPLOYER         |
| ---------------------- | --------- | -------------- | ----------- | ------- | ---------------- |
| `lens.submit`          | `ALL`     | `OWN_STUDENTS` | `OWN_CHILD` | `SELF`  | `NONE`           |
| `session.observe`      | `ALL`     | `OWN_STUDENTS` | `NONE`      | `NONE`  | `NONE`           |
| `lens.read`            | `ALL`     | `OWN_STUDENTS` | `NONE`      | `NONE`  | `NONE`           |
| `plan.read`            | `ALL`     | `OWN_STUDENTS` | `OWN_CHILD` | `NONE`  | `NONE`           |
| `score.history.read`   | `ALL`     | `NONE`         | `NONE`      | `NONE`  | `NONE`           |
| `override.request`     | `ALL`     | `OWN_STUDENTS` | `NONE`      | `NONE`  | `NONE`           |
| `override.apply.raise` | `ALL`     | `NONE`         | `NONE`      | `NONE`  | `NONE`           |
| `override.apply.lower` | `ALL`     | `NONE`         | `NONE`      | `NONE`  | `NONE`           |
| `settings.edit`        | `ALL`     | `NONE`         | `NONE`      | `NONE`  | `NONE`           |
| `rehearsal.read`       | `ALL`     | `OWN_STUDENTS` | `NONE`      | `NONE`  | `CONSENT_SCOPED` |
| `fairness.read`        | `ALL`     | `NONE`         | `NONE`      | `NONE`  | `NONE`           |

Active link-type grants in `link_type_permissions`:

- `TEACHER_STUDENT`: `lens.submit`, `session.observe`, `lens.read`, `plan.read`, `override.request`, `rehearsal.read`.
- `PARENT_CHILD`: `lens.submit`, `plan.read`.
- `STUDENT_STUDENT`: grants nothing.

## 6. Data Flow (Answer to Intelligence Score)

1. Client submits an answer to `POST /api/v1/responses/submit-answer` (or a session observation to `POST /api/v1/sessions/observations`).
2. `JwtAuthGuard` authenticates the caller and `PermissionsGuard` resolves scope against `role_permissions`, `link_type_permissions`, and `relationships`.
3. `ProjectOStubGuardService` checks student ID format, consent scope, and the `ALLOW_STUBS_FOR_REAL_DATA` guard.
4. Under `EVIDENCE_STEP`, the service opens a database transaction and locks the person's `intelligence` (or `physical`) row with `SELECT ... FOR UPDATE`.
5. The service finds an open `visits` row for `(personId, assessmentId)` or opens a new visit capturing `scoreAtVisitStart`. Lens visits auto-close when all active statements are answered or after 24 hours of inactivity. Session visits group by `(personId, sessionDate, observerId)`.
6. The answer maps to an evidence event `(target, strength)` via `lensAnswerToEvent` or `observationToEvent` and is written to `responses` (`kind = ANSWER`).
7. The service computes the order-independent visit batch from `scoreAtVisitStart` (`applyBatch`) and updates `intelligence.data` and `intelligence.meta` (`clearCount12m`, `lastEvidenceAt`, `band`, `reCheckDue`).
8. Confirmed admin overrides insert a `responses` row with `kind = OVERRIDE` and `setValue`, then fold all visits and override resets in `(visitDate, visitId)` order via `ScoringRecomputeService`.

## 7. Switching `scoring.model` to `EVIDENCE_STEP`

By default, `scoring.model` is `LEGACY_SUM` so all legacy endpoints behave unchanged. To enable `EVIDENCE_STEP`:

1. Run migrations and seeders (section 8).
2. As `URF_ADMIN`, call:

```bash
curl -X PATCH http://localhost:3001/api/v1/settings/scoring.model \
  -H "Authorization: Bearer <URF_ADMIN_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"value": "EVIDENCE_STEP"}'
```

3. Recompute existing profiles as `URF_ADMIN`:

```bash
curl -X POST http://localhost:3001/api/v1/scoring/recompute-all \
  -H "Authorization: Bearer <URF_ADMIN_JWT>"
```

## 8. Running Migrations and Seeders

All seeders are idempotent and safe to re-run.

```bash
pnpm migration:run
pnpm seed:lens
pnpm seed:twinworks
pnpm seed:access
```

## 9. Open Points and Decisions

### From Build Spec Section 7

1. **Physical and vision assessment keys and scale (Decided):** Keep the existing attributes (`vision`, `hearing`, `speech`, `intellectual`, `movement`, `smell`, `touch`) on a `0-100` scale as built. The spec alias `mobility` maps to `movement`.
2. **Hearing and colour vision supports (Done, Phase F2):** Both are workplace supports and checks, never hard blocks. Hearing `< 30` adds a required support line (`visual or vibrating alarm`) with safety-alarm reason text on every role, and produces no line when hearing is missing or `UNDER_RESEARCH`. Roles listed under `colourVisionCheckRoles` in `src/data/seed/physical_minimums_draft.json` (`R09`, `I02`, `I06`) add a non-blocking check line (`colour vision check needed before placement`) regardless of whether vision data exists, without changing the intelligence match.
3. **School Administrator role (Decided):** Dropped for the first release. A school administrator is a `TEACHER` with `TEACHER_STUDENT` links.
4. **Student self-view (Decided):** `STUDENT` keeps `plan.read = NONE` until a child-friendly, no-numbers design exists.
5. **Respondent weights (Decided via EGM brainstorm, Phase F1):**
   - **Options considered:** (A) Equal defaults `{ TEACHER: 1, PARENT: 1, FACILITATOR: 1, STUDENT: 1 }` with admin calibration in `[0.1, 2.0]`; (B) Lower `STUDENT` default (0.5 or 0.7) while keeping adult roles at 1.0; (C) Unequal defaults across `TEACHER`, `PARENT`, and `FACILITATOR`; (D) Context-dependent adaptive weights.
   - **Decision:** Keep equal defaults `{ TEACHER: 1, PARENT: 1, FACILITATOR: 1, STUDENT: 1 }` in `scoring.respondentWeight`, editable by `URF_ADMIN` via `PATCH /api/v1/settings/scoring.respondentWeight` with each role validated in `[0.1, 2.0]` (all four roles required, `stepRate * max(weight) <= 1`), seeded idempotently by migration `1768500609000`.
   - **Reasons:** Spec 1.9 golden tests mathematically require `TEACHER = 1`, `PARENT = 1`, and `FACILITATOR = 1` (including mixed teacher+parent batches). Lowering `STUDENT` without GiveGoa empirical data introduces a strength-suppression trap around the neutral score of `50` (8 full-agree items at `0.5` reach only `66.8`, never `GREEN`, while 5 partial-disagree items drop to `44.1` `LIGHT_RED`) and discounts neurodivergent students who mask at school. Enforcing a `0.1` floor prevents any role from being muted to `0`, and `clearCount12m < 5` (`UNDER_RESEARCH`) remains untouched. Full event history lets URF calibrate weights after pilot data arrives and recompute cleanly.
6. **Seven or eight shades (Decided):** Seven shades is final, matching the seed files.
7. **Team 17 Ability Atlas (Note):** Lens D2 does not wait; intelligence and physical tables expose integration hooks.

### Found During Implementation

8. **Legacy `POST /persons/add-child` route (Question for Glenn):** This route still creates `relationType: 'educator'` rows, which do not grant `TEACHER_STUDENT` permissions. Confirm with Glenn whether to retire it in favor of admin-managed `/access/links`.
9. **Password hash exposure (Fixed):** `Person.password` now uses `@Column({ select: false })` so hashed passwords are excluded from queries by default, and `AuthService.login` opts in explicitly via `.addSelect('person.password')`.
10. **Project O stub guard (Decided):** `ALLOW_STUBS_FOR_REAL_DATA` stays `false` until real Project O identity and consent services are live.
11. **TwinWorks draft physical minimums (Note):** `src/data/seed/physical_minimums_draft.json` values remain marked `draft: true` on rehearsal responses pending URF approval.
12. **Trajectory threshold re-check (Note):** Re-check `heldWithin = 0.4` and the 8-point flag threshold with simulated terms after `scoring.model` switches to `EVIDENCE_STEP`.
