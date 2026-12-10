# Ticket: contact centre (frontend): finish, test and connect to the backend

**Area:** web app, contact centre (`/cc/…`)
**Branch to start from:** `claude/wonderful-euler-xq7xir`
**Depends on:** backend work in `docs/CONTACT_CENTRE_BACKEND_SPEC.md` (part B) and `docs/CONTACT_CENTRE_TELEPHONY_SPEC.md` (part C, live testing only)

## Background

The new contact centre replaces the classic call screens (`/delivery/call-center`). Agents work a queue of customers to call about their parcels, handle complaints with deadlines, and supervisors watch a live board and review call quality.

**The screens are already built** and run on sample data. This ticket takes them from "works on sample data" to "in use by call-centre staff".

Before you start:
- Run `npm run dev:mock` and log in with any password as:
  - call centre `0200000004`
  - manager `0200000002`
  - admin `0200000001`
- Read `docs/CONTACT_CENTRE_BACKEND_SPEC.md` and `docs/CONTACT_CENTRE_TELEPHONY_SPEC.md`. **They are the contract with the backend.** Section 1 of the telephony spec shows how a call passes through the app, the backend and the phone provider.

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

**Phone calls.** Today the app opens a `tel:` link, the agent calls from their own phone and records the outcome. Part C replaces that with calls through a phone provider: agents press Call and talk through a headset in the browser (or on their work phone), and incoming calls ring in the app. The `tel:` link stays only as the fallback when the provider is down.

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

## Part C: calls through the phone provider

Read `docs/CONTACT_CENTRE_TELEPHONY_SPEC.md` first. **Build all of C on sample data now** (C0); connect it to the real backend as the telephony steps T1–T4 arrive on the test server. The provider is chosen in T0; build so that only one small file knows which provider it is.

Ground rules:
- **The app never talks to the provider's API and never holds provider keys.** It gets a short-lived token from `POST /telephony/token` and passes the provider's calling kit only a `callId`, never a phone number.
- **The server's call record is the truth.** Show the state the server reports (live events or `GET /agents/me`), not what the app guesses.

### C0. Sample backend and services
- Add the telephony types (`Call`, `CallStatus`, `PhoneLine`, the agent's `device` and `currentCall`, the new settings) and the calls in the telephony spec section 6 to `contactService.ts`.
- Add a **fake provider** to `contactMock.ts` so the whole flow works in `npm run dev:mock`:
  - outgoing calls go `INITIATED → RINGING` straight away, then after 2–4 seconds `IN_PROGRESS` or `NO_ANSWER`/`BUSY` (choose from the customer number, so tests are repeatable);
  - a demo control (mock mode only) to "Ring me with an incoming call" from a chosen customer number;
  - offers time out after `offerSeconds`, and a queue fills when no agent is available.
- Add a **call events client** (`src/services/callEvents.ts`): WebSocket to `/ws/contact`, falling back to polling `GET /agents/me` every 3 seconds when it can't connect. In mock mode, events come from the fake provider. Ignore an event older than the call you already hold (`updatedAt`).
- Add tests for the fake provider and the events client, like the existing `contactMock.test.ts`.

### C1. Calling kit and device setup
- Wrap the provider's browser calling kit in `src/services/softphone.ts`, with one adapter per provider (Twilio, Africa's Talking) and a fake one for mock mode. The rest of the app uses only: `ready()`, `connect(callId)`, `accept()`, `reject()`, `hangup()`, `mute(on)`, `sendDigits(d)`, plus events.
- **Load the kit lazily** (`import()` only when the agent is in `/cc` and in browser mode). It must not go into the main bundle; the build fails if any one file is over 3 MB.
- Refresh the token before `expiresAt`.
- **"How I take calls"** in the agent's status menu: *In the browser (headset)* or *On my phone* with the number. Save with `PUT /agents/me/device`.
- Browser mode checks: ask for the microphone, show a level meter and a "Test sound" button. If the microphone is blocked, say how to allow it, or suggest phone mode.

### C2. Outgoing calls
- Replace the `tel:` buttons in `CcCall.tsx` with **Call** and **Call alternative number** (`POST /calls/outbound { taskId | ticketId, useAltPhone }`). Then, in browser mode, `softphone.connect(callId)`. Tickets get the same Call button in the ticket drawer.
- Show the state from the server: **Connecting**, **Ringing** (with seconds), **Connected** (timer from `answeredAt`), **Ended** (with the reason in plain words: "No answer", "Busy", "Number switched off", "Customer hung up", "You hung up").
- Controls during the call: **Mute**, **Hold** (`POST /calls/{id}/hold`), **Keypad** (digits), **Hang up**. If recording is on: **Customer doesn't want recording** (`POST /calls/{id}/recording { action: "STOP" }`), and show "Recording" while it records.
- When the call ends, open the outcome form with the outcome pre-chosen from the result (see telephony spec section 4, step 5), and send `callId` with the outcome. Remove the agent's own timer for these calls; times come from the server.
- **Fallback:** if `/calls/outbound` or `/telephony/token` returns 503, or the kit can't connect, show the message from the server and the `tel:` link, and save the outcome without `callId`, as today.

### C3. Incoming calls
- On `call.incoming`, anywhere in `/cc`: a ringing banner with sound, the customer's name and number, the parcel or ticket ref, the menu choice (`reason`) and a countdown to `offerExpiresAt`. **Answer** (`softphone.accept()`) or **Decline** (`POST /calls/{id}/decline`, then `softphone.reject()`). In phone mode the banner is for information only; the agent answers on the phone.
- On answer, open the inbound panel with the customer view loaded from the `Call` (phone, name, parcel), and the same controls and outcome form as C2. The outcome goes to `POST /interactions/inbound` with `callId`.
- On `call.offer_ended`, close the banner quietly. When the server puts the agent on break after two missed offers, say so and offer "I'm back".
- Use the browser's notification permission so the ring is seen when the tab is in the background (ask once, explain why).

### C4. Agent status and the call bar
- A status control in the `/cc` header: **Available**, **Break**, plus the server's **On a call** and **Wrap-up** (with seconds). It refuses Available while an outcome is due, with the server's message.
- A **call bar** that stays visible on every `/cc` page during a call (customer, state, timer, mute, hang up, "Back to call"). Keep the softphone and the live call in `CcHub` context so changing page doesn't end the call.
- Leaving `/cc` or the tab during a browser call: warn (as in A1, which also covers the unsaved outcome).
- On load, read `GET /agents/me`; if there's a `currentCall` or an outcome due, show it again.
- Wrap-up: a reminder after `wrapUpSeconds`.

### C5. Board, call log and missed calls
- **Board:** waiting now and longest wait per station, calls in progress, each agent's state and mode, service level (answered within 20 s), abandoned %, and long wrap-ups. Use `GET /calls/live` plus `queue.updated`/`agent.updated` events.
- **Missed and after-hours calls** appear in the queue as `CALLBACK` work with their reason, and play the voicemail when there is one.
- **Call log** (`GET /calls`): in the customer view (every call with this number), and a page for supervisors with filters (agent, station, direction, status, dates).
- **Reports:** add the call figures from telephony spec 6.6, including cost per station.

### C6. Recordings in quality reviews
- In `CcQuality`, play the recording for the call being reviewed, when there is one. Fetch the audio with the Bearer token as a blob (`GET /calls/{id}/recording`) and play it from an object URL; never put a token in a URL.
- Show "Customer asked not to record" or "Not recorded" otherwise. Put calls marked `outcomeMismatch` first, with a note explaining it.
- Recordings stay off until the client has legal advice (telephony spec section 7); the screens must work with recording off.

### C7. Tests and checks
Add to the A4 suite (sample data):
1. **Outgoing, answered.** Call → Ringing → Connected → Hang up → outcome form → save. The interaction has the call's times.
2. **Outgoing, no answer.** The outcome form opens with No answer chosen.
3. **Incoming.** "Ring me" → banner → Answer → inbound panel with the customer loaded → outcome saved.
4. **Decline and timeout.** The banner goes away; two missed offers put the agent on break.
5. **Refresh mid-call.** The call bar and the outcome form come back.
6. **Provider down.** The fallback message and the `tel:` link appear; the outcome saves without `callId`.
7. **Change page mid-call.** The call carries on and the call bar shows it.

Live testing on the test server (with the test number) follows B2, calling a team member's phone. **Never point test calls at the live account or customers.**

---

## Part D: later

- **WhatsApp replies.** Show inbound WhatsApp messages in the customer history and on tickets (main spec section 10).
- **Transfers and listening in.** Transfer to another agent or the station manager, and supervisors listening to a live call (telephony spec section 11, "Later").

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
- [ ] Part C works end to end on sample data, with its e2e flows passing.
- [ ] Part C tested on the test server with the provider's test number (outgoing, incoming, missed call, provider down).
- [ ] Agents take and make calls through the app on the live system; the `tel:` link is only the fallback.
