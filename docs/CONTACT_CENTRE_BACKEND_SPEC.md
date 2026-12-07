# Contact centre: backend spec

For the backend developer. This spec describes the server side of the new contact centre at `/cc/…` in the web app. It covers what agents, branch managers and HQ use to:

- call customers about their parcels,
- handle complaints, and
- supervise the work.

**Status of the frontend.** The frontend is finished and runs on sample data (`npm run dev:mock`). Log in as call centre `0200000004`, manager `0200000002` or admin `0200000001`, with any password.

**Reference implementation.**
- The sample backend in `src/mocks/contactMock.ts` is the reference implementation. When this document and that file disagree, the file wins; please tell us so we can fix the document.
- Rules and messages live in `src/utils/ccRules.ts`. Where this spec says "use `xxxProblems`", port that function rather than re-inventing it.
- Rules are tested in `src/utils/ccRules.test.ts`. Endpoint behaviour is tested in `src/mocks/contactMock.test.ts`.
- The frontend calls the server through `src/services/contactService.ts`.

**Telephony.** Agents call **from their own phones** for now. The app opens a `tel:` link and the agent records the outcome. No phone provider is needed to go live. Section 9 describes how to add a provider later without changing these endpoints.

**Until this backend exists:**
- Call-centre staff keep landing on the classic call screens (`/delivery/call-center`).
- The new area shows a banner that the backend isn't available yet.
- To switch call-centre staff to `/cc/workspace` at login, build the frontend with `VITE_CONTACT_CENTRE=true`.

---

## 1. Basics

**Base path.** All endpoints sit under `/api-call-center/contact` (that is `API_ENDPOINTS.CALL_CENTER + "/contact"`), with a Bearer token.

**Who can do what.**

| Role | What they can do |
|---|---|
| `CALLER` (call-centre agent) | Works the queue, tickets and messages. Sees its own QA reviews and its own report row. |
| `MANAGER` | A supervisor for **their own station only**. Every list is filtered to their `officeId`, and any other station gives **403**. |
| `ADMIN` / `SUPER_ADMIN` | Sees all stations. Can filter with `?officeId=`. Only role that can change the rules. |
| Anyone else | **403** with "The contact centre is for call-centre staff, branch managers and HQ." |

"Supervisor" below means MANAGER or ADMIN.

Agents may work every station's queue, or only their own if the client prefers. Decide this with the client. The sample backend lets agents see every station.

**Responses.** Return the object itself, or the usual `{ success, message, data }` envelope. The frontend accepts both.

**Errors.** As in the other specs:
- **400** with `data: { field: message }` shows each message under its form field.
- Plain 400, 403 and 409 errors show `message` to the user, so write it for a person ("Esi Addo is working on this.", not "LOCKED").
- **404** on the whole base path tells the frontend the feature isn't deployed yet.

**Time.**
- Timestamps are epoch milliseconds.
- Dates without a time are `yyyy-mm-dd`.
- Calling hours are Africa/Accra, which is UTC+0 with no daylight saving.

**Audit.** Every write records who did it and when. Ticket notes are the ticket's audit trail; status, priority, owner and escalation changes add an internal note (see the sample backend).

---

## 2. Data

The field names match the TypeScript types in `ccRules.ts` and `contactService.ts`.

### 2.1 Task (`CcTask`): one piece of work in the queue

| Field | Notes |
|---|---|
| `id`, `kind`, `status` | `kind`: `FAILED_DELIVERY`, `TICKET`, `CALLBACK`, `ADDRESS_FIX`, `PRE_DELIVERY`, `STORAGE_REMINDER`, `FOLLOW_UP`. `status`: `OPEN`, `DONE`, `CANCELLED`. |
| `parcelId`, `ticketId` | Either may be null. |
| `customerName`, `phone`, `altPhone` | Phone is normalised to `0XXXXXXXXX` (see `normPhone`). |
| `officeId`, `officeName` | The station the parcel or ticket belongs to. |
| `reason` | One line the agent reads first, for example "Rider: Receiver not answering at the door". |
| `createdAt`, `dueAt`, `notBefore` | `dueAt` is the callback time or the ticket's first-response deadline; otherwise the creation time. `notBefore` holds back retries and future callbacks. |
| `attempts`, `lastAttemptAt`, `lastDisposition` | |
| `claimedById`, `claimedByName`, `claimedAt` | A claim lasts `settings.claimMinutes`. |
| `codAmount` | Cash to collect on delivery. It raises priority. |
| `ticketPriority` | Copied from the ticket for `TICKET` tasks. |
| `doneAt`, `doneByName` | When cancelled, `doneByName` holds "name: reason". |

**Queue items** (`QueueItem`) add three fields computed when the list is read:
- `priority { score, reasons[] }`, from `taskPriority`.
- `workable`, from `isWorkable`.
- `waitReason`: "Retry at 14:30", "Outside calling hours" or "With Esi Addo".

### 2.2 Interaction: every call and message

Fields:
- `id`, `direction` (`OUTBOUND`, `INBOUND`), `channel` (`CALL`, `SMS`, `WHATSAPP`)
- `taskId`, `taskKind`, `ticketId`, `parcelId`
- `phone`, `customerName`, `officeId`
- `agentId`, `agentName`
- `startedAt`, `endedAt`
- `disposition`, `notes`, `messageBody`
- `reached`, which comes from the disposition (see section 3)

Messages sent by the system use `agentId: "system"`, `agentName: "ParcelFlow"`.

When a phone provider is added, also store `providerCallId`, `recordingUrl` and `recordingConsent`.

### 2.3 Ticket: a complaint

| Field | Notes |
|---|---|
| `ref` | Human reference `CC-1042`: sequential and never reused. |
| `category` | `DELAY`, `NOT_RECEIVED`, `DAMAGED`, `MISSING_ITEM`, `RIDER_CONDUCT`, `PAYMENT`, `WRONG_ADDRESS`, `RETURN`, `STATION_SERVICE`, `OTHER`. |
| `priority` | `URGENT`, `HIGH`, `NORMAL`, `LOW`. If not given, it defaults from `CATEGORY_PRIORITY[category]`. |
| `status` | `OPEN`, `WAITING_CUSTOMER`, `WAITING_STATION`, `ESCALATED`, `RESOLVED`, `CLOSED`. |
| `summary`, `parcelId`, `customerName`, `phone`, `channel` | `channel`: `CALL`, `INBOUND_CALL`, `SMS`, `WHATSAPP`, `STATION`, `SOCIAL`. |
| `officeId`, `officeName` | From the parcel when there is one; otherwise the creator's station. |
| `assignedToId`, `assignedToName` | |
| `openedAt`, `openedByName` | |
| `firstResponseDueAt`, `firstResponseAt` | |
| `resolveDueAt` | |
| `escalatedTo`, `escalationReason` | `STATION` or `HQ`. |
| `resolvedAt`, `resolutionCode`, `resolutionNote` | See `RESOLUTION_LABEL` for the codes. |
| `compensationAmount`, `compensationApprovedByName` | |
| `reopenedCount` | |
| `csat` | `{ score 1–5, comment, at }`. |
| `notes[]` | `{ at, byName, text, internal }`. `internal: false` means the customer was told, or may be. |

Deadlines come from `ticketDeadlines(priority, openedAt, settings)`. When the priority changes, recalculate them from `openedAt`. If the first response already happened, `firstResponseDueAt` must not move past it.

### 2.4 Other records

**QA review (`QaReview`).** Fields:
- `interactionId`, `agentId`, `agentName`, `officeId`
- `reviewerName`, `at`
- `scores[]` (`{ key, score, note }`) and `criticalFail`
- `total`, computed on the server with `qaTotal`
- `comments`, `status`
- `agentComment`, `disputeNote`, `decisionNote`, `decidedByName`

**Agent state.** `agentId`, `name`, `officeId`, `status` (`AVAILABLE`, `ON_CALL`, `WRAP_UP`, `BREAK`, `OFFLINE`), `since` and `currentTaskId`. Agents are users with the CALLER role. Managers and admins who make calls are recorded on interactions but have no live status.

**Article.** `kind` (`SCRIPT`, `ANSWER`, `POLICY`), `title`, `body` (plain text), `tags[]`, `forKinds[]` (scripts only: the kinds of work they show on), `updatedAt` and `updatedByName`.

**MessageTemplate.** `name`, `channel` (`SMS`, `WHATSAPP`), `body` with `{{field}}` placeholders, and `useFor[]`.

**Settings (`CcSettings`).** One record for the company. Defaults are in `DEFAULT_CC_SETTINGS`:

| Field | Default |
|---|---|
| `callingHours` | 08:00–19:00 |
| `retryMinutes` | `[30, 120, 1080]` |
| `smsOnFirstMiss` | true |
| `claimMinutes` | 15 |
| `storageReminderDays` | 3 |
| `followUpSharePct` | 30 |
| `sla` | Per priority: `URGENT` 30 min / 24 h, `HIGH` 2 h / 48 h, `NORMAL` 4 h / 72 h, `LOW` 24 h / 120 h |
| `csatEnabled` | true |
| `qaPerAgentWeekly` | 3 |
| `recordingNotice` | |

---

## 3. Call outcomes (dispositions) and what they do

The full list is `DISPOSITIONS` in `ccRules.ts`. Each entry gives the outcome's label, whether it counts as `reached`, the kinds of work it applies to, the fields it needs, and the `effect` text shown to the agent.

Validate every attempt with `dispositionProblems(kind, input, now, settings)` and return a 400 with field errors. Outcomes that change a parcel (`CONFIRMED_HOME`, `CHOSE_PICKUP`, `RESCHEDULED`, `ADDRESS_UPDATED`, `WILL_COLLECT`, `REFUSED`, `NOT_RECEIVED`, `LOCATION_LINK_SENT`) need a parcel. Without one, return 400 "Choose the parcel this is about".

After saving the interaction, apply the effect (reference: `applyOutcome` in the mock):

| Outcome | Parcel change | Also |
|---|---|---|
| `CONFIRMED_HOME` | `hasCalled = true`, `homeDelivery = true`, `preferredDeliveryDate` | SMS `tpl-confirm`. |
| `CHOSE_PICKUP` | `hasCalled = true`, `homeDelivery = false`, delivery fee 0 | SMS `tpl-pickup`. |
| `RESCHEDULED` | `hasCalled = true`, `preferredDeliveryDate` | SMS `tpl-confirm`. |
| `ADDRESS_UPDATED` | Address, landmark, date | If there's no pin, SMS `tpl-location`. |
| `LOCATION_LINK_SENT` | None | SMS `tpl-location`. If there's still no pin, an `ADDRESS_FIX` task 4 h later. |
| `CALLBACK_REQUESTED` | None | New `CALLBACK` task at `callbackAt` (`notBefore` 5 min earlier), keeping the ticket link. |
| `WILL_COLLECT` | None | `STORAGE_REMINDER` task for the day after `collectBy`. |
| `REFUSED` | Station starts return to sender | `RETURN` ticket, sent to the station. |
| `WRONG_NUMBER` | None | If there's an alternative number: swap it in and keep the task open, not counting a retry. Otherwise a `WRONG_ADDRESS` ticket for the station to get the right number from the sender. |
| `NO_ANSWER`, `BUSY`, `SWITCHED_OFF` | None | While `nextRetry(attempts)` returns a time, the task stays open with `notBefore` set to it. On the first miss, if `smsOnFirstMiss` is on and the outcome isn't `BUSY`, SMS `tpl-missed`. When retries run out: close the task and tell the station (flag the parcel unreachable; hold dispatch for home delivery). |
| `NOT_RECEIVED` | None | **Urgent** `NOT_RECEIVED` ticket, escalated to the station the same day. |
| `COMPLAINT` | None | Ticket in `complaintCategory`. Delivery work (`PRE_DELIVERY`, `FAILED_DELIVERY`, `ADDRESS_FIX`, `CALLBACK`) stays open; other work is finished. |
| `TICKET_UPDATE`, `TICKET_RESOLVED` | None | Note on the ticket and first response recorded. A ticket on `WAITING_CUSTOMER` goes back to `OPEN`. For `TICKET_RESOLVED`, the agent still records the resolution on the ticket. |
| `CONFIRMED_RECEIVED`, `ENQUIRY_ANSWERED` | None | Nothing else. |

Then:
- **Task bookkeeping:** `attempts + 1`, set `lastAttemptAt` and `lastDisposition`, and release the claim. A reached outcome finishes the task unless a row above says otherwise.
- **Tickets:** a reached outcome on a task linked to a ticket sets the ticket's `firstResponseAt` if it is still empty.
- **Close related work:**
  - Any reached delivery outcome (`CONFIRMED_HOME`, `CHOSE_PICKUP`, `RESCHEDULED`, `ADDRESS_UPDATED`, `REFUSED`) closes the parcel's other open delivery tasks and callbacks. This covers the case where the customer called in, so nobody else calls them again.
  - `CONFIRMED_RECEIVED` and `NOT_RECEIVED` close the parcel's `FOLLOW_UP` tasks.
- **Agent:** set the agent back to `AVAILABLE`.
- **Response** (`AttemptResult`): `{ task, interaction, created[], nextRetryAt }`. `created` lists what the outcome did, for example `{ kind: "SMS" | "TASK" | "TICKET", id?, text }`. The agent sees these lines.

Validation:
- `endedAt` must not be before `startedAt`.
- A task that isn't `OPEN` → 409.
- A task held by another agent whose claim is still valid → 409 "&lt;name&gt; is working on this."

---

## 4. Endpoints

### 4.1 Settings

| Method and path | Who | Notes |
|---|---|---|
| `GET /settings` | All | |
| `PUT /settings` | **Admin only** | Validate with `settingsProblems`. |

### 4.2 Queue and tasks

| Method and path | Who | Notes |
|---|---|---|
| `GET /queue?officeId&kind&mine` | All | Returns `{ items, counts, waiting, mine }`. Items are open tasks: workable first by `priority.score`, then waiting ones by `notBefore`. `counts` gives open tasks per kind. `waiting` counts items that aren't workable. `mine` counts open tasks this agent has claimed. |
| `POST /queue/next?officeId&kind` | All | Claims and returns the best workable item. The agent's own claimed item comes first, then the highest score. Returns `null` when nothing is workable. 409 if the agent is on `BREAK` or `OFFLINE`. **Must be atomic** (see section 8). |
| `POST /tasks/{id}/claim` | All | 409 if it's finished or held by someone else. Sets the agent `ON_CALL`. |
| `POST /tasks/{id}/release` | The claimer or a supervisor | Clears the claim. The agent becomes `AVAILABLE`. |
| `POST /tasks/{id}/attempt` | All | Body `AttemptInput`: `startedAt`, `endedAt`, `disposition`, `fields`, `notes`, `complaintCategory`, `phoneUsed`. See section 3. |
| `POST /tasks` | All | A manual `CALLBACK` or `FOLLOW_UP`: `kind`, `phone`, `customerName`, `parcelId`, `ticketId`, `dueAt`, `reason`, `officeId`. The phone must be valid and `dueAt` in the future. |
| `POST /tasks/{id}/cancel` | Supervisor | Body `{ reason }`, which is required. |

### 4.3 Customers and messages

| Method and path | Who | Notes |
|---|---|---|
| `GET /lookup?q` | All | Matches parcel ID, receiver or sender phone (4 or more digits), or name. Needs 3 or more characters. Returns up to 15 `{ phone, name, parcelIds[] }`. |
| `GET /customers/{phone}` | All | `Customer360`: parcels where this number is the receiver or sender (`ParcelSummary`, including a status history), interactions newest first, tickets, open tasks and `flags[]` (see below). |
| `POST /interactions/inbound` | All | An inbound call: `phone`, `customerName`, `parcelId`, `startedAt`, `endedAt`, `disposition`, `fields`, `notes`, `complaintCategory`. Same effects as section 3, with kind `INBOUND`. |
| `GET /interactions?agentId&from&to&reached&reviewed&officeId` | All | Agents see only their own. |
| `POST /messages` | All | `phone`, `channel`, `body`, `parcelId`, `ticketId`, `taskId`, `templateId`. Reject a body that still contains `{{…}}`. Send through the SMS provider already in use (or WhatsApp, section 10), then log an interaction. |

Customer flags in the sample backend:
- "N failed deliveries"
- "N complaints in 30 days" (2 or more)
- "N missed calls this week" (2 or more)
- "GHS X to collect on delivery"
- "Regular customer" (5 or more parcels)

### 4.4 Tickets

| Method and path | Who | Notes |
|---|---|---|
| `GET /tickets?status&mine&category&officeId&q` | All | `status=ACTIVE` means not resolved or closed. `q` searches ref, name, phone and parcel. Sort by urgency: breached first, then by `resolveDueAt`. |
| `GET /tickets/{id}` | All | Ticket plus `interactions[]` linked to it. |
| `POST /tickets` | All | Validate with `ticketProblems`. Sets deadlines. If the channel is a call (`CALL`/`INBOUND_CALL`) the agent was speaking to the customer, so set `firstResponseAt = openedAt` and SMS `tpl-ticket` with the ref. Categories in `STATION_CATEGORIES` go to the station manager straight away (`escalatedTo = STATION`, status `WAITING_STATION`). If not already answered, create a `TICKET` task with `dueAt = firstResponseDueAt`. |
| `POST /tickets/{id}/notes` | All | `{ text, internal, contacted }`. `contacted: true` means "I spoke to the customer": the note is public with the prefix "Spoke to the customer:", `firstResponseAt` is set if empty, `WAITING_CUSTOMER` goes back to `OPEN`, a reached `CALL` interaction is logged, and open `TICKET` tasks for it are closed. |
| `POST /tickets/{id}/assign` | All, limited | `{ agentId \| null }`. An agent may only assign the ticket to themselves; a supervisor may assign to anyone. |
| `POST /tickets/{id}/status` | All | Only `OPEN`, `WAITING_CUSTOMER` or `WAITING_STATION`. Escalate, resolve and reopen have their own endpoints. 409 on a resolved or closed ticket. |
| `POST /tickets/{id}/priority` | All | `{ priority, reason }`. Recalculate deadlines and update linked tasks. |
| `POST /tickets/{id}/escalate` | All | `{ to: STATION \| HQ, reason }`. Status becomes `WAITING_STATION` or `ESCALATED`. **Notify** the station manager or HQ (push or SMS, whichever is in place). |
| `POST /tickets/{id}/resolve` | All, limited | `{ code, note, compensationAmount }`. Validate with `resolveProblems(ticket, r, { isSupervisor, contactedCustomer })`. `contactedCustomer` is true when `firstResponseAt` is set or any interaction is linked to the ticket. Refunds and compensation need a supervisor and an amount, and record `compensationApprovedByName`. Closes linked tasks. If `csatEnabled` and the code isn't `DUPLICATE`, send the CSAT SMS (`tpl-csat`). |
| `POST /tickets/{id}/reopen` | All | `{ reason }`. Only from `RESOLVED`. A `CLOSED` ticket gives 409 telling them to open a new ticket and mention the ref. Increments `reopenedCount`, gives a new `resolveDueAt`, clears `csat`, and adds a `TICKET` task. |
| `POST /tickets/{id}/csat` | All | `{ score 1–5, comment }`. Only once the ticket is resolved or closed. A score of 2 or below adds an internal note asking a supervisor to review. |

### 4.5 Agents, board and reports

| Method and path | Who | Notes |
|---|---|---|
| `GET /agents?officeId` | All | Each `AgentRow` adds `today { calls, reached, handled, avgHandleSec }` and `currentCustomer`. |
| `POST /agents/me/status` | Agent | `{ status }`. Agents may set `AVAILABLE`, `WRAP_UP`, `BREAK` or `OFFLINE`; `ON_CALL` is set by claiming a task. Keep a history of changes for time-on-break reports. |
| `GET /board?officeId` | All | `{ at, queue[], tickets, agents[], today, hourly[], alerts[] }`. `queue[]` has per kind `{ open, workable, overdue, oldestAt }`. `tickets` has `{ open, atRisk, breached, unassigned, responseOverdue, byCategory[] }`. `today` is `CcKpis`. `hourly` covers 08–19 local time `{ hour, calls, reached }`. `alerts` are plain sentences (below). |
| `GET /reports?from&to&officeId&agentId` | All | `ReportResponse`: `total` (`CcKpis`), `agents[]` (KPIs plus `qaCount`), `days[]`, `dispositions[]`, `ticketCategories[]`, `sla`. **Agents get only their own row and totals.** The `agents[]` rows are everyone who handled the station's contacts in the period, including agents from other stations and managers who made calls, so the rows add up to the total. |

Board alerts in the sample backend:
- Urgent complaints past their first-response time.
- Failed deliveries waiting over 30 minutes.
- Callbacks more than 15 minutes late.
- No agents available.
- An agent on break for over 30 minutes.

KPIs come from `kpisOf`:
- **Reach rate:** reached calls ÷ calls.
- **Average handle time:** calls only.
- **First-contact resolution:** of the tasks reached, the share reached on their first call.
- **Failed deliveries recovered:** `FAILED_DELIVERY` tasks ending in a new date, a pickup or an address.
- **Ticket deadlines:** resolved on time and responded on time.
- **CSAT average:** over tickets resolved in the period.
- **QA average.**

### 4.6 Quality (QA)

| Method and path | Who | Notes |
|---|---|---|
| `GET /qa?agentId&status&officeId` | All | Agents see only their own reviews. |
| `GET /qa/sample?officeId` | Supervisor | A fair sample for this week, per agent: reached calls from the last 7 days not yet reviewed. Pick one per distinct outcome first, then the rest, up to `qaPerAgentWeekly` minus reviews already done. Randomise within those rules. |
| `POST /qa` | Supervisor | `{ interactionId, scores, criticalFail, comments }`. Validate with `qaProblems`; the server computes `total` with `qaTotal`. 403 on your own call. 409 if the call was already reviewed. 403 for another station's call (manager). |
| `POST /qa/{id}/acknowledge` | The agent reviewed | Only from `SUBMITTED`. |
| `POST /qa/{id}/dispute` | The agent reviewed | `{ note }`, which is required. Only from `SUBMITTED`. |
| `POST /qa/{id}/decide` | A **different** supervisor | `{ outcome: UPHELD \| REVISED, note, scores?, criticalFail? }`. The original reviewer gets 403. `REVISED` validates the new scores and recalculates `total`. |

The QA form (`QA_FORM`) follows the call-centre scorecard in SOP Volume 9 Appendix E, at the level of a single call:

| Item | Weight | |
|---|---|---|
| Identity check | 10 | Critical |
| Accuracy | 25 | Critical |
| Resolution | 20 | |
| Professionalism | 15 | |
| Record accuracy | 15 | |
| Escalation | 10 | |
| Call control | 5 | |

The pass mark is 80. A critical failure scores 0.

QA averages should feed the call-centre agent's HR performance review (People spec, scorecards). Expose them per agent per period, or let the People backend read them.

### 4.7 Knowledge base and templates

| Method and path | Who | Notes |
|---|---|---|
| `GET /articles?q&kind` | All | Ranked search, as in `searchArticles`: title words count more. |
| `POST /articles`, `PUT /articles/{id}` | Supervisor | Title and body required. `forKinds` only for scripts. |
| `DELETE /articles/{id}` | Supervisor | |
| `GET /templates` | All | |
| `POST /templates`, `PUT /templates/{id}` | Supervisor | Validate with `templateProblems`: unknown `{{fields}}` are rejected. |
| `DELETE /templates/{id}` | Supervisor | Refuse to delete a template the system sends: `tpl-missed`, `tpl-confirm`, `tpl-pickup`, `tpl-location`, `tpl-storage`, `tpl-ticket`, `tpl-csat`. Edit those instead. |

Template fields: `customerName` (first name), `parcelId`, `stationName`, `stationPhone`, `trackingLink`, `locationLink`, `amount`, `date`, `agentName`, `ticketRef`. Fill them on the server for system messages. The frontend fills them for messages agents send.

**Seed** the scripts, answers, policies and templates from the sample backend. They are written for M&M's operation and can be edited in the app.

---

## 5. Where queue work comes from (jobs)

The queue is filled by events and a scheduled job. Never create a second open task of the same kind for the same parcel.

| Kind | Created when | `dueAt` |
|---|---|---|
| `FAILED_DELIVERY` | The rider marks a delivery failed or returned (existing rider endpoint). Copy the rider's reason. | Now |
| `PRE_DELIVERY` | A parcel is registered and `hasCalled` is false. Replaces the classic pre-delivery list. | Created |
| `ADDRESS_FIX` | A home-delivery parcel has no pin (`receiverLatitude` null) once called, or a location link was sent 4 h ago and no pin arrived. | Created |
| `STORAGE_REMINDER` | A pickup parcel has been on the shelf `storageReminderDays` days, or the day after a "will collect by" date. | That day |
| `FOLLOW_UP` | A parcel is delivered. Always for pay-on-delivery; otherwise for `followUpSharePct` % chosen at random. | Delivered + 2 h |
| `CALLBACK` | An outcome or a manual task. | Requested time |
| `TICKET` | A ticket is opened or reopened without a first response yet. | First-response deadline |

Close tasks automatically when the reason goes away:
- the parcel is collected or delivered (close `PRE_DELIVERY`, `ADDRESS_FIX` and `STORAGE_REMINDER`),
- a pin arrives (close `ADDRESS_FIX`),
- the ticket gets a first response or is resolved (close `TICKET`).

**Scheduled jobs** (every 5 minutes is enough):
1. Create `STORAGE_REMINDER` and `FOLLOW_UP` tasks as above.
2. Ticket deadlines:
   - When a ticket reaches `AT_RISK` (75 % of its time, from `slaState`), notify the owner.
   - When it is `BREACHED`, notify the supervisor.
   - When an urgent ticket misses its first response, notify the station manager.
3. Close tickets `REOPEN_DAYS` (7) after resolution (`RESOLVED` → `CLOSED`).
4. Expire claims older than `claimMinutes`. Agents left `ON_CALL` for over an hour return to `AVAILABLE`.
5. **CSAT replies:** the SMS provider's inbound webhook receives "1"–"5" replies. Match the sender's phone to the latest resolved ticket that sent `tpl-csat` in the last 7 days, and call the CSAT logic.

---

## 6. Customer messages

The system sends these SMS. The text is in the template, so the client can edit it:

| Template | When |
|---|---|
| `tpl-missed` | After the first unanswered call (if `smsOnFirstMiss` is on). |
| `tpl-confirm` | After `CONFIRMED_HOME` or `RESCHEDULED`. |
| `tpl-pickup` | After `CHOSE_PICKUP`. |
| `tpl-location` | Asks for a pin. |
| `tpl-storage` | Uncollected reminder. Also used by the job when no call is possible. |
| `tpl-ticket` | Ticket opened, with its ref. |
| `tpl-csat` | Ticket resolved: "Reply 1–5". |

Use the SMS provider and sender ID already used by `/admin/sms`. Log every message as an interaction.

---

## 7. Privacy and data protection

Ghana's Data Protection Act, 2012 (Act 843) applies:

1. **Identity check before parcel details.** The scripts and the QA form require the agent to confirm who they're speaking to. Lookup results contain personal data, so log every `GET /customers/{phone}` with the user and time.
2. **Need to know.** Managers see only their station. Agents see what they need for the call.
3. **Call recording.** This applies only once a provider records calls. Act 843 is not clear on recording consent. Play or read `recordingNotice` at the start of recorded calls, give a way to opt out, keep recordings for a fixed period (we suggest 90 days unless a ticket needs them), and **get Ghanaian legal advice before switching recording on**.
4. **Retention.** Keep interactions and tickets as long as parcel records. Delete or anonymise them under the same rules.
5. **Number masking** (customer and rider talking without seeing each other's numbers) isn't offered by Ghana-based providers we found. It would need an international provider (see section 9).

---

## 8. Concurrency and integrity

- **`POST /queue/next` and `claim` must be atomic.** Two agents pressing "Next call" together must never get the same customer. Use a conditional update (`UPDATE … SET claimed_by = :me WHERE id = :id AND (claimed_by IS NULL OR claimed_by = :me OR claimed_at < now() - claimMinutes)`) or `SELECT … FOR UPDATE SKIP LOCKED`.
- An attempt on a task claimed by someone else (with a valid claim) returns 409.
- Task and ticket changes in one outcome happen in **one transaction**. SMS sending happens after commit; queue it if the provider is down.
- Ticket refs come from a sequence.
- Interactions are append-only. Notes can't be edited or deleted.

---

## 9. Adding a phone provider later

Today the agent taps a `tel:` link and records the outcome. That gives the reach rate, outcomes and handle time (from the agent's timer), but no recordings and no automatic call logging.

When the client is ready, add a provider behind the same screens:

| Provider | What it offers (Ghana) | Notes |
|---|---|---|
| **Africa's Talking** (Voice) | Local numbers, outbound and inbound, queues, IVR, recording, call-status webhooks. | African provider with local billing. Good first choice. |
| **Twilio** | Ghana numbers (about **$27/month** each); calls about **$0.1355/min** outbound to mobiles; recording about $0.0025/min. Voice SDK for calling from the browser. | Most complete API. Prices are in USD. |
| **Arkesel** | Voice broadcast (recorded messages) and SMS. | Useful for mass reminders, not agent calls. |
| **Hubtel / mNotify** | SMS and payments; telephony through partners. | Check what's current with them. |

How to add a provider:

1. **Click-to-call.**
   - Add `POST /tasks/{id}/dial { phone }`, which asks the provider to ring the agent's phone (or browser) and then the customer.
   - Return `{ providerCallId }`. The frontend already starts its timer on dial.
   - Keep the `tel:` link as a fallback.
2. **Call webhook.**
   - On answer, completion or no answer, update the interaction with the real `startedAt`/`endedAt`, `reached`, `providerCallId`, and `recordingUrl` when available.
   - The agent still chooses the outcome.
   - A webhook "no answer" can pre-fill `NO_ANSWER`.
3. **Inbound.**
   - The provider calls a webhook on an incoming call.
   - Look up the number (`/customers/{phone}`) and push "incoming call" to an available agent: WebSocket or polling of `/agents/me`.
   - The frontend's Inbound button takes the number today, so adding a push is the only change.
4. **Recordings.** Show recordings in QA instead of side-by-side listening. Follow section 7 first.
5. **Phone numbers.** Store numbers per station in settings. Use the station's number as caller ID so customers recognise it.

---

## 10. WhatsApp (optional)

- Use the WhatsApp Business Platform through a provider (Twilio, Infobip) or Meta directly.
- Meta charges **per delivered template message**.
- Utility messages (delivery updates) are **free inside the 24-hour customer-service window** after the customer writes in.
- Templates used outside the window must be **approved by Meta** first. Mark which of our templates have been approved and send only those outside the window.
- Inbound WhatsApp messages can open or update tickets the same way inbound SMS do.

---

## 11. Why these features (research summary)

- **Failed deliveries cause most contact** and cost a second trip. The queue puts them first, the script aims to recover the delivery on the same call, and the report counts deliveries recovered.
- **Proactive contact cuts failures and "where is my parcel" calls.** Vendors report up to 25 % fewer failed deliveries from calling or texting before dispatch. Hence the pre-delivery, missing-pin and uncollected work types and the location link.
- **Agents need the parcel in front of them.** The workspace shows the parcel, its history, the rider and the charges, so agents don't ask the customer to repeat themselves.
- **Complaints need owners and deadlines.** Hence first-response and resolution deadlines by priority, escalation, and closure only after the customer is told (with CSAT afterwards).
- **Quality needs regular, fair sampling.** Hence a weekly random sample per agent across outcomes, and a dispute decided by a second supervisor.

Sources:
- Twilio Ghana voice pricing — https://www.twilio.com/en-us/voice/pricing/gh
- Africa's Talking Voice API — https://learn.microsoft.com/en-us/connectors/africastalkingvoice
- Arkesel voice — https://arkesel.com/voice-sms/
- Meta WhatsApp pricing — https://developers.facebook.com/docs/whatsapp/pricing
- Ghana WhatsApp business charges — https://yen.com.gh/business-economy/310749-whatsapp-charge-ghanaian-businesses-message-october-1/
- Data protection in Ghana (DLA Piper) — https://www.dlapiperdataprotection.com/?t=law&c=GH
- Number masking (Infobip, Sinch) — https://www.infobip.com/ar/voice/number-masking, https://sinch.com/voice/number-masking/
- Logistics customer experience (Infobip) — https://www.infobip.com/blog/logistics-customer-experience
- Reducing "where is my order" contacts (AfterShip) — https://www.aftership.com/blog/delivery-analytics-reduce-wismo

Prices change. Check them with the provider before committing.

---

## 12. Build order

1. Settings, agents, tasks, interactions and the queue with atomic claim (sections 2, 4.1–4.2, 8).
2. Outcomes and their effects (section 3), plus `PRE_DELIVERY` and `FAILED_DELIVERY` task creation. **This alone replaces the classic call screens.** Switch on `VITE_CONTACT_CENTRE`.
3. Customer view, lookup, inbound calls and messages (section 4.3), plus the system SMS (section 6).
4. Tickets and their jobs (sections 4.4, 5).
5. Board and reports (section 4.5).
6. QA, knowledge base and templates (sections 4.6–4.7).
7. Later: phone provider (section 9) and WhatsApp (section 10).

To check your server against the frontend, point the app at it and use the workspace, complaints, board and quality pages as each role. Also run the same scenarios as `src/mocks/contactMock.test.ts` against your endpoints.
