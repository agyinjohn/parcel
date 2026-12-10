# Ticket: contact centre (frontend): finish, test and connect to the backend

**Area:** web app, contact centre (`/cc/…`)
**Branch to start from:** `claude/wonderful-euler-xq7xir`
**Depends on:** backend work in `docs/CONTACT_CENTRE_BACKEND_SPEC.md` (parts B and C only)

## Background

The new contact centre replaces the classic call screens (`/delivery/call-center`). Agents work a queue of customers to call about their parcels, handle complaints with deadlines, and supervisors watch a live board and review call quality.

**The screens are already built** and run on sample data. This ticket takes them from "works on sample data" to "in use by call-centre staff".

Before you start:
- Run `npm run dev:mock` and log in with any password as:
  - call centre `0200000004`
  - manager `0200000002`
  - admin `0200000001`
- Read `docs/CONTACT_CENTRE_BACKEND_SPEC.md`. **It is the contract with the backend.**

Where things are:

| What | Where |
|---|---|
| Screens | `src/screens/Contact/`: `CcHub` (routing and shared context), `CcWorkspace` + `CcCall` (queue and call panel), `CcTickets`, `CcBoard`, `CcQuality`, `CcReports`, `CcKnowledge`, `CcTemplates`, `CcRules`, `ccUi` |
| Rules and messages | `src/utils/ccRules.ts`, tested in `ccRules.test.ts` |
| API calls | `src/services/contactService.ts` |
| Sample backend | `src/mocks/contactMock.ts`, tested in `contactMock.test.ts` |
| Layout | `src/layouts/CcLayout.tsx`, using the shared `AreaLayout.tsx` |
| UI kit | `src/screens/Fleet/fleetUi.tsx`. Please reuse it rather than adding new components. |
| Feature flag | `VITE_CONTACT_CENTRE=true` sends call-centre staff to `/cc/workspace` at login. Without it they land on the classic screens. Sample-data mode always uses the new screens. |

**Phone calls.** Agents call from their own phones: the app opens a `tel:` link and the agent records the outcome. A phone provider comes later (part C).

---

## Part A: now, no backend needed

### A1. Don't lose a call in progress
- **Warn before leaving.** While a call is open and the outcome isn't saved, warn on closing the tab, logging out or changing page (`beforeunload` and the router).
- **Keep a draft.** Keep the outcome form (chosen outcome, fields, notes) in `sessionStorage` per task, so a refresh doesn't lose it. Clear it once saved.
- **Saving fails:** keep the form as it was and show the error. Never clear what the agent typed.

### A2. Keyboard use for agents
Agents make 60 or more calls a day. Add:
- `N`: next call
- `I`: inbound call
- `/`: focus the customer search
- `1`–`9`: choose an outcome in the outcome form
- `Ctrl+Enter`: save the outcome

Show the shortcuts in a small "Keyboard shortcuts" help, and don't fire them while typing in a field.

### A3. Accessibility pass
- Every control reachable and usable by keyboard, with a visible focus.
- The outcome buttons are a proper group: `aria-pressed` is already set, so check that screen readers announce them correctly.
- Pills that carry meaning (priority, deadline) also have text, not only colour.
- The call timer isn't announced every second.

### A4. End-to-end tests (Playwright, against sample data)
There are no browser tests in the repo yet. Playwright is already installed in the dev environment. Add a small suite with an `npm run e2e` script covering:

1. **Agent: missed call.** Next call → No answer → save. The item shows "Will retry at…" and an SMS line.
2. **Agent: confirmed delivery.** Next call → Confirmed home delivery (with a date) → save. The item leaves the queue.
3. **Agent: complaint.** A complaint on a call opens a ticket. In Complaints, "I spoke to the customer" note → resolve.
4. **Agent: refund needs a supervisor.** An agent can't resolve with a refund. A manager can.
5. **Manager: call review.** Review a sampled call in Quality, and see it drop off the "to review" list.
6. **Roles.** Rules are read-only for a manager and editable for an admin. A rider or front-desk login can't open `/cc`.
7. **Phone width.** Every `/cc` page at 390 px wide has no sideways scroll.

### A5. Small fixes already known
- **Board, calls by hour:** uses the browser's local hour. Use Africa/Accra (UTC), like the calling-hours rules in `ccRules.ts`.
- **Reports:** the date range uses local midnight; align it with Accra time too.
- **Classic screens:** add a link from each classic call screen to the new workspace ("Try the new contact centre"), shown only when `VITE_CONTACT_CENTRE` is on.

---

## Part B: when the backend endpoints arrive

The backend developer builds in the order of the spec's section 12. Start each step when its endpoints are on the test server (`backend-test`).

### B1. Check the server against the app before testing pages
We did this for HR, and it found real mismatches. The test server publishes its API listing at `https://backend-test.mandmservicescorp.org/shortly/v3/api-docs`. Compare it with `contactService.ts`:
- every path and method the app calls exists;
- field names and types match the types in `ccRules.ts` and `contactService.ts`.

**Watch the dates.** The spec uses epoch milliseconds, except values that are only a date (`yyyy-mm-dd`). The HR backend got this wrong; see `docs/HR_BACKEND_REVIEW.md`.

Report mismatches to the backend developer. Where it's cheap and safe, make the app accept both shapes, as `src/services/peopleNormalize.ts` does for HR.

### B2. Test every page on the test server
- Run `npm run dev:test` and log in with test accounts on the test server.
- Do the same flows as A4 as each role: an agent, a manager (own station only) and an admin (all stations).
- For each failure, send the backend developer the request, the response and what the spec says.

**Never send test writes to the live server.**

### B3. Turn it on
1. After sign-off on the test server, build with `VITE_CONTACT_CENTRE=true` for staging, then for live once HR deploys the backend there.
2. Keep the classic screens for two weeks as a fallback.
3. Then remove them in a separate PR:
   - `src/screens/CallCenter/`
   - the classic routes in `App.tsx` and the classic sidebar links
   - the "Classic call screens" link in `CcLayout`

---

## Part C: later, when a phone provider is chosen

These need backend work first. See section 9 of the spec.

- **C1. Click-to-call.** Call `POST /tasks/{id}/dial` and show the call state from the server (ringing, answered, ended). Keep the `tel:` link as a fallback.
- **C2. Incoming calls.** When the server pushes an incoming call (WebSocket, or polling `/agents/me`), open the inbound panel with the caller's number filled in.
- **C3. Recordings.** Play recordings in Quality reviews. Show them only if the recording notice was given.
- **C4. WhatsApp replies.** Show inbound WhatsApp messages in the customer history and on tickets.

---

## Rules for this work

- **The spec is the contract.** If the app and the spec need to differ, change the spec in the same PR and tell the backend developer.
- **Rules live in `ccRules.ts`.** When a rule changes, update its test and the sample backend too, so sample mode keeps matching the real behaviour.
- **Keep the checks green before each PR:**
  - `npm test` passes.
  - The type-check doesn't add errors (`npx tsc --noEmit -p tsconfig.app.json`; there are 117 old errors elsewhere today).
  - `npm run build` passes. The build fails if any single file is over 3 MB (the offline cache limit), so keep new screens lazy-loaded.
- **Words on screen:** plain, short and for the agent, as in the existing screens. Error messages say what to do.

## Done when

- [ ] Part A merged, with the e2e suite passing.
- [ ] Each backend step from the spec's build order checked (B1) and tested on the test server (B2).
- [ ] Call-centre staff use `/cc/workspace` on the live app, and the classic screens are removed.
- [ ] Part C ticketed separately once a phone provider is chosen.
