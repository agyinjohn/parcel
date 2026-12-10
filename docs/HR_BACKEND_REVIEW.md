# HR backend: review of the test server

For the backend developer. Thank you for the HR work. We checked the test server (`backend-test`) against the app on 10 Dec 2026.

**What we checked.** We compared the server's published API listing (`/v3/api-docs`) with every HR request the app makes, and compared the field names and types of each HR record. We haven't logged in yet, so this doesn't cover behaviour, permissions or error messages. Those come next (see "Next steps").

---

## 1. What matches

- **All 160 HR requests the app makes exist on the test server**, with the right methods. This covers the manager and admin paths, and the self-service paths under `/people/me` for riders, front desk, call centre and admin.
- **17 of the 21 HR record types** have the field names the app expects.
- **Extra endpoints.** You added five that the spec didn't ask for. They're fine, and the app can use them later:
  - `POST /payroll-input/{month}/close`
  - `GET /retention-due`
  - `POST /employees/{id}/dispose`
  - `GET /cases/{id}`
  - `GET /people/me/settings`

**Production.** The live server (`backend-new`) has no HR endpoints yet. That's expected until testing is done.

---

## 2. Please change: date-only fields

The spec (Basics) says: *"Times: epoch milliseconds, except attendance and leave dates, which are `yyyy-mm-dd`."*

The test server's listing shows the date-only fields below as **text** (`string`, probably `LocalDate`), not epoch milliseconds:

| Record | Fields |
|---|---|
| Employee | `startDate`, `endDate`, `probationEndOn`, `nextCheckInOn` |
| Employee input | `startDate`, `endDate` |
| Movement and move body | `effectiveOn`, `endsOn`, `reviewOn` |
| Exit and exit body / update | `noticeOn`, `finalDay` |
| Salary change and salary body | `effectiveOn` |
| Probation | `startOn`, `endOn` |
| Case checkpoint | `dueOn` |
| Training record | `refresherDueOn` |
| Training session and session body | `date` |
| File documents | `expiresOn` |

**What the app does today:**
- **Reading:** it now accepts both formats, so pages display correctly either way.
- **Sending:** it still sends these dates as **epoch milliseconds**, as the spec says. This affects creating an employee, starting an exit, proposing a move, changing a salary, creating a training session, adding a document with an expiry, and a case checkpoint. A `LocalDate` field will reject a number, so **these saves will probably fail with 400**.

**What we'd like:** please accept and return epoch milliseconds for these fields, as in the spec. Attendance `date` and leave `from`/`to` should stay `yyyy-mm-dd`; those are correct now.

If you'd rather keep `yyyy-mm-dd`, tell us and we'll change what the app sends instead. Please don't mix the two.

---

## 3. Response fields the app needs

The app now fills these in itself from the staff and station lists, so this isn't blocking. It's still better if the server sends them, because a manager's staff list doesn't include other stations' people.

| Record | Missing fields |
|---|---|
| Training session | The app shows an attendee list with names. Your server sends `employeeIds` and `attended` (ids). Fine to keep; adding `attendees: [{ employeeId, name, attended }]` would save a lookup. |
| Critical role | `holderName`, `backupName`, `officeName` |
| Movement | `fromOfficeName`, `toOfficeName` |
| Exit | `officeName` |

**Training attendance, one detail.** The app treats an empty `attended` list as "attendance not recorded yet". If attendance was recorded and nobody came, the session still shows as not recorded. If you can, add `attendanceRecordedAt` (epoch ms) to the session; the app will use it.

---

## 4. Please confirm (we can't see these from the listing)

1. **Response wrapper.** The app accepts the plain object, or `{ success, message, data }`.
2. **Validation errors.** 400 with `data: { field: "message" }` so messages appear under the right form field. Plain 400, 403 and 409 errors need a `message` written for a person.
3. **Manager scope.** `/api-frontdesk/people/...` returns only the manager's own station. Another station's record gives 403. Salaries are hidden from managers.
4. **The availability gate** on `POST /api-frontdesk/assign-parcels`. A rider who is on leave, suspended, on notice or leaving, or who isn't signed off for controlled work when the policy is BLOCK, gets **409** with the reason. This is the most important rule in the HR work.
5. **Scheduled jobs** from the spec: refresher due, probation check-ins, absence and lateness alerts, leave carry-over, retention.

---

## 5. Next steps

1. You: change the date fields (section 2), or tell us you're keeping `yyyy-mm-dd`.
2. Us: test every HR page against the test server, logged in as a manager, an admin, a rider and front desk (`npm run dev:test`). We'll send you anything that fails, with the request and response.
3. When both of those are done: deploy HR to the live server.
