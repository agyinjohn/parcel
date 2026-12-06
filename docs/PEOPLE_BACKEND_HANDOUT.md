# People & HR, round 2: backend handout

For the backend developer. This covers **what changed after `PEOPLE_BACKEND_SPEC.md`**. That spec is still the base: same base paths, scopes, error format, audit and timeline rules. This handout adds the endpoints, fields, rules and jobs that close the gaps found when we checked the app against every SOP in Volume 9.

The frontend is finished for all of it and runs on sample data (`npm run dev:mock`). The sample backend in `src/mocks/peopleMock.ts` is the reference implementation, and the rules are tested in `src/utils/peopleRules.test.ts` and `src/mocks/peopleMock.test.ts`. Where this handout says "use `xxxProblems`", that function in `src/utils/peopleRules.ts` holds the exact rule and messages. Port it rather than re-inventing it.

**Paths.** `P` below means the manager or admin people path (`/api-frontdesk/people` or `/api-admin/people`). `ME` means the self-service path (`<own API>/people/me`). As before, managers see only their own station, and "admin only" means a manager gets **403**.

**Errors.**
- **400** with `data: { field: message }` puts each message under its form field.
- Plain 400, 403 and 409 errors show `message` to the user, so write it for a person.

---

## 1. Summary of changes

| # | SOP | What | Priority |
|---|---|---|---|
| 1 | HR-012, HR-013, HR-025 | **Availability gate** on parcel assignment: leave, suspension, notice and exit always block | **Must have** |
| 2 | HR-012 | Staff report late or absent in advance; absence and lateness alerts | Must have |
| 3 | HR-011 | Probation Phase 1 and Phase 2 targets, required before check-ins and the decision | Must have |
| 4 | HR-023 | Objectives and end-of-assignment assessment for interns, national service and temporary staff | Must have |
| 5 | HR-015, HR-016 | KPI agreement at the start of the period; a review needs a plan or a reason | Must have |
| 6 | HR-015 | Calibration across stations (computed on the frontend from `/reviews`) | Data only |
| 7 | HR-017 | Performance plan outcomes: met, extended once, escalated | Must have |
| 8 | HR-019 | Rewards are blocked by a weak risk score; later issues are shown after a reward | Must have |
| 9 | HR-024 | Retaliation watch: actions against someone who raised a grievance go to HQ | Must have |
| 10 | HR-020 | Training needs analysis, from real operational signals | Should have |
| 11 | HR-014 | Payroll adjustments (overtime, variable pay, deductions) | Must have |
| 12 | HR-021 | Orientation after a move | Should have |
| 13 | HR-026 | Backup tests for critical roles | Should have |
| 14 | HR-025, HR-008 | Archiving leavers' files, and a retention period | Should have |
| 15 | HR-007 | Offer letter: printed on the frontend from the employee record | No backend |

New settings fields (in `GET/PUT /settings`):
- `absenceAlertCount` (default 3)
- `lateAlertCount` (default 4)
- `recordRetentionYears` (default 6)

New employee status: **`ARCHIVED`**.

---

## 2. Availability gate on parcel assignment (must have)

This lives in the existing `POST /api-frontdesk/assign-parcels`, and in any other place work is given to a rider (reassignment, pickup jobs). It runs **before** the training gate, and it **always** blocks. `trainingPolicy` does not affect it, and there is no override.

Port `availabilityProblem(employee, { today, leave, finalDay })`. It returns **409** with a message when the rider:
- has status `SEPARATED`, `ARCHIVED` or `EXIT_CLEARANCE` ("Kwame Asante has left M&M and can't be given work.");
- has status `SUSPENDED` or `PRE_START`;
- is past the final day of an exit ("…final day was 2026-12-11. Close the exit instead.");
- has `APPROVED` or `TAKEN` leave covering today ("…is on annual leave until 2026-12-12. Choose someone else, or cancel the leave first.");
- has status `ON_LEAVE`;
- has ParcelFlow access switched off.

Pending leave does **not** block.

The rider list used for assignment should also leave these people out, or mark them unavailable with the same message. The frontend shows whatever 409 message comes back.

---

## 3. Reporting late or absent (HR-012)

### `POST ME/attendance/report`

Body: `{ date: "yyyy-mm-dd", kind: "LATE"|"ABSENT", reason, expectedAt?: "HH:mm" }`

Returns: `{ date, kind, reason, expectedAt, at }`

Rules (`attendanceReportProblems`):
- The date must be today or up to 7 days ahead. A past day is corrected by the manager in the register.
- A reason is required.
- `LATE` needs `expectedAt`.
- If the date falls in approved leave, return 400 "You're on approved leave that day".
- One report per employee per date; a new one replaces the old.

Notify the employee's manager by push or SMS when a report arrives.

### `DELETE ME/attendance/report/{date}`

Withdraws a report for today or a future day.

### Where reports appear

Add `reported: { kind, reason, expectedAt, at } | null` to every `AttendanceRow`:
- `GET P/attendance`
- the `EmployeeDetail` attendance
- `/me`

`/me` also returns `reports: [{ date, kind, reason, expectedAt, at }]` for today onward.

**A report does not excuse the day.** The status is still worked out from the clock-in (LATE or ABSENT). The report is context for the manager.

### Overview additions (`GET P/overview`)

- `attention.reportedToday`: the number of reports for today.
- `attention.attendanceConcerns: [{ employeeId, name, unexplained, absences, lates }]`. These are staff over a threshold in the last 30 days, worked out with `attendanceConcern(rows, { absences: absenceAlertCount, lates: lateAlertCount })`:
  - "unexplained" means ABSENT with no report and no reason recorded by the manager;
  - an employee is flagged when `unexplained ≥ absenceAlertCount` or `lates ≥ lateAlertCount`.

**Nightly job:** after the absent job runs, notify the manager about anyone who has newly crossed a threshold.

---

## 4. Probation targets (HR-011)

`Probation` gains these fields:
- `phase1Targets` (weeks 1–4: learning and sign-off)
- `phase2Targets` (months 2–3: independent work)
- `targetsUpdatedAt`
- `targetsByName`

### `PUT P/employees/{id}/probation/targets`

- Body: `{ phase1Targets, phase2Targets }`.
- Both are required (400 with field errors).
- Add a timeline line.

### Rules

- **Check-ins** (`probationTargetProblem(p, key)`): w2 and w4 need `phase1Targets`; m2 and m3 need `phase2Targets`. Otherwise return 400 with the message.
- **Decision** (`probationDecisionProblems`): this now first requires both sets of targets, then the existing checks.
- Show the targets to the employee in `/me` (`probation.phase1Targets` and `probation.phase2Targets`).

---

## 5. Developmental assignments (HR-023)

This covers employment types `INTERN`, `NATIONAL_SERVICE` and `TEMPORARY` (the frontend's `DEVELOPMENTAL_TYPES`).

### `Employee` gains

- `objectives: string | null`. This is **required on create** for these types: return 400 `{ objectives: "Write the learning and performance objectives" }`. It can be edited later with `PUT /employees/{id}`.
- `endAssessment: { outcome: "SUITABLE"|"EXTEND"|"NOT_SUITABLE", objectivesMet: "MET"|"PARTLY"|"NOT_MET", note, at, byName } | null`. This is read-only through PUT; reject it there.

### `POST P/employees/{id}/end-assessment`

- Body: `{ outcome, objectivesMet, note }`.
- Use `endAssessmentProblems(a, employee.objectives)`.
- Only valid for the developmental types.
- `at` and `byName` come from the token.
- Returns the employee.

### Exit rule

`POST P/exits/{id}/close` for a developmental type returns 400 "Record the end-of-assignment assessment first" when `endAssessment` is missing.

---

## 6. KPI agreement and reviews (HR-015, HR-016)

### `KpiPlan`

```
{ id, employeeId, employeeName, officeId, role, period, scorecardVersion,
  targets: [{ key, target }], note, agreedAt, agreedByName,
  acknowledgedAt, employeeNote }
```

`period` is `yyyy-Qn` or `yyyy-mm`.

### `GET P/kpi-plans?officeId&period&employeeId`

Lists plans in scope.

### `POST P/kpi-plans`

Body: `{ employeeId, period, targets, note? }`

- Upserts one plan per employee per period.
- `kpiPlanProblems(card, plan)`: every dimension of the current scorecard for the role needs a target.
- Store `scorecardVersion`.
- Once a review for that period exists, return 400 "The review for this period has started; the KPIs can't change now".
- Changing a plan clears `acknowledgedAt`.

### `POST ME/kpi-plans/{id}/acknowledge`

- Body: `{ note? }`.
- Sets `acknowledgedAt` and `employeeNote`. The employee can only acknowledge their own plans.

### Where plans appear

- `/me` returns `kpiPlans` (current and next period).
- `EmployeeDetail` returns `kpiPlans`.

### `POST P/reviews` (changed)

- Body: `{ employeeId, period, noPlanReason? }`.
- Apply `reviewStartProblems(hasPlan, noPlanReason)`: without a plan for that period, a reason is required.
- Store `kpiPlanId` or `noPlanReason` on the review.

### Calibration

Calibration (`calibration(rows)`) and score trends are computed on the frontend from `GET P/reviews` with **no period filter**. Make sure that call returns all periods, including other stations for admin, and that it performs well (index by office and period).

---

## 7. Performance plan outcomes (HR-017)

`POST P/cases/{id}/decision` on a **PIP** now takes:

```
{ decision: note, pipOutcome: "MET"|"EXTENDED"|"ESCALATED", newCheckpoint?: { dueOn, target } }
```

Use `pipCloseProblems(case, outcome, note, { newCheckpoint, now })`:
- **MET or ESCALATED:** every checkpoint needs a result. The case closes, and `pipOutcome` is stored.
- **EXTENDED:**
  - Checkpoints already due must have results first.
  - `newCheckpoint` is required and is appended to the checkpoints.
  - The case stays open.
  - A plan can be extended **once**; the second time returns 400.
- **ESCALATED:** the note says what happens next. The frontend then offers to open a disciplinary case.

---

## 8. Rewards and their risk check (HR-019)

`POST P/recognitions` must apply `recognitionProblems({ total, minScore, integrityFlag, openCases, card, scores })`. New rule: when any **risk dimension** scores under 80% of its weight, the reward is blocked whatever the total. The risk dimensions (`RISK_DIMENSIONS`) are safety, cash, pod, privacy, data and reconciliation.

`GET P/recognitions` adds `laterIssues: string[]` to each row. These are short descriptions of anything recorded against the person **after** the reward:
- disciplinary cases;
- fleet incidents;
- cash shortages;
- complaints;
- failed deliveries without POD.

HQ uses this to see when an incentive encourages shortcuts.

---

## 9. Retaliation watch (HR-024 step 7)

When any of these actions is taken against someone who raised a **grievance in the last 365 days** (`recentGrievance(cases, employeeId, now)`), create a watch item for HQ:

| Action | When |
|---|---|
| `DISCIPLINARY` | A disciplinary case is opened |
| `PIP` | A performance plan is opened |
| `LOW_REVIEW` | A review is finalised with a total under 70 |
| `PROBATION` | A probation decision of EXTEND or SEPARATE |
| `TRANSFER` | A move is proposed |
| `EXIT` | An exit is started, except RESIGNATION, END_OF_CONTRACT (end of assignment), RETIREMENT or DEATH |

The watch item looks like this:

```
RetaliationWatch { id, employeeId, employeeName, officeId, action, detail, byName, at,
  grievanceRef, grievanceAt, status: "OPEN"|"CLEARED"|"CONCERN",
  reviewNote, reviewedByName, reviewedAt }
```

- Creating a watch item does **not** block the action. It flags it.
- The person who took the action is **not told**.
- Add a timeline line ("sent to HQ for a fairness check").

### Endpoints (admin only)

- `GET P/retaliation-watch?officeId&status`
- `POST P/retaliation-watch/{id}`, body `{ status: "CLEARED"|"CONCERN", note }`. The note is required.

`GET P/overview` returns `attention.watchOpen` (a count) **to admins only**.

**Notification:** notify HQ HR when a watch item is created.

---

## 10. Training needs analysis (HR-020)

### `GET P/training/needs?officeId`

Returns `TrainingNeed[]`, one row per competency and station where there is any gap or signal:

```
{ competency, officeId, officeName,
  needed,              // staff whose role requires it
  notSignedOff, refresherDue, failedAssessments,   // from training records (last 90 days for failures)
  signals: [{ source, count, text }],
  plannedSessions,     // future sessions for that competency/station
  firstTimePassRate,   // share of assessments passed first time (null if none)
  issuesAfterSignOff } // signals involving people already signed off
```

The frontend works out the priority (`needPriority`). Compute signals over the **last 90 days** and map each one to a competency:

| `source` | Real data | Competency |
|---|---|---|
| `CASH` | Cash-up and reconciliation variances, rider cash shortages | cash_collection, counter_cash, reconciliation |
| `INCIDENTS` | Fleet accidents, risky-riding events, failed inspections | safe_riding |
| `COMPLAINTS` | Customer complaints by category | customer_service, call_handling |
| `AUDIT` | Failed deliveries without POD, wrong status updates, audit findings | pod, parcel_custody, intake |
| `REVIEWS` | Review dimensions under 60% of weight (`DIMENSION_SKILL` maps dimension to skill) | as mapped |
| `DISCIPLINE` | Disciplinary cases whose category points to a skill | as mapped |
| `ASSESSMENTS` | Failed practical assessments | that competency |

The sample backend fakes CASH, COMPLAINTS and AUDIT from integrity flags and observations. In the real backend, read them from the cash-up, complaints and parcel tables.

---

## 11. Payroll adjustments (HR-014 step 2) — admin only

### `PayAdjustment`

```
{ id, employeeId, month: "yyyy-mm", kind: "OVERTIME"|"VARIABLE"|"DEDUCTION",
  amount, hours?, reason, evidenceUrl?, approvedByName, at }
```

### `POST P/payroll-adjustments`

- Use `payAdjustmentProblems(a, monthlySalary)` and return its `errors` as 400 field errors.
- `OVERTIME` needs `hours`.
- A reason is always required; for a deduction it must name the written authority.
- `approvedByName` comes from the token.
- Once a month is closed for payroll, return 409 "This month has been sent to payroll".

### `DELETE P/payroll-adjustments/{id}`

- Allowed only while the month is open.
- Do not delete the row: keep it as a reversed record (`reversedAt`, `reversedByName`) and leave it out of the totals. (The sample backend simply removes it.)

### `GET P/payroll-input` rows

Each row gains:
- `adjustments: PayAdjustment[]`
- `overtime`, `variablePay` and `deductions` (sums for the month)

Add the flag "Deductions over a third of salary: confirm with the employee" when deductions exceed a third of the monthly salary.

`ARCHIVED` staff are excluded, like `SEPARATED` staff except in the month of their final day.

---

## 12. Orientation after a move (HR-021 step 7)

`Movement` gains `orientation: { at, byName, note } | null`.

### `POST P/movements/{id}/orientation`

- Body: `{ note }`.
- Only for `COMPLETED` moves.
- The note is required.
- Recorded by the receiving station's manager or by admin.

**Nightly job:** 7 days after a move completes with no orientation, remind the receiving manager. The overview may list these under attention.

---

## 13. Backup tests for critical roles (HR-026 step 5)

`CriticalRole` gains:
- `lastTestedAt`
- `lastTest: { result: "READY"|"NEEDS_WORK", note, byName, movementId }`

### `POST P/critical-roles/{id}/test`

- Body: `{ result, note, at, movementId? }`.
- Requires a backup to be named, and requires a note.
- Add a timeline line on the backup's file.

### Automatic test

When an `ACTING` move completes and the employee is the named backup of a critical role (`backupId`), record a test automatically: result `READY`, with the movement id.

**Nightly or weekly job:** the frontend shows "Test due" when there has been no test in 12 months (`backupTestDue`). Remind the station manager and HQ.

---

## 14. Archiving and retention (HR-025 step 9, HR-008)

### `POST P/employees/{id}/archive` (admin)

- Only for `SEPARATED` employees whose exit is `CLOSED`; otherwise return 400.
- Sets the status to `ARCHIVED`.
- Logs "File archived; keep until {finalDay + recordRetentionYears}".

### `GET P/employees`

- Leave out `ARCHIVED` staff unless `includeSeparated=true`.
- With `includeSeparated=true`, still leave them out unless `includeArchived=true`.

### What archiving means

- The file becomes **read-only**: every write on that employee returns 409.
- It stays readable by admin.
- It leaves all lists, the overview counts, the payroll input and assignment.

### Retention

`recordRetentionYears` is counted from the exit's final day.

**Monthly job:** list archived files past retention for HQ to approve secure disposal. **Never auto-delete.** Disposal is an admin action that keeps a tombstone (`staffNo`, name, dates, disposal approver).

---

## 15. Offer letter (HR-007 step 6)

No endpoint is needed. The frontend prints the letter from the employee record:
- role, station and supervisor;
- employment type and dates;
- probation months and pay;
- obligations, confidentiality and signature lines.

The signed copy is uploaded as the `CONTRACT` or `ASSIGNMENT_LETTER` document, as before.

---

## 16. Jobs and notifications, all together

| When | What | To |
|---|---|---|
| On report | Late or absent report | Manager |
| Nightly | Newly over the absence or late threshold | Manager |
| Nightly | Refresher due in 30 days (existing) | Manager, employee |
| On create | Retaliation watch item | HQ HR |
| Nightly | Move completed 7+ days ago without orientation | Receiving manager |
| Weekly | Critical-role backup not tested in 12 months | Station manager, HQ |
| On save | KPIs agreed or changed | Employee (to acknowledge) |
| Monthly | Archived files past retention | HQ HR |

---

## 17. Checklist

- [ ] Availability gate on assign-parcels, reassign and pickups (409, no override)
- [ ] `ME/attendance/report` POST and DELETE; `reported` on attendance rows; `reports` in `/me`
- [ ] Overview: `reportedToday`, `attendanceConcerns`, `watchOpen` (admin only); settings `absenceAlertCount`, `lateAlertCount`, `recordRetentionYears`
- [ ] Probation targets endpoint; check-in and decision rules
- [ ] `objectives` required for developmental types; end-assessment endpoint; exit close rule
- [ ] KPI plans (list, upsert, acknowledge); review start needs a plan or a reason; `/reviews` returns all periods
- [ ] PIP outcomes (MET, EXTENDED once, ESCALATED)
- [ ] Recognition risk-dimension block; `laterIssues`
- [ ] Retaliation watch (creation hooks, admin endpoints)
- [ ] Training needs from real cash, complaint, POD and audit data
- [ ] Payroll adjustments; new payroll-input fields and flag; month lock
- [ ] Movement orientation
- [ ] Critical-role tests, manual and automatic from ACTING moves
- [ ] Archive endpoint, `ARCHIVED` status, read-only, list filters, retention job
- [ ] Jobs and notifications from section 16

**Try it first in sample mode** (`npm run dev:mock`, any password). Demo logins:
- admin 0200000001
- manager 0200000002
- rider 0200000005

Things to try:
- In My HR (rider), report a late arrival; it then shows on the Today page.
- Under Performance, use "Agree KPIs", then start a review without them.
- Under Cases → Fairness checks (admin), Yaw Darko's transfer appears.
- Under Training → Training needs, see the priorities.
- Under Payroll input, Akosua Boateng (Accra Central) has overtime; click "Add" on any row.
- Under Staff → Critical roles, use "Record a test".
- Approve leave for a rider covering today, then try to assign them parcels: the assignment is refused.
