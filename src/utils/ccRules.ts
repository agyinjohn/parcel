/**
 * Contact centre rules: the work queue and its priorities, call outcomes ("dispositions") and what each one
 * triggers, retry and calling-hours rules, complaint tickets with SLAs, the QA call form (Vol. 9 Appendix E)
 * and message templates. Shared by the screens, the sample backend and the backend spec
 * (docs/CONTACT_CENTRE_BACKEND_SPEC.md), so the rules are the same everywhere.
 */

export const MIN_MS = 60_000;
export const HOUR_MS = 60 * MIN_MS;
export const DAY_MS = 24 * HOUR_MS;

// ── Work items (the unified queue) ────────────────────────────────
export type TaskKind = "FAILED_DELIVERY" | "TICKET" | "CALLBACK" | "ADDRESS_FIX" | "PRE_DELIVERY" | "STORAGE_REMINDER" | "FOLLOW_UP";
export const TASK_KIND_LABEL: Record<TaskKind, string> = {
    FAILED_DELIVERY: "Failed delivery",
    TICKET: "Complaint",
    CALLBACK: "Callback",
    ADDRESS_FIX: "No delivery pin",
    PRE_DELIVERY: "Before delivery",
    STORAGE_REMINDER: "Uncollected",
    FOLLOW_UP: "After delivery",
};
export const TASK_KIND_HINT: Record<TaskKind, string> = {
    FAILED_DELIVERY: "The rider couldn't deliver. Find out why and agree a new attempt or pickup.",
    TICKET: "A complaint is waiting for a response.",
    CALLBACK: "The customer asked us to call back at this time.",
    ADDRESS_FIX: "Home delivery without a pinned location. Get a landmark or send the location link.",
    PRE_DELIVERY: "Confirm home delivery or station pickup before dispatch.",
    STORAGE_REMINDER: "Waiting at the station for days. Remind them before storage charges grow.",
    FOLLOW_UP: "Check the parcel arrived safely and the customer is happy.",
};
/** Base priority of each kind of work; the queue adds urgency on top. */
export const KIND_WEIGHT: Record<TaskKind, number> = {
    FAILED_DELIVERY: 80, TICKET: 70, CALLBACK: 65, ADDRESS_FIX: 55, PRE_DELIVERY: 50, STORAGE_REMINDER: 35, FOLLOW_UP: 25,
};
export type TaskStatus = "OPEN" | "DONE" | "CANCELLED";

export interface CcTask {
    id: string;
    kind: TaskKind;
    status: TaskStatus;
    parcelId?: string | null;
    ticketId?: string | null;
    customerName: string;
    phone: string;
    altPhone?: string | null;
    officeId: string;
    officeName?: string;
    reason: string;
    createdAt: number;
    /** When it should be done: callback time, ticket first-response deadline, or creation time. */
    dueAt: number;
    /** Not before this time (retries and quiet hours). */
    notBefore?: number | null;
    attempts: number;
    lastAttemptAt?: number | null;
    lastDisposition?: DispositionCode | null;
    claimedById?: string | null;
    claimedByName?: string | null;
    claimedAt?: number | null;
    /** Cash to collect on delivery (pay-on-delivery item cost). Raises priority. */
    codAmount?: number | null;
    ticketPriority?: TicketPriority | null;
    doneAt?: number | null;
    doneByName?: string | null;
}

export interface Priority { score: number; reasons: string[] }

/** Queue order: kind, then lateness, cash at stake, ticket priority and retries. Higher first. */
export const taskPriority = (t: Pick<CcTask, "kind" | "dueAt" | "attempts" | "codAmount" | "ticketPriority" | "createdAt">, now: number): Priority => {
    let score = KIND_WEIGHT[t.kind];
    const reasons: string[] = [];
    if (t.kind === "TICKET" && t.ticketPriority) {
        const bump = { URGENT: 30, HIGH: 15, NORMAL: 0, LOW: -10 }[t.ticketPriority];
        score += bump;
        if (bump > 0) reasons.push(`${TICKET_PRIORITY_LABEL[t.ticketPriority]} complaint`);
    }
    const lateMin = (now - t.dueAt) / MIN_MS;
    if (lateMin > 0 && t.kind !== "PRE_DELIVERY" && t.kind !== "FOLLOW_UP") {
        score += Math.min(25, Math.round(lateMin / 10));
        if (lateMin >= 15) reasons.push(`${fmtDuration(lateMin * MIN_MS)} overdue`);
    } else if (t.kind === "PRE_DELIVERY" || t.kind === "FOLLOW_UP") {
        const ageH = (now - t.createdAt) / HOUR_MS;
        score += Math.min(15, Math.floor(ageH / 4));
        if (ageH >= 24) reasons.push(`waiting ${fmtDuration(now - t.createdAt)}`);
    }
    if (t.codAmount && t.codAmount > 0) {
        score += t.codAmount >= 500 ? 10 : 5;
        reasons.push(`GHS ${t.codAmount} to collect`);
    }
    if (t.attempts > 0) reasons.push(`attempt ${t.attempts + 1}`);
    return { score, reasons };
};

export const fmtDuration = (ms: number) => {
    const m = Math.round(ms / MIN_MS);
    if (m < 60) return `${m} min`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h`;
    return `${Math.round(h / 24)} days`;
};

/** Ready to call now: open, not waiting for a retry, inside calling hours, and not held by another agent. */
export const isWorkable = (t: Pick<CcTask, "status" | "notBefore" | "claimedById" | "claimedAt">, now: number, me: string, s: Pick<CcSettings, "callingHours" | "claimMinutes">) => {
    if (t.status !== "OPEN") return false;
    if (t.notBefore && t.notBefore > now) return false;
    if (!withinCallingHours(now, s.callingHours)) return false;
    if (t.claimedById && t.claimedById !== me && t.claimedAt && now - t.claimedAt < s.claimMinutes * MIN_MS) return false;
    return true;
};

const hm = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
/** Calling hours in Africa/Accra (UTC+0, no daylight saving). */
export const withinCallingHours = (now: number, hours: { start: string; end: string }) => {
    const d = new Date(now);
    const min = d.getUTCHours() * 60 + d.getUTCMinutes();
    return min >= hm(hours.start) && min < hm(hours.end);
};
/** The next moment inside calling hours, at or after `t`. */
export const nextCallingTime = (t: number, hours: { start: string; end: string }) => {
    if (withinCallingHours(t, hours)) return t;
    const d = new Date(t);
    const min = d.getUTCHours() * 60 + d.getUTCMinutes();
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0)).getTime() + hm(hours.start) * MIN_MS;
    return min < hm(hours.start) ? start : start + DAY_MS;
};

// ── Dispositions: the outcome of a contact, and what it triggers ──
export type DispositionCode =
    | "CONFIRMED_HOME" | "CHOSE_PICKUP" | "RESCHEDULED" | "ADDRESS_UPDATED" | "LOCATION_LINK_SENT" | "CALLBACK_REQUESTED"
    | "WILL_COLLECT" | "REFUSED" | "WRONG_NUMBER"
    | "NO_ANSWER" | "BUSY" | "SWITCHED_OFF"
    | "CONFIRMED_RECEIVED" | "NOT_RECEIVED" | "COMPLAINT"
    | "TICKET_UPDATE" | "TICKET_RESOLVED"
    | "ENQUIRY_ANSWERED";

export type DispositionField = "deliveryDate" | "address" | "landmark" | "callbackAt" | "collectBy" | "reason" | "correctPhone" | "complaint";

export interface DispositionDef {
    code: DispositionCode;
    label: string;
    reached: boolean;
    /** Which kinds of work offer this outcome. */
    kinds: (TaskKind | "INBOUND")[];
    /** Fields the agent must fill in. */
    needs: DispositionField[];
    /** What happens next, shown to the agent before saving. */
    effect: string;
}

const ALL: (TaskKind | "INBOUND")[] = ["FAILED_DELIVERY", "TICKET", "CALLBACK", "ADDRESS_FIX", "PRE_DELIVERY", "STORAGE_REMINDER", "FOLLOW_UP", "INBOUND"];
const DELIVERY: (TaskKind | "INBOUND")[] = ["FAILED_DELIVERY", "CALLBACK", "ADDRESS_FIX", "PRE_DELIVERY", "INBOUND"];

export const DISPOSITIONS: DispositionDef[] = [
    { code: "CONFIRMED_HOME", label: "Confirmed home delivery", reached: true, kinds: DELIVERY, needs: ["deliveryDate"], effect: "Parcel is marked called and ready to dispatch on the agreed date. The customer gets an SMS confirmation." },
    { code: "CHOSE_PICKUP", label: "Will pick up at the station", reached: true, kinds: [...DELIVERY, "STORAGE_REMINDER"], needs: [], effect: "Switched to station pickup (no delivery fee). SMS with the station address and opening hours." },
    { code: "RESCHEDULED", label: "Delivery on another day", reached: true, kinds: DELIVERY, needs: ["deliveryDate"], effect: "Held until the new date; dispatch sees the date. SMS confirmation." },
    { code: "ADDRESS_UPDATED", label: "Address or landmark updated", reached: true, kinds: DELIVERY, needs: ["address", "landmark", "deliveryDate"], effect: "New address saved to the parcel for dispatch. A pin is still needed for route planning: send the location link if they can." },
    { code: "LOCATION_LINK_SENT", label: "Sent the location link", reached: true, kinds: ["ADDRESS_FIX", "PRE_DELIVERY", "FAILED_DELIVERY", "INBOUND"], needs: [], effect: "SMS with the share-my-location link. A follow-up is queued if no pin arrives within 4 hours." },
    { code: "CALLBACK_REQUESTED", label: "Asked us to call back", reached: true, kinds: ALL, needs: ["callbackAt"], effect: "A callback is queued for that time (inside calling hours)." },
    { code: "WILL_COLLECT", label: "Will collect by a date", reached: true, kinds: ["STORAGE_REMINDER"], needs: ["collectBy"], effect: "A reminder is queued for the day after that date if it's still uncollected." },
    { code: "REFUSED", label: "Refuses the parcel", reached: true, kinds: [...DELIVERY, "STORAGE_REMINDER"], needs: ["reason"], effect: "Station is told to start return to sender. A ticket is opened to contact the sender." },
    { code: "WRONG_NUMBER", label: "Wrong number", reached: false, kinds: ALL, needs: ["reason"], effect: "Tries the alternative number if there is one; otherwise a ticket asks the station to get the right number from the sender." },
    { code: "NO_ANSWER", label: "No answer", reached: false, kinds: ALL, needs: [], effect: "Retries automatically; after the first miss the customer gets an SMS asking them to call back." },
    { code: "BUSY", label: "Busy / rejected", reached: false, kinds: ALL, needs: [], effect: "Retries automatically." },
    { code: "SWITCHED_OFF", label: "Switched off / not reachable", reached: false, kinds: ALL, needs: [], effect: "Retries automatically; SMS sent so they see it when the phone is back on." },
    { code: "CONFIRMED_RECEIVED", label: "Confirmed received, all fine", reached: true, kinds: ["FOLLOW_UP", "INBOUND"], needs: [], effect: "Delivery confirmed by the customer." },
    { code: "NOT_RECEIVED", label: "Says they did NOT receive it", reached: true, kinds: ["FOLLOW_UP", "INBOUND", "FAILED_DELIVERY"], needs: ["complaint"], effect: "Urgent ticket: the parcel is recorded as delivered. Escalated to the station manager the same day." },
    { code: "COMPLAINT", label: "Has a complaint", reached: true, kinds: ALL, needs: ["complaint"], effect: "Opens a complaint ticket linked to this parcel. Delivery work (confirming, rescheduling) stays in the queue; other work is finished." },
    { code: "TICKET_UPDATE", label: "Updated the customer", reached: true, kinds: ["TICKET"], needs: ["reason"], effect: "Note added to the ticket; first response recorded." },
    { code: "TICKET_RESOLVED", label: "Resolved with the customer", reached: true, kinds: ["TICKET"], needs: ["reason"], effect: "Goes to the ticket to record how it was resolved." },
    { code: "ENQUIRY_ANSWERED", label: "Question answered", reached: true, kinds: ["INBOUND", "PRE_DELIVERY", "STORAGE_REMINDER", "FOLLOW_UP", "CALLBACK"], needs: [], effect: "Logged; nothing else changes." },
];
export const dispositionDef = (c: DispositionCode) => DISPOSITIONS.find((d) => d.code === c)!;
export const dispositionsFor = (kind: TaskKind | "INBOUND") => DISPOSITIONS.filter((d) => d.kinds.includes(kind));
export const FIELD_LABEL: Record<DispositionField, string> = {
    deliveryDate: "Delivery date", address: "Address", landmark: "Landmark / directions", callbackAt: "Call back at", collectBy: "Will collect by",
    reason: "Note", correctPhone: "Correct number", complaint: "What's the complaint?",
};

export interface DispositionInput {
    code?: DispositionCode;
    fields?: Partial<Record<DispositionField, string>>;
    notes?: string;
    complaintCategory?: TicketCategory;
}

/** What's missing or wrong before an outcome can be saved. */
export const dispositionProblems = (kind: TaskKind | "INBOUND", d: DispositionInput, now: number, s: Pick<CcSettings, "callingHours">): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!d.code) { e.code = "Choose the outcome"; return e; }
    const def = dispositionDef(d.code);
    if (!def.kinds.includes(kind)) e.code = "That outcome doesn't fit this kind of call";
    const f = d.fields ?? {};
    for (const k of def.needs) if (!String(f[k] ?? "").trim()) e[k] = `Enter the ${FIELD_LABEL[k].toLowerCase()}`;
    const today = new Date(now).toISOString().slice(0, 10);
    if (f.deliveryDate && f.deliveryDate < today) e.deliveryDate = "The date can't be in the past";
    if (f.collectBy && f.collectBy < today) e.collectBy = "The date can't be in the past";
    if (f.callbackAt) {
        const t = Date.parse(f.callbackAt);
        if (Number.isNaN(t) || t < now - 5 * MIN_MS) e.callbackAt = "Choose a time in the future";
        else if (!withinCallingHours(t, s.callingHours)) e.callbackAt = `Outside calling hours (${s.callingHours.start}–${s.callingHours.end})`;
    }
    if (f.correctPhone && !/^0\d{9}$/.test(f.correctPhone.replace(/\s/g, ""))) e.correctPhone = "Enter a 10-digit number starting with 0";
    if (d.code === "COMPLAINT" && !d.complaintCategory) e.complaintCategory = "Choose the complaint type";
    return e;
};

/** After an unreached attempt: when to try again, or null when attempts are used up. */
export const nextRetry = (attemptsSoFar: number, now: number, s: Pick<CcSettings, "retryMinutes" | "callingHours">): number | null => {
    const gap = s.retryMinutes[attemptsSoFar - 1];
    if (gap == null) return null;
    return nextCallingTime(now + gap * MIN_MS, s.callingHours);
};

// ── Tickets (complaints and cases) ────────────────────────────────
export type TicketCategory = "DELAY" | "NOT_RECEIVED" | "DAMAGED" | "MISSING_ITEM" | "RIDER_CONDUCT" | "PAYMENT" | "WRONG_ADDRESS" | "RETURN" | "STATION_SERVICE" | "OTHER";
export const TICKET_CATEGORY_LABEL: Record<TicketCategory, string> = {
    DELAY: "Late delivery", NOT_RECEIVED: "Marked delivered, not received", DAMAGED: "Damaged parcel", MISSING_ITEM: "Item missing or wrong",
    RIDER_CONDUCT: "Rider conduct", PAYMENT: "Payment / charges", WRONG_ADDRESS: "Wrong address / number", RETURN: "Return to sender",
    STATION_SERVICE: "Station service", OTHER: "Other",
};
/** Default priority by category; agents can raise it. */
export const CATEGORY_PRIORITY: Record<TicketCategory, TicketPriority> = {
    DELAY: "NORMAL", NOT_RECEIVED: "URGENT", DAMAGED: "HIGH", MISSING_ITEM: "HIGH", RIDER_CONDUCT: "HIGH", PAYMENT: "HIGH",
    WRONG_ADDRESS: "NORMAL", RETURN: "NORMAL", STATION_SERVICE: "NORMAL", OTHER: "LOW",
};
/** Categories that go to the station manager straight away (they need someone at the station to act). */
export const STATION_CATEGORIES: TicketCategory[] = ["NOT_RECEIVED", "DAMAGED", "MISSING_ITEM", "RIDER_CONDUCT", "RETURN", "WRONG_ADDRESS"];
export type TicketPriority = "URGENT" | "HIGH" | "NORMAL" | "LOW";
export const TICKET_PRIORITY_LABEL: Record<TicketPriority, string> = { URGENT: "Urgent", HIGH: "High", NORMAL: "Normal", LOW: "Low" };
export type TicketStatus = "OPEN" | "WAITING_CUSTOMER" | "WAITING_STATION" | "ESCALATED" | "RESOLVED" | "CLOSED";
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
    OPEN: "Open", WAITING_CUSTOMER: "Waiting for customer", WAITING_STATION: "Waiting for station", ESCALATED: "Escalated to HQ", RESOLVED: "Resolved", CLOSED: "Closed",
};
export type ResolutionCode = "DELIVERED" | "REDELIVERED" | "REFUNDED" | "COMPENSATED" | "EXPLAINED" | "RETURNED_TO_SENDER" | "STAFF_ACTION" | "NO_FAULT_FOUND" | "DUPLICATE";
export const RESOLUTION_LABEL: Record<ResolutionCode, string> = {
    DELIVERED: "Parcel found and delivered", REDELIVERED: "Re-delivered", REFUNDED: "Charges refunded", COMPENSATED: "Compensation paid",
    EXPLAINED: "Explained, customer satisfied", RETURNED_TO_SENDER: "Returned to sender", STAFF_ACTION: "Staff action taken", NO_FAULT_FOUND: "Investigated, no fault found", DUPLICATE: "Duplicate ticket",
};

export interface TicketNote { at: number; byName?: string; text: string; internal: boolean }
export interface Ticket {
    id: string;
    ref: string;
    category: TicketCategory;
    priority: TicketPriority;
    status: TicketStatus;
    summary: string;
    parcelId?: string | null;
    customerName: string;
    phone: string;
    channel: "CALL" | "INBOUND_CALL" | "SMS" | "WHATSAPP" | "STATION" | "SOCIAL";
    officeId: string;
    officeName?: string;
    assignedToId?: string | null;
    assignedToName?: string | null;
    openedAt: number;
    openedByName?: string;
    firstResponseDueAt: number;
    firstResponseAt?: number | null;
    resolveDueAt: number;
    escalatedTo?: "STATION" | "HQ" | null;
    escalationReason?: string | null;
    resolvedAt?: number | null;
    resolutionCode?: ResolutionCode | null;
    resolutionNote?: string | null;
    compensationAmount?: number | null;
    compensationApprovedByName?: string | null;
    reopenedCount: number;
    csat?: { score: number; comment?: string | null; at: number } | null;
    notes: TicketNote[];
}

export interface SlaTarget { firstResponseMinutes: number; resolveHours: number }

export const ticketDeadlines = (priority: TicketPriority, openedAt: number, s: Pick<CcSettings, "sla">) => ({
    firstResponseDueAt: openedAt + s.sla[priority].firstResponseMinutes * MIN_MS,
    resolveDueAt: openedAt + s.sla[priority].resolveHours * HOUR_MS,
});

export type SlaState = "MET" | "OK" | "AT_RISK" | "BREACHED";
/** Resolution clock: at risk when 75% of the time is used. */
export const slaState = (t: Pick<Ticket, "openedAt" | "resolveDueAt" | "resolvedAt" | "status">, now: number): SlaState => {
    if (t.resolvedAt) return t.resolvedAt <= t.resolveDueAt ? "MET" : "BREACHED";
    if (now > t.resolveDueAt) return "BREACHED";
    return (now - t.openedAt) / (t.resolveDueAt - t.openedAt) >= 0.75 ? "AT_RISK" : "OK";
};
export const firstResponseState = (t: Pick<Ticket, "firstResponseAt" | "firstResponseDueAt">, now: number): SlaState =>
    t.firstResponseAt ? (t.firstResponseAt <= t.firstResponseDueAt ? "MET" : "BREACHED") : now > t.firstResponseDueAt ? "BREACHED" : "OK";

export const ticketProblems = (t: Partial<Pick<Ticket, "category" | "summary" | "phone" | "customerName" | "priority">>): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!t.category) e.category = "Choose the complaint type";
    if (!t.summary?.trim() || t.summary.trim().length < 10) e.summary = "Describe the complaint in the customer's words (at least a sentence)";
    if (!/^0\d{9}$/.test((t.phone ?? "").replace(/\s/g, ""))) e.phone = "Enter a 10-digit number starting with 0";
    if (!t.customerName?.trim()) e.customerName = "Enter the customer's name";
    return e;
};

/** Rules for resolving a ticket. */
export const resolveProblems = (
    t: Pick<Ticket, "category" | "notes" | "firstResponseAt">,
    r: { code?: ResolutionCode; note?: string; compensationAmount?: number | null },
    o: { isSupervisor: boolean; contactedCustomer: boolean },
): string[] => {
    const p: string[] = [];
    if (!r.code) p.push("Choose how it was resolved");
    if (!r.note?.trim()) p.push("Say what was done, so anyone reading later understands");
    if (r.code !== "DUPLICATE" && !o.contactedCustomer) p.push("Contact the customer first (a call or message on this ticket) and tell them the outcome");
    if ((r.code === "COMPENSATED" || r.code === "REFUNDED") && !(Number(r.compensationAmount) > 0)) p.push("Enter the amount");
    if ((r.code === "COMPENSATED" || r.code === "REFUNDED") && !o.isSupervisor) p.push("Refunds and compensation need a supervisor (branch manager or HQ)");
    if ((t.category === "NOT_RECEIVED" || t.category === "MISSING_ITEM") && r.code === "NO_FAULT_FOUND" && !t.notes.some((n) => n.internal && /pod|photo|signature|gps|rider/i.test(n.text)))
        p.push("For a not-received or missing-item claim, record the evidence checked (proof of delivery, photo, GPS or rider statement) in an internal note first");
    return p;
};

/** After this long resolved, a ticket closes and can no longer be reopened by the customer. */
export const REOPEN_DAYS = 7;

// ── Agent status ──────────────────────────────────────────────────
export type AgentStatus = "AVAILABLE" | "ON_CALL" | "WRAP_UP" | "BREAK" | "OFFLINE";
export const AGENT_STATUS_LABEL: Record<AgentStatus, string> = { AVAILABLE: "Available", ON_CALL: "On a call", WRAP_UP: "Wrap-up", BREAK: "On break", OFFLINE: "Offline" };

// ── QA call reviews (Vol. 9 Appendix E, at call level) ───────────
export interface QaItem { key: string; label: string; weight: number; guide: string; critical?: boolean }
/** One call, scored out of 100. The headings follow the Appendix E call-centre scorecard. */
export const QA_FORM: QaItem[] = [
    { key: "verify", label: "Greeting and identity check", weight: 10, guide: "Named the company and themselves; confirmed who they were speaking to before discussing the parcel.", critical: true },
    { key: "accuracy", label: "Accuracy of information", weight: 25, guide: "Status, charges, dates and station details were correct. No promises the operation can't keep.", critical: true },
    { key: "resolution", label: "Issue resolution / next step", weight: 20, guide: "The customer's need was met, or a clear next step with a time was agreed." },
    { key: "professional", label: "Professionalism and empathy", weight: 15, guide: "Polite, patient, listened, used the customer's name, no blaming colleagues." },
    { key: "record", label: "Record and outcome accuracy", weight: 15, guide: "Outcome code matches what happened; notes are clear; address/date fields filled correctly." },
    { key: "escalation", label: "Escalation discipline", weight: 10, guide: "Raised a ticket or escalated when needed; didn't escalate what they could fix." },
    { key: "efficiency", label: "Call control", weight: 5, guide: "Kept the call focused; no long silences or unnecessary holds." },
];
export const QA_PASS = 80;
export type QaStatus = "SUBMITTED" | "ACKNOWLEDGED" | "DISPUTED" | "UPHELD" | "REVISED";
export const QA_STATUS_LABEL: Record<QaStatus, string> = { SUBMITTED: "Waiting for agent", ACKNOWLEDGED: "Acknowledged", DISPUTED: "Disputed", UPHELD: "Dispute: score upheld", REVISED: "Dispute: score revised" };
export interface QaReview {
    id: string;
    interactionId: string;
    agentId: string;
    agentName: string;
    officeId?: string;
    reviewerName?: string;
    at: number;
    scores: { key: string; score: number; note?: string }[];
    criticalFail: boolean;
    total: number;
    comments: string;
    status: QaStatus;
    agentComment?: string | null;
    disputeNote?: string | null;
    decisionNote?: string | null;
    decidedByName?: string | null;
}
/** Total out of 100. A critical failure (e.g. disclosed parcel details without checking identity) scores 0. */
export const qaTotal = (scores: { key: string; score: number }[], criticalFail: boolean) =>
    criticalFail ? 0 : QA_FORM.reduce((t, i) => t + Math.max(0, Math.min(i.weight, scores.find((s) => s.key === i.key)?.score ?? 0)), 0);
export const qaProblems = (r: { scores: { key: string; score: number; note?: string }[]; criticalFail: boolean; comments: string }): string[] => {
    const p: string[] = [];
    for (const i of QA_FORM) {
        const s = r.scores.find((x) => x.key === i.key);
        if (s == null || Number.isNaN(s.score)) p.push(`Score "${i.label}"`);
        else if (s.score < 0 || s.score > i.weight) p.push(`"${i.label}" is out of ${i.weight}`);
        else if (s.score < i.weight * 0.6 && !s.note?.trim()) p.push(`Say what went wrong on "${i.label}" (low score)`);
    }
    if (!r.comments.trim()) p.push("Add coaching comments: what to keep doing and what to change");
    if (r.criticalFail && !r.comments.trim()) p.push("Explain the critical failure");
    return p;
};

// ── Messages: templates with parcel fields ────────────────────────
export type Channel = "SMS" | "WHATSAPP";
export interface MessageTemplate { id: string; name: string; channel: Channel; body: string; useFor?: (TaskKind | DispositionCode)[] }
export const TEMPLATE_FIELDS = ["customerName", "parcelId", "stationName", "stationPhone", "trackingLink", "locationLink", "amount", "date", "agentName", "ticketRef"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];
export const renderTemplate = (body: string, vars: Partial<Record<TemplateField, string | number | null | undefined>>) =>
    body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => { const v = vars[k as TemplateField]; return v == null || v === "" ? `{{${k}}}` : String(v); });
/** SMS segments (GSM-7 160 / 153 per part; Unicode 70 / 67). */
export const smsSegments = (text: string) => {
    const unicode = /[^\x20-\x7E\n\r£¥èéùìòÇØøÅå€]/.test(text);
    const one = unicode ? 70 : 160;
    const multi = unicode ? 67 : 153;
    return text.length <= one ? 1 : Math.ceil(text.length / multi);
};
export const templateProblems = (t: Partial<MessageTemplate>): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!t.name?.trim()) e.name = "Name the template";
    if (!t.body?.trim()) e.body = "Write the message";
    const unknown = [...(t.body ?? "").matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).filter((k) => !TEMPLATE_FIELDS.includes(k as TemplateField));
    if (unknown.length) e.body = `Unknown field${unknown.length > 1 ? "s" : ""}: ${unknown.map((k) => `{{${k}}}`).join(", ")}`;
    return e;
};
export const unfilledFields = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);

// ── Knowledge base and scripts ────────────────────────────────────
export type ArticleKind = "SCRIPT" | "ANSWER" | "POLICY";
export const ARTICLE_KIND_LABEL: Record<ArticleKind, string> = { SCRIPT: "Call script", ANSWER: "Answer", POLICY: "Policy" };
export interface Article {
    id: string;
    kind: ArticleKind;
    title: string;
    body: string;
    tags: string[];
    /** Scripts: the kinds of work they're shown for. */
    forKinds?: (TaskKind | "INBOUND")[];
    updatedAt: number;
    updatedByName?: string;
}
/** Simple ranked search: title words count more than body words. */
export const searchArticles = (list: Article[], q: string) => {
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return list;
    return list
        .map((a) => {
            const title = a.title.toLowerCase();
            const text = `${a.body} ${a.tags.join(" ")}`.toLowerCase();
            const score = words.reduce((s, w) => s + (title.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0), 0);
            return { a, score };
        })
        .filter((x) => x.score > 0)
        .sort((x, y) => y.score - x.score)
        .map((x) => x.a);
};

// ── Settings ──────────────────────────────────────────────────────
export interface CcSettings {
    callingHours: { start: string; end: string };
    /** Minutes to wait after each unreached attempt; the length is the number of retries. */
    retryMinutes: number[];
    smsOnFirstMiss: boolean;
    /** How long a claimed item stays with an agent before others can take it. */
    claimMinutes: number;
    /** Days on the shelf before an uncollected-parcel reminder. */
    storageReminderDays: number;
    /** Share of delivered parcels that get an after-delivery call (pay-on-delivery always does). */
    followUpSharePct: number;
    sla: Record<TicketPriority, SlaTarget>;
    csatEnabled: boolean;
    /** QA: reviews per agent per week the supervisors aim for. */
    qaPerAgentWeekly: number;
    /** Read out when calls are recorded (once a phone provider is connected). */
    recordingNotice: string;
}
export const DEFAULT_CC_SETTINGS: CcSettings = {
    callingHours: { start: "08:00", end: "19:00" },
    retryMinutes: [30, 120, 1080],
    smsOnFirstMiss: true,
    claimMinutes: 15,
    storageReminderDays: 3,
    followUpSharePct: 30,
    sla: {
        URGENT: { firstResponseMinutes: 30, resolveHours: 24 },
        HIGH: { firstResponseMinutes: 120, resolveHours: 48 },
        NORMAL: { firstResponseMinutes: 240, resolveHours: 72 },
        LOW: { firstResponseMinutes: 1440, resolveHours: 120 },
    },
    csatEnabled: true,
    qaPerAgentWeekly: 3,
    recordingNotice: "This call may be recorded for quality and training.",
};
export const settingsProblems = (s: CcSettings): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!/^\d{2}:\d{2}$/.test(s.callingHours.start) || !/^\d{2}:\d{2}$/.test(s.callingHours.end) || hm(s.callingHours.start) >= hm(s.callingHours.end)) e.callingHours = "Calling hours must start before they end";
    if (!s.retryMinutes.length || s.retryMinutes.some((m) => !(m >= 5))) e.retryMinutes = "Each retry gap must be at least 5 minutes";
    if (s.retryMinutes.length > 6) e.retryMinutes = "At most 6 retries";
    for (const p of Object.keys(s.sla) as TicketPriority[]) {
        const t = s.sla[p];
        if (!(t.firstResponseMinutes > 0) || !(t.resolveHours > 0)) e.sla = "Every SLA needs a response time and a resolution time";
        else if (t.firstResponseMinutes / 60 > t.resolveHours) e.sla = `${TICKET_PRIORITY_LABEL[p]}: first response must be sooner than resolution`;
    }
    if (!(s.followUpSharePct >= 0 && s.followUpSharePct <= 100)) e.followUpSharePct = "Between 0 and 100";
    return e;
};

// ── Interactions and KPIs ─────────────────────────────────────────
export interface Interaction {
    id: string;
    direction: "OUTBOUND" | "INBOUND";
    channel: "CALL" | "SMS" | "WHATSAPP";
    taskId?: string | null;
    taskKind?: TaskKind | "INBOUND" | null;
    ticketId?: string | null;
    parcelId?: string | null;
    phone: string;
    customerName?: string | null;
    officeId?: string;
    agentId: string;
    agentName: string;
    startedAt: number;
    endedAt?: number | null;
    disposition?: DispositionCode | null;
    notes?: string | null;
    messageBody?: string | null;
    reached?: boolean | null;
}

export interface CcKpis {
    contacts: number;
    calls: number;
    reached: number;
    reachRate: number | null;
    avgHandleSec: number | null;
    /** Reached work items finished on the first contact. */
    firstContactResolution: number | null;
    failedRecovered: number;
    failedTotal: number;
    csatAvg: number | null;
    csatCount: number;
    qaAvg: number | null;
}

/** KPIs over a set of interactions. Handle time counts calls only. FCR: of work items reached, share finished on the first contact. */
export const kpisOf = (ix: Interaction[], o: { csat?: number[]; qa?: number[]; failed?: { total: number; recovered: number } } = {}): CcKpis => {
    const calls = ix.filter((i) => i.channel === "CALL");
    const reached = calls.filter((i) => i.reached);
    const timed = calls.filter((i) => i.endedAt && i.endedAt > i.startedAt);
    const byTask = new Map<string, Interaction[]>();
    calls.filter((i) => i.taskId).forEach((i) => byTask.set(i.taskId!, [...(byTask.get(i.taskId!) ?? []), i]));
    const reachedTasks = [...byTask.values()].filter((l) => l.some((i) => i.reached));
    const firstTime = reachedTasks.filter((l) => l.sort((a, b) => a.startedAt - b.startedAt)[0].reached).length;
    const avg = (a: number[]) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
    return {
        contacts: ix.length,
        calls: calls.length,
        reached: reached.length,
        reachRate: calls.length ? reached.length / calls.length : null,
        avgHandleSec: timed.length ? Math.round(timed.reduce((t, i) => t + (i.endedAt! - i.startedAt), 0) / timed.length / 1000) : null,
        firstContactResolution: reachedTasks.length ? firstTime / reachedTasks.length : null,
        failedRecovered: o.failed?.recovered ?? 0,
        failedTotal: o.failed?.total ?? 0,
        csatAvg: avg(o.csat ?? []),
        csatCount: o.csat?.length ?? 0,
        qaAvg: avg(o.qa ?? []),
    };
};

/** Normalise a Ghana number for matching: 0XXXXXXXXX. */
export const normPhone = (p?: string | null) => {
    const d = (p ?? "").replace(/\D/g, "");
    if (d.startsWith("233") && d.length === 12) return `0${d.slice(3)}`;
    return d.length === 9 ? `0${d}` : d;
};
