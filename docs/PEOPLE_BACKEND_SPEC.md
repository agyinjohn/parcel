# People, HR & training: backend requirements

For the backend developer. These endpoints back the new **HR Dashboard** (`/hr/…`, manager and admin) and **My HR** (every staff member), built from SOP Volume 9 (People, HR & Training). The frontend is finished and runs on sample data (`npm run dev:mock`). It switches to the real backend as soon as these endpoints exist.

> **Round 2:** `PEOPLE_BACKEND_HANDOUT.md` adds the availability gate, late/absent reports, probation targets, KPI agreement, PIP outcomes, retaliation watch, training needs, payroll adjustments, orientation, backup tests and archiving. Build this spec first, then the handout.

Shapes below are exactly what the frontend sends and reads (`src/services/peopleService.ts`, `src/utils/peopleRules.ts`). The sample backend in `src/mocks/peopleMock.ts` shows every rule working and can be read as a reference implementation; `src/mocks/peopleMock.test.ts` lists the key rules as tests.

**Conventions (same as the fleet endpoints):**
- **Times:** epoch milliseconds, except attendance and leave dates, which are `yyyy-mm-dd` in Africa/Accra time. Money is GHS as a number.
- **Wrapping:** responses may be wrapped as `{ success, message, data }`; the frontend unwraps it.
- **Errors:**
  - **400** with `data` = `{ field: "message" }` puts messages under the form fields.
  - **400**, **403** and **409** show `message` to the user, so write it for a person ("Record the employee's response before deciding").
  - **404** on any people endpoint is shown as "People records aren't available on the server yet". For an empty list, return `[]`.
- **Audit:** every write records who did it and when from the token, never from the body. Every write also adds a line to the employee's timeline (Part K).

---

## Part A: Scopes, roles and permissions (required)

| Role | Base path | Sees |
|---|---|---|
| MANAGER (branch manager) | `/api-frontdesk/people` | Their own station's staff only. Ignore any `officeId` sent. |
| ADMIN, SUPERADMIN (HQ) | `/api-admin/people` | All stations; optional `?officeId=`. |
| Every staff member | `<own API>/people/me` | Their own record only. RIDER `/api-rider`, CALLER/CALLCENTER `/api-call-center`, FRONTDESK and MANAGER `/api-frontdesk`, ADMIN `/api-admin`. |

Manager and admin paths have identical shapes.

**Admin only** (return **403** to a manager):
- Change pay: `POST /employees/{id}/salary`, a salary on create, and `newSalary` on a move.
- Save rules: `PUT /settings`.
- Approve or decline moves.
- Waive a clearance item. Set final pay.
- Start a TERMINATION or DISMISSAL exit.
- Set status SUSPENDED, interim action SUSPENDED_WITH_PAY, and the disciplinary outcomes SUSPENSION or DISMISSAL.
- Decide SEPARATE at probation.
- Give recognition with a cash `amount`.
- Read payroll input.
- Decide grievances routed to HQ.

**Hidden from managers:**
- `monthlySalary`, `allowances` and `salaryHistory`: return `null` / omit.
- Grievances with `routedTo = "HQ"`: omit them from lists and the employee detail; return 403 on direct access.

A manager can't approve their own leave (403).

---

## Part B: Settings and uploads (required)

### `GET /settings`, `PUT /settings` (PUT admin only)

```json
{
  "trainingPolicy": "BLOCK", "trainingPassMark": 80, "refresherMonths": 12, "probationMonths": 3,
  "lateGraceMinutes": 10, "defaultShiftStart": "07:30", "workSaturday": true,
  "annualLeaveDays": 15, "maxCarryOverDays": 5, "leaveNoticeDays": 7, "recognitionMinScore": 85,
  "publicHolidays": ["2026-12-25", "2026-12-26", "2027-01-01"],
  "scorecards": [ { "role": "RIDER", "version": 1, "approvedAt": null, "proposed": false,
                    "dimensions": [ { "key": "delivery", "label": "Delivery success", "weight": 25, "source": "Delivered ÷ assigned" } ] } ]
}
```

- **Defaults:** when nothing is saved, return the defaults in `DEFAULT_PEOPLE_SETTINGS` (four scorecards: MANAGER, RIDER, CALLER, and FRONTDESK marked `proposed`).
- **Scorecards:** each scorecard's weights must total 100, every weight must be > 0, and every label must be non-empty. Otherwise return 400 "rider scorecard: Weights add up to 105; they must total 100".
- **Versioning:** when a scorecard's dimensions change, increment `version`, set `approvedAt`, and clear `proposed`. Reviews keep the `scorecardVersion` they were scored with; keep old versions to show them.
- **Readable by everyone.** My HR uses the leave rules.

### `POST /uploads` (all scopes, including `/people/me/uploads`)

Multipart, field `file`, images or PDF up to 10 MB; returns `{ "url" }`. Personnel documents are confidential: serve them only to HQ, the employee's branch manager and the employee.

---

## Part C: Employees and personnel files (required)

### Employee

```ts
{
  id, userId?,                       // the ParcelFlow login, once created
  staffNo,                           // e.g. "MM-0018", generated, unique
  name, phoneNumber, email?, role: "RIDER"|"FRONTDESK"|"MANAGER"|"CALLER"|"ADMIN", jobTitle,
  officeId, officeName,
  employmentType: "PERMANENT"|"FIXED_TERM"|"TEMPORARY"|"INTERN"|"NATIONAL_SERVICE"|"CASUAL",
  status: "PRE_START"|"ONBOARDING"|"PROBATION"|"CONFIRMED"|"ACTING"|"ON_LEAVE"|"SUSPENDED"|"NOTICE"|"EXIT_CLEARANCE"|"SEPARATED",
  startDate, endDate?, supervisorId?, supervisorName?, shiftStart?: "HH:mm", emergencyContact?,
  monthlySalary?, allowances?,       // admin only; null for managers
  onboarding: { [key]: { at, byName } },   // keys from ONBOARDING_ITEMS
  accessActive: boolean,             // is the ParcelFlow login active
  // computed for lists:
  fileHave, fileRequired, untrainedControlled: string[], probationEndOn?, nextCheckInOn?, openCases, createdAt
}
```

**Linking existing users.** Existing ParcelFlow users (riders, front desk, managers, call centre) each need an employee record linked by `userId`. Create them once from the users table; the frontend's sample data does this from the demo users.

### `GET /employees?officeId&status&role&q&includeSeparated`

- Leaves out SEPARATED unless `includeSeparated=true`.
- `q` matches name, staff number, phone and job title.

### `POST /employees`

Body: `EmployeeInput` (the Employee fields plus `createAccess?: boolean`).

**Validation** (400 with field errors):
- name is required;
- phone is 10 digits starting with 0, and unique among non-separated staff;
- role, office and start date are required;
- FIXED_TERM, TEMPORARY, INTERN and NATIONAL_SERVICE need `endDate`, after `startDate`;
- TEMPORARY, INTERN and NATIONAL_SERVICE also need `supervisorId` (HR-023).

**Permissions:** a manager can only add to their own office, and without salary (403).

**What the server sets:**
- `status`: PRE_START if the start date is in the future, otherwise ONBOARDING.
- A probation record (Part E) for everyone except TEMPORARY, INTERN and NATIONAL_SERVICE.
- A starting-salary row if a salary was given.
- If `createAccess`: create the ParcelFlow user with that role and office, set `accessActive`, and tick onboarding `access`.

### `GET /employees/{id}` → `EmployeeDetail`

```ts
{ employee, documents: FileDoc[], training: TrainingRecord[], probation, attendance /* last 30 days */, leave, leaveBalance,
  reviews, cases /* HQ grievances omitted for managers */, movements, exit, salaryHistory? /* admin */, accountability, timeline }
```

### `PUT /employees/{id}`

Edits name, phone, email, job title, shift, supervisor, emergency contact and end date. Return 400 for:
- `monthlySalary` or `allowances` in the body ("Change pay with a salary change");
- a different `role` ("goes through Moves");
- a different `officeId` from a manager ("is a transfer").

### `POST /employees/{id}/salary` (admin)

- Body: `{ monthlySalary, allowances?, effectiveOn, reason }`. The reason is required.
- Stores a `SalaryChange { id, at, effectiveOn, from, to, allowancesFrom, allowancesTo, reason, approvedByName }` and updates the employee.

### `POST /employees/{id}/status` `{ status, reason }`

- The reason is required.
- NOTICE, EXIT_CLEARANCE and SEPARATED → 400 "Use Exits".
- SUSPENDED → admin only.

### `POST /employees/{id}/onboarding` `{ key, done }`

- Ticking `policy_ack` needs a POLICY_ACK document on file first.
- Ticking `access` creates or activates the login.
- When all nine items are ticked and the status is ONBOARDING or PRE_START: move to PROBATION, or straight to CONFIRMED for TEMPORARY, INTERN and NATIONAL_SERVICE.

### `POST /employees/{id}/documents` `{ type, url?, number?, expiresOn? }`

- Needs a `url` or a `number`.
- Completeness: `requiredFileDocs(role, employmentType)`. An expired document doesn't count.

---

## Part D: Training first (required)

### `TrainingRecord` (one per employee and competency)

`{ id, employeeId, competency, explainedAt, demonstratedAt, supervisedPracticeAt, assessedAt, assessmentScore, assessmentPassed, gaps, authorizedAt, authorizedByName, trainerName, refresherDueOn }`

- Competency keys and the roles that need them are in `COMPETENCIES`.
- `controlled: true` marks the ones that block independent work.

### Endpoints

- **`GET /training?officeId&competency`** → `{ employees, records }`.
- **`POST /employees/{id}/training/{competency}/steps`**
  - Body: `{ step: "explained"|"demonstrated"|"supervised"|"assessed", at, score?, gaps?, trainerName? }`.
  - Steps must be recorded in order (400 otherwise).
  - `assessed` needs `score` 0–100. Set `assessmentPassed = score >= trainingPassMark`.
  - A failed assessment can be re-recorded after retraining.
- **`POST …/authorise`**
  - Run `signOffProblems(record, passMark)` and return 400 listing any problems: every step done, in order, assessment passed.
  - Set `authorizedAt`, `authorizedByName`, and `refresherDueOn = now + refresherMonths`.
  - Return 400 if the competency doesn't apply to the role.
- **`POST …/revoke` `{ reason }`**
  - Clears `authorizedAt` and the assessment, so they retrain. Logged.
- **Sessions**
  - `GET /training/sessions`.
  - `POST /training/sessions` `{ title, competency, date, trainerName, officeId?, employeeIds }`.
  - `POST /training/sessions/{id}/attendance` `{ attended: string[], demonstrated }`: sets `explainedAt` (and `demonstratedAt` if ticked) on each attendee's record. **It never signs anyone off.**

### Assignment gate (must have)

In the existing `POST /api-frontdesk/assign-parcels`, before the fleet check:
- find the rider's employee record;
- if `trainingPolicy = BLOCK` and `untrainedControlled(role, records, now)` isn't empty, return **409** "Fiifi Quaye isn't signed off yet for: collecting cash/momo and handing it in; daily inspection and safe riding. Training comes first (SOP HR-010)."

Under `WARN`, accept an `overrideReason` and log it. A REFRESHER_DUE record still counts as signed off; LAPSED doesn't.

**Nightly job:** remind managers 30 days before `refresherDueOn`.

---

## Part E: Probation (required)

`Probation { employeeId, startOn, endOn, checkIns: [{ key: "w2"|"w4"|"m2"|"m3", at, ratings: { [area]: "MEETS"|"DEVELOPING"|"CONCERN" }, notes, byName }], decision?, decisionNote?, decidedAt?, decidedByName?, extendedTo? }`

- **`GET /probations?officeId`**
- **`POST /employees/{id}/probation/check-ins`**
  - Notes are required.
  - If any area is CONCERN, the notes must say what coaching or action was agreed (400 under `notes`).
  - Recording the same key again replaces it.
- **`POST /employees/{id}/probation/decision` `{ decision: "CONFIRM"|"EXTEND"|"REDEPLOY"|"SEPARATE", note, extendedTo? }`**
  - Apply `probationDecisionProblems`:
    - the w2, w4 and m2 check-ins must be done;
    - a note is required;
    - SEPARATE needs an earlier CONCERN.
  - EXTEND: only once, and `extendedTo` must be after the current end date; clears `m3`.
  - CONFIRM → status CONFIRMED.
  - SEPARATE (admin only) → status NOTICE and opens a TERMINATION exit.
- **Nightly job:** list check-ins due or overdue (3 days' grace) for the overview and remind the manager.

---

## Part F: Attendance (required)

`AttendanceRow { id, employeeId, date, shiftStart, clockInAt?, clockOutAt?, source: "RIDER_ONLINE"|"STAFF_LOGIN"|"REGISTER"|"CORRECTION", status: "PRESENT"|"LATE"|"ABSENT"|"ON_LEAVE"|"EXCUSED"|"OFF", reason?, correctedByName? }`

- **Rider clock-in:** the first `PUT /api-rider/status` to online each day sets `clockInAt` (source RIDER_ONLINE).
- **Other staff:** `POST /people/me/clock-in` and `/clock-out`.
  - 409 if already clocked in.
  - 400 if clocking out without clocking in.
- **Status:** `attendanceStatusOf`. LATE when more than `lateGraceMinutes` after `shiftStart`; ON_LEAVE from approved leave.
- **Nightly job (end of day):**
  - working staff with no clock-in on a working day → ABSENT;
  - Sundays, public holidays and Saturdays when `workSaturday` is false → OFF.
- **`GET /attendance?date&officeId`** → rows with `employeeName` and `role` for every working employee. Before they arrive, the row's status is OFF ("not in yet").
- **`GET /attendance/range?from&to&employeeId`**
- **`PUT /attendance/{employeeId}/{date}` `{ status, clockInAt?, clockOutAt?, reason }`**
  - The reason is required.
  - Keep the reason and who made the change.
  - Recompute LATE from the time.
  - Don't allow future dates.

---

## Part G: Leave (required)

`LeaveRequest { id, employeeId, employeeName, officeId, type: "ANNUAL"|"SICK"|"MATERNITY"|"PATERNITY"|"COMPASSIONATE"|"STUDY"|"UNPAID", from, to, days, reason?, coverEmployeeId?, coverName?, handoverNote?, attachmentUrl?, status: "PENDING"|"APPROVED"|"DECLINED"|"CANCELLED"|"TAKEN", requestedAt, decidedByName?, decidedAt?, decisionNote?, retroactive? }`

**Days.** The server computes `days` with `workingDays(from, to, { workSaturday, holidays })`.

**Validation** (`leaveProblems`, plus):
- `to` is on or after `from`;
- annual leave needs `leaveNoticeDays` of notice and enough balance;
- no overlap with the employee's own PENDING or APPROVED leave;
- the cover person isn't on leave at the same time.

**Balance.** `leaveBalance` = entitlement + carried over − approved/taken annual days; `pending` is shown separately. Carry-over is capped at `maxCarryOverDays` at year end.

**Endpoints:**
- **`GET /leave?status&officeId&from&to`**
- **`POST /leave`** (manager records): created APPROVED. `retroactive: true` skips the notice and past-date checks but needs a reason.
- **`POST /people/me/leave`** (staff request): created PENDING; notify the manager.
- **`POST /leave/{id}/decision` `{ approve, note? }`**
  - Only PENDING requests can be decided.
  - Declining needs a note.
  - 403 if the decider is the employee.
  - Notify the employee.
- **Cancelling:**
  - `POST /leave/{id}/cancel` `{ reason }`;
  - `POST /people/me/leave/{id}/cancel` (own future leave only).

  Leave that has started can't be cancelled.
- **Nightly job:** approved leave whose `to` has passed → TAKEN.

---

## Part H: Reviews, scorecards and recognition (required)

`Review { id, employeeId, employeeName, role, officeId, period: "2026-Q4" | "2026-11", scorecardVersion, scores: [{ key, score, evidence, suggested }], strengths, gaps, actions, employeeComment, integrityFlag, status: "DRAFT"|"DISCUSSED"|"FINAL", reviewerName, createdAt, finalisedAt }`

### `GET /reviews?period&officeId&role`

### `POST /reviews` `{ employeeId, period }`

- One review per employee per period (409).
- Uses the current scorecard for the role (400 if none).
- **Suggested scores** (`suggested` and the initial `score`, evidence text filled in):
  - **attendance:** the average of the attendance and punctuality rates over the period × weight;
  - **riders:**
    - **delivery:** delivered ÷ assigned;
    - **on_time:** delivered on the promised day, once recorded;
    - **cash:** 1 − shortages ÷ cash collected;
    - **safety:** 1 − 0.5 per accident − 0.2 per risky-habit observation (from fleet);
    - **pod:** deliveries with a confirmation code or photo;
  - anything ParcelFlow can't measure is left `null` for the reviewer.
- **Integrity flag:** set `integrityFlag` if the employee has an open disciplinary case.

### `PUT /reviews/{id}` `{ scores, strengths, gaps, actions, integrityFlag?, status }`

- A FINAL review can't change.
- Moving to DISCUSSED or FINAL requires `reviewProblems` to be empty: every dimension scored between 0 and its weight, and evidence for any score below half the weight.
- FINAL also requires that the review was DISCUSSED first and that `actions` isn't empty.

**Self-service:**
- `POST /people/me/reviews/{id}/comment` `{ comment }`.
- `GET /people/me` returns only DISCUSSED and FINAL reviews.

### Recognition

- `GET /recognitions`.
- `POST /recognitions` `{ employeeId, reviewId?, title, reason, amount? }` needs:
  - a FINAL review;
  - `recognitionProblems` empty: total ≥ `recognitionMinScore`, no integrity flag, no open disciplinary case;
  - a reason.
- `amount` is admin only. A cash amount appears as a payroll flag that month.

---

## Part I: Cases (required)

`HrCase { id, ref, kind: "PIP"|"DISCIPLINARY"|"GRIEVANCE", employeeId, employeeName, officeId, status: "OPEN"|"AWAITING_RESPONSE"|"UNDER_REVIEW"|"DECIDED"|"APPEAL"|"CLOSED", openedAt, openedByName, summary, standard?, support?, checkpoints?: [{ dueOn, target, result?, note? }], allegation?, interimAction?, employeeResponse?, respondedAt?, outcome?, category?, confidential?, routedTo?: "BRANCH"|"HQ", decision?, decidedAt?, decidedByName?, appealBy?, closedAt?, notes: [{ at, byName, text, kind }] }`

- **References:** `ref` is per kind and year, e.g. `PIP-2026-004`, `DIS-2026-002`, `GRV-2026-011`.

### `POST /cases`

- **PIP:** `pipProblems`. Needs the gap, the standard, the support, and at least one checkpoint, each with a target.
- **DISCIPLINARY:**
  - needs the allegation and the facts;
  - the status starts at AWAITING_RESPONSE;
  - `interimAction` SUSPENDED_WITH_PAY is admin only and sets the employee to SUSPENDED;
  - notify the employee that a response is needed.
- **GRIEVANCE:** `routedTo = HQ` if the category is HARASSMENT, MANAGEMENT or SAFETY, or `confidential`; otherwise BRANCH.

### Other case endpoints

- **`POST /people/me/concerns`** `{ category, summary, confidential }`: the employee raises a grievance (same routing).
- **`POST /cases/{id}/notes`** `{ kind: "NOTE"|"EVIDENCE", text, url? }`: not allowed on a closed case.
- **Employee's response:**
  - `POST /cases/{id}/response` `{ response }` (manager records what they said);
  - `POST /people/me/cases/{id}/response` (the employee writes it).

  Either moves the case to UNDER_REVIEW.
- **`POST /cases/{id}/checkpoints/{index}`** `{ result: "MET"|"PARTLY"|"NOT_MET", note }`

### `POST /cases/{id}/decision` `{ decision, outcome?, responseWaived?, appealDays? }`

- **DISCIPLINARY:** apply `disciplinaryDecisionProblems`:
  - there's a response, or `responseWaived` explains why not;
  - there's at least one EVIDENCE note unless the outcome is NO_CASE;
  - reasons are given;
  - SUSPENSION and DISMISSAL are admin only.

  Then set `appealBy = now + appealDays` (default 7):
  - SUSPENSION → employee SUSPENDED;
  - DISMISSAL → employee NOTICE and a DISMISSAL exit with the final day today.
- **PIP:** every checkpoint must have a result. The case closes.
- **GRIEVANCE routed to HQ:** admin only. The case closes.

### `POST /cases/{id}/status` `{ status: "APPEAL"|"CLOSED", note }`

- A disciplinary case closes only after a decision.
- Before `appealBy`, closing needs a note saying the employee won't appeal.

---

## Part J: Moves, exits and clearance (required)

`Accountability { openParcels, cashOutstanding, vehicleOut, keysOut, openFuelAdvances }` comes from existing data:
- `openParcels`: assignments not delivered or returned;
- `cashOutstanding`: unreconciled COD and delivery fees;
- `vehicleOut`: an open fleet check-out;
- `keysOut`: keys not returned in the fleet key register;
- `openFuelAdvances`: fuel requests not settled.

Clearance keys and labels are in `CLEARANCE_ITEMS`:
- `parcels`, `cash`, `vehicle`, `keys` and `fuel` are **computed** from accountability and can't be ticked by hand;
- `access` is done when the login is deactivated (exits) or switched (moves);
- `uniform`, `devices`, `final_pay` and `exit_interview` are ticked;
- `exit_interview` is optional.

An admin can waive any item with a reason.

**Clearance endpoint** (moves and exits): `POST …/clearance` `{ key, done, waiveReason? }`. A `waiveReason` makes it a waiver (admin only, needs the reason). Return 400 for a computed item ("settle it there").

### Moves (HR-021, HR-022)

`Movement { id, employeeId, kind: "TRANSFER"|"PROMOTION"|"ACTING"|"ROLE_CHANGE", fromOfficeId, toOfficeId, fromRole, toRole, newJobTitle?, effectiveOn, endsOn?, reason, newSalary?, status: "PROPOSED"|"APPROVED"|"COMPLETED"|"CANCELLED", proposedByName, approvedByName, approvedAt, handoverNote, accountability, clearance, waived, completedAt, reviewOn }`

- **`GET /movements?status&officeId`**: an office filter matches the from or to station.
- **`POST /movements`**
  - A reason and effective date are required.
  - ACTING needs `endsOn`.
  - TRANSFER needs a different station.
  - Other kinds need a new role or title.
  - One open move per person (409).
  - `newSalary` is admin only.
- **`POST /movements/{id}/decision` `{ approve, note? }`**: admin only.
- **`POST /movements/{id}/complete` `{ handoverNote }`**
  - Must be APPROVED, and on or after the effective date.
  - Needs the handover note and every non-exit clearance item done or waived.
  - Then:
    - change the employee's office, role and title;
    - **switch the ParcelFlow user's role and office**;
    - ACTING → status ACTING; when `endsOn` passes, remind HQ to end or confirm;
    - PROMOTION with `newSalary` → a salary change row;
    - `reviewOn` = 3 months after a promotion.
  - Accountability from the old role stays with the person.

### Exits (HR-025)

`Exit { id, employeeId, officeId, type, noticeOn, finalDay, reason?, documentUrl?, accountability, clearance, waived, finalPayAmount?, exitInterviewNote?, accessRemovedAt?, status: "OPEN"|"CLOSED", closedAt?, closedByName?, createdAt }`

- **`GET /exits?status&officeId`**
- **`POST /exits`**
  - One open exit per person.
  - TERMINATION and DISMISSAL are admin only.
  - `finalDay` must be on or after `noticeOn`.
  - The employee becomes NOTICE.
  - Leave after the final day is cancelled.
  - No new parcel assignments after the final day.
- **`PUT /exits/{id}`** `{ finalPayAmount?, exitInterviewNote?, finalDay? }`: `finalPayAmount` is admin only. Ticking `final_pay` needs an amount.
- **`POST /exits/{id}/remove-access`**: deactivates the login now.
- **Nightly job:** at the end of `finalDay`, deactivate the login automatically.
- **`POST /exits/{id}/close`**
  - Every required item must be done or waived. Otherwise return 400 listing them and the accountability text ("Separation does not cancel unresolved accountability").
  - Only after the final day.
  - Freezes the accountability snapshot and sets the employee SEPARATED. **Keep the record.**

---

## Part K: Succession, overview, payroll, self-service, audit (required)

### Critical roles

`CriticalRole { id, officeId, title, holderId, holderRole, backupId?, readiness: "READY"|"DEVELOPING"|"NONE", criticalTasks, lastReviewedAt }`

- `GET`, `POST` and `PUT /critical-roles`, and `POST /critical-roles/{id}/review`.
- `readiness` is computed by `backupReadiness`: READY when the backup is signed off on every controlled skill of the holder's role.
- The backup can't be the holder.

### `GET /overview?officeId` → `PeopleOverview`

See the service type for the exact shape. It includes:
- headcount by status and role (working staff);
- the 30-day attendance summary;
- training required, authorised, assessed and passed;
- exits in the last 12 months;
- the attention lists: check-ins due, ready to sign off, refreshers due in 30 days, untrained staff working, leave pending, open cases, open exits with the outstanding count, incomplete files, contracts ending in 45 days, late and absent today, and critical roles without a backup.
- `charts`, the figures behind the dashboard charts (all scoped like the rest):
  - `attendanceByDay`: one row per date in the last 30 days that has rostered staff (days off left out), with counts `onTime` (present or excused), `late`, `absent` and `onLeave`;
  - `trainingBySkill`: for each skill that working staff need, how many are `signedOff`, `refresherDue` (refresher due or overdue), `inProgress` (in training, retrain or ready to sign off) and `notStarted`;
  - `leaveByType`: approved or taken leave starting in the last 90 days, grouped by type, with total working `days` and `requests`;
  - `reviewBands`: each person's latest final review, counted by band (`Unsatisfactory` below 55, `Needs improvement` 55–69, `Good` 70–84, `Excellent` 85+), all four bands always returned.

  If `charts` is missing, the dashboard still loads and shows empty charts.

### `GET /payroll-input?month=yyyy-mm&officeId` (admin) → `PayrollInputRow[]`

- **Who's included:** everyone employed at any point in the month.
- **Per person:** salary, allowances, days expected and worked (attendance summary), unpaid leave days in the month, absences, and the salary changes effective in the month (with reason and approver).
- **Flags:**
  - a new hire this month;
  - leaving this month;
  - suspended;
  - no ParcelFlow access while on payroll;
  - three or more absences;
  - a recognition reward to pay.

### `GET /people/me` → `Me`

`{ employee (own salary included), training, attendance (14 days), leave, leaveBalance, reviews (not drafts), concerns, probation (if undecided), colleagues (same station, working) }`

- For disciplinary and PIP cases, return only non-NOTE notes; internal notes stay private.

### Audit and data rules

- **No deletes.** Corrections are new records with a reason.
- **Timeline:** every write adds `{ employeeId, at, text, byName }`; return these in `timeline`.
- **Retention:** keep personnel files, cases and exits after separation.
- **Confidentiality:** salaries go only to admins and the employee; grievances routed to HQ only to admins.
- **Time zone:** dates are Africa/Accra.

---

## Checklist

- [ ] Part A: three scopes, the admin-only actions, salary and HQ-grievance hiding
- [ ] Part B: settings with scorecard validation and versioning; uploads
- [ ] Part C: employees, linked to existing users; onboarding; documents
- [ ] Part D: training records, sign-off rules, sessions
- [ ] Part D: **assignment gate on assign-parcels** (409 under BLOCK)
- [ ] Part E: probation check-ins and decisions
- [ ] Part F: attendance: rider online = clock-in, staff clock-in/out, register corrections, nightly absent job
- [ ] Part G: leave: balance, notice, overlap, decisions, nightly TAKEN
- [ ] Part H: reviews with suggested scores; recognition
- [ ] Part I: cases: PIP, disciplinary (response before decision), grievances routed to HQ
- [ ] Part J: moves (switch the user's role and office on completion), exits, clearance, automatic access removal
- [ ] Part K: critical roles, overview, payroll input, `/people/me`, audit
- [ ] Round 2: everything in `PEOPLE_BACKEND_HANDOUT.md` (its own checklist is in section 17)

**Testing against the frontend:** run `npm run dev:mock` to see the expected behaviour, then point the app at the test backend. Demo logins in sample mode (any password):
- manager 0200000002
- admin 0200000001
- front desk 0200000003
- call centre 0200000004
- rider 0200000005

The tour: HR Dashboard (`/hr/dashboard`), then Training (Fiifi Quaye can't be assigned parcels until signed off), then Moves & exits (Elikem Tetteh's exit can't close while parcels and cash are outstanding).
