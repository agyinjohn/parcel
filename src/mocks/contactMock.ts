/**
 * Sample-data answers for the contact centre (docs/CONTACT_CENTRE_BACKEND_SPEC.md), at /api-call-center/contact.
 * Work items are generated from the sample parcels; every rule the backend must enforce is enforced here.
 */
import {
    DAY_MS, DEFAULT_CC_SETTINGS, DISPOSITIONS, HOUR_MS, MIN_MS, QA_FORM, REOPEN_DAYS, STATION_CATEGORIES, CATEGORY_PRIORITY, TICKET_CATEGORY_LABEL, TASK_KIND_LABEL,
    dispositionDef, dispositionProblems, isWorkable, kpisOf, nextRetry, normPhone, qaProblems, qaTotal, renderTemplate, resolveProblems, settingsProblems, slaState,
    taskPriority, templateProblems, ticketDeadlines, ticketProblems, unfilledFields, withinCallingHours, firstResponseState, searchArticles,
    type AgentStatus, type Article, type CcSettings, type CcTask, type DispositionCode, type Interaction, type MessageTemplate, type QaReview, type TaskKind,
    type Ticket, type TicketCategory, type TicketPriority, type TicketStatus, type DispositionInput,
} from "../utils/ccRules";
import type { AgentRow, AttemptResult, Customer360, ParcelSummary, QueueItem } from "../services/contactService";

type Handler = (ctx: { params: URLSearchParams; body: any; match: RegExpMatchArray; config?: any }) => unknown;
type On = (method: string, pattern: RegExp, handler: Handler) => void;

interface Ctx {
    parcels: any[];
    offices: { id: string; name: string; address?: string }[];
    homeOfficeId: string;
}

const fail = (status: number, message: string, data?: Record<string, string>): never => { throw { status, message, data }; };
const fields = (e: Record<string, string>) => { if (Object.keys(e).length) fail(400, "Check the highlighted fields", e); };

/** Deterministic pseudo-random numbers so the sample data is the same on every load. */
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

export const contactState = {
    // Sample mode: calling hours cover the whole day so the demo works at any time of day.
    settings: { ...structuredClone(DEFAULT_CC_SETTINGS), callingHours: { start: "00:00", end: "23:59" } } as CcSettings,
    tasks: [] as CcTask[],
    interactions: [] as Interaction[],
    tickets: [] as Ticket[],
    qa: [] as QaReview[],
    articles: [] as Article[],
    templates: [] as MessageTemplate[],
    agents: [] as { agentId: string; name: string; officeId: string; status: AgentStatus; since: number; currentTaskId?: string | null }[],
};

export const registerContact = (on: On, ctx: Ctx) => {
    const S = contactState;
    const NOW = Date.now();
    let seq = 1000;
    const id = (p: string) => `${p}-${++seq}`;
    let ticketNo = 1040;
    const officeName = (oid?: string) => ctx.offices.find((o) => o.id === oid)?.name ?? "";
    const BASE = "^/api-call-center/contact";

    // ── Who is calling ────────────────────────────────────────────
    S.agents = [
        { agentId: "agent-esi", name: "Esi Addo", officeId: ctx.homeOfficeId, status: "AVAILABLE", since: NOW - 25 * MIN_MS },
        { agentId: "agent-mawuli", name: "Mawuli Boateng", officeId: ctx.offices[2]?.id ?? ctx.homeOfficeId, status: "ON_CALL", since: NOW - 4 * MIN_MS },
        { agentId: "agent-kojo", name: "Kojo Badu", officeId: ctx.homeOfficeId, status: "BREAK", since: NOW - 38 * MIN_MS },
    ];
    const whoFrom = (config: any) => {
        const role = String(config?.headers?.Authorization ?? config?.headers?.get?.("Authorization") ?? "").replace(/^Bearer mock-token-/, "").toUpperCase();
        const isAdmin = role === "ADMIN" || role === "SUPERADMIN";
        const isManager = role === "MANAGER";
        const isAgent = role === "CALLCENTER" || role === "CALLER";
        if (!isAdmin && !isManager && !isAgent) fail(403, "The contact centre is for call-centre staff, branch managers and HQ.");
        const me = isAgent ? S.agents[0] : null;
        return {
            role, isAdmin, isManager, isAgent, isSupervisor: isAdmin || isManager,
            id: me?.agentId ?? (isAdmin ? "user-1" : "user-2"),
            name: me?.name ?? (isAdmin ? "Abena Owusu" : "Kofi Mensah"),
            /** Managers see their own station only. */
            officeScope: isManager ? ctx.homeOfficeId : null as string | null,
        };
    };
    type Who = ReturnType<typeof whoFrom>;
    const inScope = <T extends { officeId?: string }>(list: T[], who: Who, params?: URLSearchParams) => {
        const want = who.officeScope ?? params?.get("officeId") ?? null;
        return want ? list.filter((x) => x.officeId === want) : list;
    };
    const supervisorOnly = (who: Who, what: string) => { if (!who.isSupervisor) fail(403, `Only a supervisor (branch manager or HQ) can ${what}.`); };

    // ── Parcels ───────────────────────────────────────────────────
    const parcel = (pid?: string | null) => (pid ? ctx.parcels.find((p) => p.parcelId === pid) : undefined);
    const codOf = (p: any) => (p?.pod && !p?.delivered ? Number(p.itemCost) || null : null);
    const statusOf = (p: any): [string, string] => {
        if (p.returned) return ["FAILED", "Delivery failed – back at station"];
        if (p.delivered && p.pickedUp) return ["COLLECTED", "Collected at station"];
        if (p.delivered) return ["DELIVERED", "Delivered"];
        if (p.parcelAssigned) return ["OUT_FOR_DELIVERY", "Out for delivery"];
        if (p.hasCalled) return p.homeDelivery ? ["READY_FOR_DISPATCH", "Called – waiting for dispatch"] : ["AWAITING_PICKUP", "Called – waiting for pickup"];
        return ["AT_STATION", "At station – not yet called"];
    };
    const summary = (p: any, role: "RECEIVER" | "SENDER"): ParcelSummary => {
        const [status, statusLabel] = statusOf(p);
        const events: { at: number; text: string }[] = [{ at: p.createdAt, text: `Registered at ${officeName(p.officeId)}` }];
        S.interactions.filter((i) => i.parcelId === p.parcelId).forEach((i) => events.push({ at: i.startedAt, text: `${i.channel === "CALL" ? (i.direction === "INBOUND" ? "Customer called in" : "Called") : i.channel === "SMS" ? "SMS sent" : "WhatsApp sent"}${i.disposition ? `: ${dispositionDef(i.disposition).label.toLowerCase()}` : ""}${i.agentName ? ` (${i.agentName})` : ""}` }));
        if (p.parcelAssigned || p.delivered && !p.pickedUp || p.returned) events.push({ at: p.updatedAt - 3 * HOUR_MS, text: `Assigned to ${p.driverName ?? "a rider"}` });
        if (p.returned) events.push({ at: p.updatedAt, text: `Delivery failed${p.failReason ? `: ${p.failReason}` : ""}` });
        if (p.delivered) events.push({ at: p.updatedAt, text: p.pickedUp ? "Collected at the station" : `Delivered by ${p.driverName ?? "the rider"}` });
        return {
            parcelId: p.parcelId, role, receiverName: p.receiverName, receiverPhone: p.recieverPhoneNumber, senderName: p.senderName, senderPhone: p.senderPhoneNumber,
            description: p.parcelDescription, officeId: p.officeId, officeName: officeName(p.officeId), status, statusLabel, homeDelivery: !!p.homeDelivery,
            address: p.receiverAddress ?? null, locationName: p.receiverLocationName ?? null, hasPin: p.receiverLatitude != null,
            deliveryFee: p.deliveryCost ?? null, inboundFee: p.inboundCost ?? null, storageFee: p.storageCost ?? null, codAmount: p.pod ? Number(p.itemCost) || null : null,
            paid: !!p.inboudPayed, shelf: p.shelfName ?? null, riderName: p.parcelAssigned || p.delivered || p.returned ? p.driverName : null,
            riderPhone: p.parcelAssigned ? p.driverPhoneNumber : null, preferredDeliveryDate: p.preferredDeliveryDate ?? null,
            registeredAt: p.createdAt, updatedAt: p.updatedAt, trackingLink: `${typeof window !== "undefined" ? window.location.origin : ""}/receive?parcel=${p.parcelId}`,
            events: events.sort((a, b) => b.at - a.at),
        };
    };
    const varsFor = (p: any, who?: { name: string }, extra: Record<string, string | number> = {}) => {
        const office = ctx.offices.find((o) => o.id === p?.officeId);
        return {
            customerName: p?.receiverName?.split(" ")[0], parcelId: p?.parcelId, stationName: office?.name, stationPhone: "0302 000 111",
            trackingLink: p ? `${typeof window !== "undefined" ? window.location.origin : ""}/receive?parcel=${p.parcelId}` : undefined,
            locationLink: p ? `${typeof window !== "undefined" ? window.location.origin : ""}/receive?parcel=${p.parcelId}&share=location` : undefined,
            amount: p ? (p.deliveryCost ?? 0) + (p.inboundCost ?? 0) : undefined, agentName: who?.name, ...extra,
        };
    };

    // ── Messages ──────────────────────────────────────────────────
    const sendSms = (phone: string, templateId: string, vars: Record<string, any>, who: { id: string; name: string }, link: Partial<Interaction> = {}) => {
        const t = S.templates.find((x) => x.id === templateId);
        if (!t) return null;
        const ix: Interaction = {
            id: id("ix"), direction: "OUTBOUND", channel: "SMS", phone, agentId: who.id, agentName: who.name, startedAt: Date.now(), endedAt: Date.now(),
            messageBody: renderTemplate(t.body, vars).replace(/\{\{\w+\}\}/g, ""), ...link,
        };
        S.interactions.unshift(ix);
        return ix;
    };

    // ── Tickets ───────────────────────────────────────────────────
    const openTicket = (t: { category: TicketCategory; priority?: TicketPriority; summary: string; phone: string; customerName: string; parcelId?: string | null; channel: Ticket["channel"]; officeId?: string }, who: { id: string; name: string }, spokenNow: boolean, at = Date.now()) => {
        const p = parcel(t.parcelId);
        const priority = t.priority ?? CATEGORY_PRIORITY[t.category];
        const officeId = t.officeId ?? p?.officeId ?? ctx.homeOfficeId;
        const toStation = STATION_CATEGORIES.includes(t.category);
        const tk: Ticket = {
            id: id("tkt"), ref: `CC-${++ticketNo}`, category: t.category, priority, status: toStation ? "WAITING_STATION" : "OPEN", summary: t.summary.trim(),
            parcelId: t.parcelId ?? null, customerName: t.customerName.trim(), phone: normPhone(t.phone), channel: t.channel, officeId, officeName: officeName(officeId),
            assignedToId: null, assignedToName: null, openedAt: at, openedByName: who.name, ...ticketDeadlines(priority, at, S.settings),
            firstResponseAt: spokenNow ? at : null, escalatedTo: toStation ? "STATION" : null, escalationReason: toStation ? `${TICKET_CATEGORY_LABEL[t.category]}: needs the station to check` : null,
            reopenedCount: 0, notes: [],
        };
        if (toStation) tk.notes.push({ at, byName: "ParcelFlow", text: `Sent to the ${officeName(officeId)} station manager (${TICKET_CATEGORY_LABEL[t.category].toLowerCase()}).`, internal: true });
        S.tickets.unshift(tk);
        if (!spokenNow) addTask({ kind: "TICKET", ticketId: tk.id, parcelId: tk.parcelId, customerName: tk.customerName, phone: tk.phone, officeId, reason: `${tk.ref}: ${tk.summary}`, dueAt: tk.firstResponseDueAt, ticketPriority: priority, createdAt: at });
        return tk;
    };
    /** Resolved tickets close after REOPEN_DAYS. */
    const refreshTickets = () => S.tickets.forEach((t) => { if (t.status === "RESOLVED" && t.resolvedAt && Date.now() - t.resolvedAt > REOPEN_DAYS * DAY_MS) t.status = "CLOSED"; });
    const ticketOr404 = (tid: string, who: Who) => {
        const t = S.tickets.find((x) => x.id === tid) ?? fail(404, "Ticket not found");
        if (who.officeScope && t.officeId !== who.officeScope) fail(403, "That ticket belongs to another station.");
        return t;
    };

    // ── Work items ────────────────────────────────────────────────
    const addTask = (t: Omit<CcTask, "id" | "status" | "attempts" | "createdAt"> & { createdAt?: number }) => {
        const task: CcTask = { id: id("task"), status: "OPEN", attempts: 0, createdAt: t.createdAt ?? Date.now(), officeName: officeName(t.officeId), ...t } as CcTask;
        S.tasks.push(task);
        return task;
    };
    const taskFromParcel = (kind: TaskKind, p: any, reason: string, dueAt: number, createdAt = dueAt) =>
        addTask({ kind, parcelId: p.parcelId, customerName: p.receiverName, phone: normPhone(p.recieverPhoneNumber), altPhone: p.alternativePhoneNumber ? normPhone(p.alternativePhoneNumber) : null, officeId: p.officeId, reason, dueAt, createdAt, codAmount: codOf(p) });
    const DELIVERY_KINDS: TaskKind[] = ["PRE_DELIVERY", "FAILED_DELIVERY", "ADDRESS_FIX"];
    const closeRelated = (parcelId: string | null | undefined, kinds: TaskKind[], except: string | null, byName: string) =>
        S.tasks.filter((t) => t.parcelId === parcelId && t.status === "OPEN" && t.id !== except && kinds.includes(t.kind)).forEach((t) => Object.assign(t, { status: "DONE", doneAt: Date.now(), doneByName: `${byName} (settled on another contact)`, claimedById: null }));
    const workReason = (t: CcTask, me: string) => {
        if (t.notBefore && t.notBefore > Date.now()) return `Retry at ${new Date(t.notBefore).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
        if (!withinCallingHours(Date.now(), S.settings.callingHours)) return "Outside calling hours";
        if (t.claimedById && t.claimedById !== me && t.claimedAt && Date.now() - t.claimedAt < S.settings.claimMinutes * MIN_MS) return `With ${t.claimedByName}`;
        return null;
    };
    const asItem = (t: CcTask, me: string): QueueItem => ({ ...t, officeName: officeName(t.officeId), priority: taskPriority(t, Date.now()), workable: isWorkable(t, Date.now(), me, S.settings), waitReason: workReason(t, me) });
    const setAgent = (who: Who, status: AgentStatus, taskId: string | null = null) => {
        const a = S.agents.find((x) => x.agentId === who.id);
        if (a) { if (a.status !== status) a.since = Date.now(); a.status = status; a.currentTaskId = taskId; }
    };

    /** The heart of it: record an outcome and do what it says. */
    const applyOutcome = (o: { task: CcTask | null; kind: TaskKind | "INBOUND"; parcelId?: string | null; phone: string; customerName?: string; input: DispositionInput & { startedAt: number; endedAt: number; phoneUsed?: string }; who: Who; direction: "OUTBOUND" | "INBOUND" }): AttemptResult => {
        const { task, kind, input, who } = o;
        fields(dispositionProblems(kind, input, Date.now(), S.settings));
        if (!(input.endedAt >= input.startedAt)) fail(400, "The call end time is before its start");
        const code = input.code as DispositionCode;
        const def = dispositionDef(code);
        const p = parcel(o.parcelId);
        const changesParcel = ["CONFIRMED_HOME", "CHOSE_PICKUP", "RESCHEDULED", "ADDRESS_UPDATED", "WILL_COLLECT", "REFUSED", "NOT_RECEIVED", "LOCATION_LINK_SENT"].includes(code);
        if (changesParcel && !p) fail(400, "Choose the parcel this is about");
        const f = input.fields ?? {};
        const now = Date.now();
        const ix: Interaction = {
            id: id("ix"), direction: o.direction, channel: "CALL", taskId: task?.id ?? null, taskKind: kind, ticketId: task?.ticketId ?? null, parcelId: p?.parcelId ?? o.parcelId ?? null,
            phone: normPhone(input.phoneUsed || o.phone), customerName: o.customerName ?? p?.receiverName ?? null, officeId: p?.officeId ?? task?.officeId ?? ctx.homeOfficeId,
            agentId: who.id, agentName: who.name, startedAt: input.startedAt, endedAt: input.endedAt, disposition: code, notes: input.notes?.trim() || f.reason?.trim() || null, reached: def.reached,
        };
        S.interactions.unshift(ix);
        const created: AttemptResult["created"] = [];
        let finished = true;
        let nextRetryAt: number | null = null;
        const sms = (tpl: string, extra: Record<string, string | number> = {}) => {
            const m = sendSms(ix.phone, tpl, varsFor(p, who, extra), { id: "system", name: "ParcelFlow" }, { parcelId: ix.parcelId, taskId: task?.id ?? null, officeId: ix.officeId });
            if (m) created.push({ kind: "SMS", id: m.id, text: `SMS sent: “${m.messageBody!.slice(0, 70)}${m.messageBody!.length > 70 ? "…" : ""}”` });
        };
        const ticket = (category: TicketCategory, summaryText: string, priority?: TicketPriority) => {
            const t = openTicket({ category, priority, summary: summaryText, phone: ix.phone, customerName: ix.customerName ?? "Customer", parcelId: ix.parcelId, channel: o.direction === "INBOUND" ? "INBOUND_CALL" : "CALL", officeId: ix.officeId }, who, true);
            created.push({ kind: "TICKET", id: t.id, text: `Ticket ${t.ref} opened (${TICKET_CATEGORY_LABEL[category].toLowerCase()})${t.escalatedTo === "STATION" ? ", sent to the station manager" : ""}` });
            return t;
        };
        switch (code) {
            case "CONFIRMED_HOME":
                Object.assign(p, { hasCalled: true, homeDelivery: true, preferredDeliveryDate: f.deliveryDate, returned: false });
                sms("tpl-confirm", { date: f.deliveryDate! });
                break;
            case "CHOSE_PICKUP":
                Object.assign(p, { hasCalled: true, homeDelivery: false, deliveryCost: 0 });
                sms("tpl-pickup");
                break;
            case "RESCHEDULED":
                Object.assign(p, { hasCalled: true, preferredDeliveryDate: f.deliveryDate });
                sms("tpl-confirm", { date: f.deliveryDate! });
                break;
            case "ADDRESS_UPDATED":
                Object.assign(p, { hasCalled: true, receiverAddress: f.address, receiverLocationName: f.landmark, preferredDeliveryDate: f.deliveryDate });
                if (p.receiverLatitude == null) sms("tpl-location");
                break;
            case "LOCATION_LINK_SENT":
                sms("tpl-location");
                if (p.receiverLatitude == null) {
                    const t = addTask({ kind: "ADDRESS_FIX", parcelId: p.parcelId, customerName: p.receiverName, phone: ix.phone, officeId: p.officeId, reason: "Location link sent; check the pin arrived", dueAt: now + 4 * HOUR_MS, notBefore: now + 4 * HOUR_MS, codAmount: codOf(p) });
                    created.push({ kind: "TASK", id: t.id, text: "Follow-up queued in 4 hours in case no pin arrives" });
                }
                break;
            case "CALLBACK_REQUESTED": {
                const at = Date.parse(f.callbackAt!);
                const t = addTask({ kind: "CALLBACK", parcelId: ix.parcelId, ticketId: task?.ticketId ?? null, customerName: ix.customerName ?? "Customer", phone: ix.phone, officeId: ix.officeId!, reason: `Asked to be called back${input.notes ? `: ${input.notes}` : ""}`, dueAt: at, notBefore: at - 5 * MIN_MS, codAmount: codOf(p) });
                created.push({ kind: "TASK", id: t.id, text: `Callback queued for ${new Date(at).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` });
                break;
            }
            case "WILL_COLLECT": {
                const at = Date.parse(`${f.collectBy}T09:00:00Z`) + DAY_MS;
                const t = addTask({ kind: "STORAGE_REMINDER", parcelId: p.parcelId, customerName: p.receiverName, phone: ix.phone, officeId: p.officeId, reason: `Promised to collect by ${f.collectBy}`, dueAt: at, notBefore: at });
                created.push({ kind: "TASK", id: t.id, text: `Reminder queued for the day after ${f.collectBy} if still uncollected` });
                break;
            }
            case "REFUSED":
                ticket("RETURN", `Customer refused the parcel: ${f.reason}. Start return to sender and contact the sender.`);
                break;
            case "WRONG_NUMBER":
                if (task?.altPhone && normPhone(input.phoneUsed) !== task.altPhone) {
                    finished = false;
                    Object.assign(task, { phone: task.altPhone, altPhone: null, notBefore: null });
                    created.push({ kind: "TASK", text: "Switched to the alternative number; it's back in the queue" });
                } else ticket("WRONG_ADDRESS", `Wrong number for the receiver (${ix.phone}). ${f.reason}. Station to get the right number from the sender.`);
                break;
            case "NO_ANSWER":
            case "BUSY":
            case "SWITCHED_OFF": {
                if (!task) break;
                const attempts = task.attempts + 1;
                nextRetryAt = nextRetry(attempts, now, S.settings);
                if (nextRetryAt) {
                    finished = false;
                    task.notBefore = nextRetryAt;
                    created.push({ kind: "TASK", text: `Will retry at ${new Date(nextRetryAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` });
                } else {
                    if (p) p.ccUnreachable = true;
                    created.push({ kind: "TASK", text: `Unreachable after ${attempts} attempts: the station has been told${p && !p.homeDelivery ? "" : " (hold dispatch)"}` });
                }
                if (attempts === 1 && S.settings.smsOnFirstMiss && code !== "BUSY") sms("tpl-missed");
                break;
            }
            case "NOT_RECEIVED":
                ticket("NOT_RECEIVED", `Customer says they did not receive the parcel. ${f.complaint}`, "URGENT");
                break;
            case "COMPLAINT":
                ticket(input.complaintCategory!, f.complaint!);
                if (DELIVERY_KINDS.includes(kind as TaskKind)) finished = false;
                break;
            case "TICKET_UPDATE":
            case "TICKET_RESOLVED": {
                const tk = S.tickets.find((x) => x.id === task?.ticketId);
                if (tk) {
                    tk.firstResponseAt ??= now;
                    tk.notes.push({ at: now, byName: who.name, text: `Spoke to the customer: ${f.reason}`, internal: false });
                    if (tk.status === "WAITING_CUSTOMER") tk.status = "OPEN";
                    if (code === "TICKET_RESOLVED") created.push({ kind: "TICKET", id: tk.id, text: `Record the resolution on ${tk.ref}` });
                }
                break;
            }
            default:
                break;
        }
        if (task) {
            task.attempts += 1;
            task.lastAttemptAt = now;
            task.lastDisposition = code;
            task.claimedById = null; task.claimedByName = null; task.claimedAt = null;
            if (finished) Object.assign(task, { status: "DONE", doneAt: now, doneByName: who.name });
            if (task.ticketId && def.reached) { const tk = S.tickets.find((x) => x.id === task.ticketId); if (tk) tk.firstResponseAt ??= now; }
        }
        // A reached delivery outcome settles the parcel's other delivery work (e.g. the customer called in).
        if (["CONFIRMED_HOME", "CHOSE_PICKUP", "RESCHEDULED", "ADDRESS_UPDATED", "REFUSED"].includes(code)) closeRelated(ix.parcelId, [...DELIVERY_KINDS, "CALLBACK"], task?.id ?? null, who.name);
        if (code === "CONFIRMED_RECEIVED" || code === "NOT_RECEIVED") closeRelated(ix.parcelId, ["FOLLOW_UP"], task?.id ?? null, who.name);
        setAgent(who, "AVAILABLE");
        return { task: task ?? ({} as CcTask), interaction: ix, created, nextRetryAt };
    };

    // ── Seed: templates, knowledge, work, history ─────────────────
    S.templates = [
        { id: "tpl-missed", name: "Missed call", channel: "SMS", body: "Hello {{customerName}}, we tried to call you about your parcel {{parcelId}}. Please call us on {{stationPhone}} or track it here: {{trackingLink}}", useFor: ["NO_ANSWER", "SWITCHED_OFF"] },
        { id: "tpl-confirm", name: "Delivery confirmed", channel: "SMS", body: "Hi {{customerName}}, your parcel {{parcelId}} will be delivered on {{date}}. Amount to pay: GHS {{amount}}. Track: {{trackingLink}}", useFor: ["CONFIRMED_HOME", "RESCHEDULED"] },
        { id: "tpl-pickup", name: "Station pickup details", channel: "SMS", body: "Hi {{customerName}}, your parcel {{parcelId}} is ready for pickup at {{stationName}} (Mon–Sat 8am–6pm). Bring your ID. Questions: {{stationPhone}}", useFor: ["CHOSE_PICKUP"] },
        { id: "tpl-location", name: "Share your location", channel: "SMS", body: "Hi {{customerName}}, to deliver parcel {{parcelId}} quickly, tap this link and share your location: {{locationLink}}", useFor: ["ADDRESS_FIX", "LOCATION_LINK_SENT"] },
        { id: "tpl-storage", name: "Uncollected reminder", channel: "SMS", body: "Hi {{customerName}}, parcel {{parcelId}} is waiting for you at {{stationName}}. Storage charges apply after 7 days. Prefer home delivery? Call {{stationPhone}}.", useFor: ["STORAGE_REMINDER"] },
        { id: "tpl-ticket", name: "Complaint received", channel: "SMS", body: "Hi {{customerName}}, we've logged your complaint as {{ticketRef}} and will update you soon. Sorry for the trouble. – {{agentName}}" },
        { id: "tpl-csat", name: "Satisfaction survey", channel: "SMS", body: "Your complaint {{ticketRef}} has been resolved. How did we do? Reply 1 (poor) to 5 (excellent)." },
        { id: "tpl-wa-eta", name: "Out for delivery (WhatsApp)", channel: "WHATSAPP", body: "Hello {{customerName}} 👋 Your parcel {{parcelId}} is out for delivery today. Please keep GHS {{amount}} ready. Live tracking: {{trackingLink}}" },
    ];
    const A = (kind: Article["kind"], title: string, body: string, tags: string[], forKinds?: Article["forKinds"]): Article => ({ id: id("kb"), kind, title, body, tags, forKinds, updatedAt: NOW - Math.floor(rnd() * 20) * DAY_MS, updatedByName: "Abena Owusu" });
    S.articles = [
        A("SCRIPT", "Before delivery: confirm delivery or pickup", "1. Good [morning], this is [name] from M&M Parcel Services.\n2. Am I speaking with [receiver name]? (Don't give parcel details until confirmed.)\n3. We have a parcel for you from [sender]. Would you like it delivered to you, or will you pick it up at [station]?\n4. Delivery: confirm the address and a landmark, and the day. Tell them the amount to pay (inbound + delivery fee).\n5. Pickup: give the station address and opening hours; remind them to bring ID.\n6. Confirm their name for the record, thank them, and say they'll get an SMS.", ["confirm", "delivery", "pickup", "first call"], ["PRE_DELIVERY"]),
        A("SCRIPT", "Failed delivery: recover it", "1. Introduce yourself and confirm identity.\n2. 'Our rider tried to deliver your parcel today but couldn't [reason from the rider]. I'm sorry about that.'\n3. Find out what happened from their side. Don't blame the rider or the customer.\n4. Offer: a new delivery day (confirm address and landmark), or pickup at the station.\n5. If the address was the problem, send the location link while on the call and wait for the pin.\n6. If they say the rider never came, log the outcome and a complaint (rider conduct). Don't argue.", ["failed", "redelivery", "rider"], ["FAILED_DELIVERY"]),
        A("SCRIPT", "No delivery pin: get the location", "1. Explain we need their exact location so the rider finds them first time.\n2. Ask if they can open a link on their phone. If yes: choose 'Sent the location link' and stay on the line until it arrives.\n3. If not: take a clear landmark (junction, church, school, shop) and a nearby direction, and choose 'Address or landmark updated'.", ["pin", "location", "landmark", "address"], ["ADDRESS_FIX"]),
        A("SCRIPT", "After delivery: check it arrived", "1. Introduce yourself; confirm identity.\n2. 'We delivered your parcel [today/yesterday]. Did you receive it in good condition?'\n3. Yes: thank them. Ask if the rider was polite and on time (note anything).\n4. No: stay calm. Choose 'Says they did NOT receive it' and capture exactly what they say. Tell them a supervisor will investigate today.", ["follow up", "received", "satisfaction"], ["FOLLOW_UP"]),
        A("SCRIPT", "Uncollected parcel reminder", "1. Introduce yourself; confirm identity.\n2. 'Your parcel has been waiting at [station] since [date].' Storage charges start after 7 days.\n3. Offer home delivery (fee) or agree the day they'll collect.", ["storage", "uncollected", "pickup"], ["STORAGE_REMINDER"]),
        A("SCRIPT", "Complaint call: first response", "1. Introduce yourself and give the ticket number.\n2. Read back the complaint and confirm you understood.\n3. Say what happens next and when (the SLA). Never promise compensation: only a supervisor can approve it.\n4. Record 'Updated the customer' with a short note.", ["complaint", "ticket", "first response"], ["TICKET", "CALLBACK"]),
        A("ANSWER", "How much is delivery?", "Delivery fees depend on distance from the station (see the parcel's delivery fee). Inbound fee is paid by the receiver unless the sender prepaid. Station pickup has no delivery fee.", ["fee", "price", "charges", "cost"]),
        A("ANSWER", "Storage charges", "Parcels can stay at the station free for 7 days. After that the station's daily storage charge applies (shown on the parcel). Managers can waive it with a reason.", ["storage", "charges", "uncollected"]),
        A("ANSWER", "Paying on delivery (cash / MoMo)", "Riders collect cash or Mobile Money for pay-on-delivery items and fees. Customers should only pay the rider the amount on the SMS, and get a receipt. Never ask the customer for a MoMo PIN.", ["payment", "momo", "cash", "pod"]),
        A("ANSWER", "Station opening hours", "Stations open Monday–Saturday, 8:00–18:00. Closed Sundays and public holidays.", ["hours", "open", "station"]),
        A("POLICY", "Identity check before giving details", "Confirm you're speaking to the receiver (or sender) before discussing contents, amounts or addresses: ask for the full name and the sender's name. If unsure, offer to call back on the number on the parcel. Disclosing details without a check is a critical QA failure.", ["privacy", "identity", "data protection"]),
        A("POLICY", "Compensation and refunds", "Agents never promise money. Refunds and compensation are approved by the branch manager (up to GHS 200) or HQ (above). Record the amount and reason on the ticket.", ["refund", "compensation", "money"]),
        A("POLICY", "Call recording", "When a phone provider is connected, calls are recorded. Read the recording notice at the start of every call. Recordings are kept 90 days unless linked to a complaint.", ["recording", "privacy"]),
    ];

    // Work generated from parcels.
    const parcels = ctx.parcels;
    parcels.forEach((p, i) => {
        const age = NOW - p.createdAt;
        if (p.returned) {
            p.failReason = pick(["Receiver not answering at the door", "Address not found", "Receiver asked to come back later", "Gate locked, no one home"]);
            taskFromParcel("FAILED_DELIVERY", p, `Rider: ${p.failReason}`, Math.max(p.updatedAt, NOW - (i % 3 + 1) * 35 * MIN_MS));
        } else if (!p.delivered && !p.hasCalled && p.homeDelivery !== undefined) {
            taskFromParcel("PRE_DELIVERY", p, p.homeDelivery ? "New home-delivery parcel: confirm address and day" : "New parcel at the station: confirm pickup or delivery", p.createdAt);
        } else if (!p.delivered && p.homeDelivery && p.receiverLatitude == null && !p.parcelAssigned) {
            taskFromParcel("ADDRESS_FIX", p, "Home delivery without a pinned location", p.updatedAt);
        } else if (!p.delivered && !p.homeDelivery && p.hasCalled && age > S.settings.storageReminderDays * DAY_MS) {
            taskFromParcel("STORAGE_REMINDER", p, `At the station for ${Math.floor(age / DAY_MS)} days`, p.createdAt + S.settings.storageReminderDays * DAY_MS);
        } else if (p.delivered && !p.pickedUp && NOW - p.updatedAt < 2 * DAY_MS && (p.pod || i % 100 < S.settings.followUpSharePct)) {
            taskFromParcel("FOLLOW_UP", p, p.pod ? "Pay-on-delivery parcel delivered: confirm receipt" : "Delivered: check it arrived", p.updatedAt);
        }
    });
    // A couple of callbacks and earlier attempts so the queue shows retries.
    const home = parcels.filter((p) => p.officeId === ctx.homeOfficeId && !p.delivered);
    if (home[0]) addTask({ kind: "CALLBACK", parcelId: home[0].parcelId, customerName: home[0].receiverName, phone: normPhone(home[0].recieverPhoneNumber), officeId: home[0].officeId, reason: "Asked to be called back after work", dueAt: NOW - 40 * MIN_MS, notBefore: NOW - 45 * MIN_MS, createdAt: NOW - 5 * HOUR_MS, codAmount: codOf(home[0]) });
    if (home[1]) addTask({ kind: "CALLBACK", parcelId: home[1].parcelId, customerName: home[1].receiverName, phone: normPhone(home[1].recieverPhoneNumber), officeId: home[1].officeId, reason: "Driving now; call back in an hour", dueAt: NOW + 50 * MIN_MS, notBefore: NOW + 45 * MIN_MS, createdAt: NOW - 10 * MIN_MS });
    S.tasks.filter((t) => t.kind === "PRE_DELIVERY").slice(0, 3).forEach((t, k) => {
        t.attempts = k + 1;
        t.lastAttemptAt = NOW - (k + 1) * 50 * MIN_MS;
        t.lastDisposition = "NO_ANSWER";
        if (k === 0) t.notBefore = NOW + 20 * MIN_MS;
    });

    // Call history over the last 7 days.
    const agentsWho = S.agents.map((a) => ({ id: a.agentId, name: a.name, officeId: a.officeId }));
    const doneParcels = parcels.filter((p) => p.hasCalled);
    for (let d = 6; d >= 0; d--) {
        const perDay = 10 + Math.floor(rnd() * 8);
        for (let k = 0; k < perDay; k++) {
            const a = pick(agentsWho);
            const p = pick(doneParcels);
            const start = NOW - d * DAY_MS - Math.floor(rnd() * 9) * HOUR_MS - Math.floor(rnd() * 50) * MIN_MS;
            if (start > NOW - 5 * MIN_MS) continue;
            const kind = pick<TaskKind>(["PRE_DELIVERY", "PRE_DELIVERY", "PRE_DELIVERY", "FAILED_DELIVERY", "FOLLOW_UP", "FOLLOW_UP", "STORAGE_REMINDER", "CALLBACK"]);
            const options = DISPOSITIONS.filter((x) => x.kinds.includes(kind) && x.code !== "NOT_RECEIVED" && x.code !== "COMPLAINT" && x.code !== "REFUSED");
            const reachedRoll = rnd() < 0.72;
            const def = pick(options.filter((x) => x.reached === reachedRoll)) ?? pick(options);
            const taskId = `hist-${d}-${k}`;
            S.interactions.push({
                id: id("ix"), direction: "OUTBOUND", channel: "CALL", taskId, taskKind: kind, parcelId: p.parcelId, phone: normPhone(p.recieverPhoneNumber), customerName: p.receiverName,
                officeId: p.officeId, agentId: a.id, agentName: a.name, startedAt: start, endedAt: start + (def.reached ? 90 + Math.floor(rnd() * 240) : 25 + Math.floor(rnd() * 30)) * 1000,
                disposition: def.code, notes: def.reached ? pick(["Customer happy", "Confirmed landmark: opposite the Total filling station", "Will be home after 4pm", null, null]) : null, reached: def.reached,
            });
            if (!def.reached && rnd() < 0.6) {
                const later = start + 2 * HOUR_MS;
                if (later < NOW) S.interactions.push({ id: id("ix"), direction: "OUTBOUND", channel: "CALL", taskId, taskKind: kind, parcelId: p.parcelId, phone: normPhone(p.recieverPhoneNumber), customerName: p.receiverName, officeId: p.officeId, agentId: a.id, agentName: a.name, startedAt: later, endedAt: later + 150_000, disposition: kind === "FOLLOW_UP" ? "CONFIRMED_RECEIVED" : kind === "STORAGE_REMINDER" ? "CHOSE_PICKUP" : "CONFIRMED_HOME", reached: true });
            }
        }
    }
    S.interactions.sort((a, b) => b.startedAt - a.startedAt);

    // Tickets in different states.
    const delivered = parcels.filter((p) => p.delivered && !p.pickedUp);
    const sys = { id: "system", name: "ParcelFlow" };
    const esi = { id: "agent-esi", name: "Esi Addo" };
    const seedTicket = (category: TicketCategory, p: any, text: string, hoursAgo: number, who = esi, spoken = true, channel: Ticket["channel"] = "CALL") => {
        if (!p) return null;
        return openTicket({ category, summary: text, phone: p.recieverPhoneNumber, customerName: p.receiverName, parcelId: p.parcelId, channel, officeId: p.officeId }, who, spoken, NOW - hoursAgo * HOUR_MS);
    };
    const t1 = seedTicket("NOT_RECEIVED", delivered[0], "Customer says nobody came, but the parcel shows delivered yesterday at 3pm. Says she was home all afternoon.", 30);
    if (t1) { t1.assignedToId = "agent-esi"; t1.assignedToName = "Esi Addo"; }
    const t2 = seedTicket("DAMAGED", delivered[1], "The box was crushed and the blender inside is cracked. Has photos.", 20);
    if (t2) t2.notes.push({ at: NOW - 18 * HOUR_MS, byName: "Kofi Mensah", text: "Checked intake photos: box was intact at registration. Asking rider for a statement.", internal: true });
    const t3 = seedTicket("DELAY", home[2], "Parcel registered 4 days ago and still not delivered. Customer travelling on Friday.", 50);
    if (t3) { t3.status = "WAITING_CUSTOMER"; t3.notes.push({ at: NOW - 40 * HOUR_MS, byName: "Esi Addo", text: "Asked customer for a better landmark; waiting for her to send it.", internal: false }); }
    const t4 = seedTicket("RIDER_CONDUCT", delivered[2], "Rider was rude and asked for an extra GHS 10 'for transport'.", 3, sys, false, "SMS");
    const t5 = seedTicket("PAYMENT", delivered[3], "Charged GHS 45 but SMS said GHS 35.", 70);
    if (t5) Object.assign(t5, { status: "RESOLVED", resolvedAt: NOW - 30 * HOUR_MS, resolutionCode: "REFUNDED", resolutionNote: "Inbound fee was entered twice at intake. Refunded GHS 10 by MoMo.", compensationAmount: 10, compensationApprovedByName: "Kofi Mensah", csat: { score: 4, comment: "Thanks for sorting it", at: NOW - 26 * HOUR_MS } });
    const t6 = seedTicket("STATION_SERVICE", delivered[4], "Waited 40 minutes at the counter on Saturday.", 24 * 9);
    if (t6) Object.assign(t6, { status: "CLOSED", resolvedAt: NOW - 24 * 8 * HOUR_MS, resolutionCode: "EXPLAINED", resolutionNote: "Apologised; Saturday queue. Manager adding a second counter on Saturdays.", csat: { score: 2, comment: "Still slow", at: NOW - 24 * 8 * HOUR_MS } });
    seedTicket("MISSING_ITEM", delivered[5], "Ordered 3 phone cases, only 2 in the parcel.", 6, esi, true, "INBOUND_CALL");
    if (t4) S.tasks.forEach((t) => { if (t.ticketId === t4.id) t.dueAt = NOW - 25 * MIN_MS; });
    void t2;

    // QA reviews.
    const reached = S.interactions.filter((i) => i.channel === "CALL" && i.reached);
    const review = (ix: Interaction | undefined, scores: number[], status: QaReview["status"], comments: string, extra: Partial<QaReview> = {}) => {
        if (!ix) return;
        const sc = QA_FORM.map((q, k) => ({ key: q.key, score: Math.min(q.weight, scores[k]), note: scores[k] < q.weight * 0.6 ? "Missed in the call" : undefined }));
        S.qa.push({ id: id("qa"), interactionId: ix.id, agentId: ix.agentId, agentName: ix.agentName, officeId: ix.officeId, reviewerName: "Kofi Mensah", at: ix.startedAt + 6 * HOUR_MS, scores: sc, criticalFail: false, total: qaTotal(sc, false), comments, status, ...extra });
    };
    review(reached.find((i) => i.agentId === "agent-esi"), [10, 22, 18, 14, 12, 9, 5], "SUBMITTED", "Clear and friendly. Read the amount back to the customer next time.");
    review(reached.filter((i) => i.agentId === "agent-esi")[3], [10, 24, 20, 15, 15, 10, 4], "ACKNOWLEDGED", "Excellent call: handled the reschedule well.", { agentComment: "Thank you" });
    review(reached.find((i) => i.agentId === "agent-kojo"), [4, 20, 15, 12, 6, 8, 4], "DISPUTED", "Didn't confirm who he was speaking to before giving the amount. Outcome code didn't match the notes.", { disputeNote: "The customer gave her full name first, it's at the start of the call." });
    review(reached.find((i) => i.agentId === "agent-mawuli"), [10, 18, 16, 13, 13, 8, 5], "ACKNOWLEDGED", "Good. Check the delivery fee before quoting it.");

    // ── Endpoints ─────────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/settings$`), ({ config }) => { whoFrom(config); return S.settings; });
    on("put", new RegExp(`${BASE}/settings$`), ({ body, config }) => {
        const who = whoFrom(config);
        if (!who.isAdmin) fail(403, "Only HQ (an admin) can change contact centre rules.");
        fields(settingsProblems(body));
        S.settings = { ...S.settings, ...body };
        return S.settings;
    });

    on("get", new RegExp(`${BASE}/queue$`), ({ params, config }) => {
        const who = whoFrom(config);
        const kind = params.get("kind");
        const mine = params.get("mine") === "true";
        const open = inScope(S.tasks.filter((t) => t.status === "OPEN"), who, params);
        const items = open.filter((t) => (!kind || t.kind === kind) && (!mine || t.claimedById === who.id)).map((t) => asItem(t, who.id))
            .sort((a, b) => Number(b.workable) - Number(a.workable) || (a.workable ? b.priority.score - a.priority.score : (a.notBefore ?? 0) - (b.notBefore ?? 0)));
        const counts: Partial<Record<TaskKind, number>> = {};
        open.forEach((t) => { counts[t.kind] = (counts[t.kind] ?? 0) + 1; });
        return { items, counts, waiting: items.filter((i) => !i.workable).length, mine: open.filter((t) => t.claimedById === who.id).length };
    });
    const claimTask = (t: CcTask, who: Who) => {
        if (t.status !== "OPEN") fail(409, "Someone has already finished this one.");
        if (t.claimedById && t.claimedById !== who.id && t.claimedAt && Date.now() - t.claimedAt < S.settings.claimMinutes * MIN_MS) fail(409, `${t.claimedByName} is working on this.`);
        Object.assign(t, { claimedById: who.id, claimedByName: who.name, claimedAt: Date.now() });
        setAgent(who, "ON_CALL", t.id);
        return t;
    };
    on("post", new RegExp(`${BASE}/queue/next$`), ({ params, config }) => {
        const who = whoFrom(config);
        const me = S.agents.find((a) => a.agentId === who.id);
        if (me && (me.status === "BREAK" || me.status === "OFFLINE")) fail(409, `You're ${me.status === "BREAK" ? "on break" : "offline"}. Set yourself Available first.`);
        const kind = params.get("kind");
        const best = inScope(S.tasks, who, params).filter((t) => (!kind || t.kind === kind) && isWorkable(t, Date.now(), who.id, S.settings))
            .map((t) => asItem(t, who.id)).sort((a, b) => Number(b.claimedById === who.id) - Number(a.claimedById === who.id) || b.priority.score - a.priority.score)[0];
        if (!best) return null;
        claimTask(S.tasks.find((t) => t.id === best.id)!, who);
        return asItem(S.tasks.find((t) => t.id === best.id)!, who.id);
    });
    const task404 = (tid: string, who: Who) => {
        const t = S.tasks.find((x) => x.id === tid) ?? fail(404, "That work item no longer exists.");
        if (who.officeScope && t.officeId !== who.officeScope) fail(403, "That belongs to another station.");
        return t;
    };
    on("post", new RegExp(`${BASE}/tasks/([^/]+)/claim$`), ({ match, config }) => { const who = whoFrom(config); return claimTask(task404(match[1], who), who); });
    on("post", new RegExp(`${BASE}/tasks/([^/]+)/release$`), ({ match, config }) => {
        const who = whoFrom(config);
        const t = task404(match[1], who);
        if (t.claimedById === who.id || who.isSupervisor) Object.assign(t, { claimedById: null, claimedByName: null, claimedAt: null });
        setAgent(who, "AVAILABLE");
        return t;
    });
    on("post", new RegExp(`${BASE}/tasks/([^/]+)/attempt$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = task404(match[1], who);
        if (t.status !== "OPEN") fail(409, "This one has already been finished.");
        if (t.claimedById && t.claimedById !== who.id && t.claimedAt && Date.now() - t.claimedAt < S.settings.claimMinutes * MIN_MS) fail(409, `${t.claimedByName} is working on this.`);
        return applyOutcome({ task: t, kind: t.kind, parcelId: t.parcelId, phone: t.phone, customerName: t.customerName, input: { code: body?.disposition, fields: body?.fields, notes: body?.notes, complaintCategory: body?.complaintCategory, startedAt: Number(body?.startedAt), endedAt: Number(body?.endedAt), phoneUsed: body?.phoneUsed }, who, direction: "OUTBOUND" });
    });
    on("post", new RegExp(`${BASE}/tasks$`), ({ body, config }) => {
        const who = whoFrom(config);
        const e: Record<string, string> = {};
        if (!["CALLBACK", "FOLLOW_UP"].includes(body?.kind)) e.kind = "Choose callback or follow-up";
        if (!/^0\d{9}$/.test(normPhone(body?.phone))) e.phone = "Enter a 10-digit number starting with 0";
        if (!String(body?.reason ?? "").trim()) e.reason = "Say what the call is for";
        if (!(Number(body?.dueAt) > Date.now() - 5 * MIN_MS)) e.dueAt = "Choose a time in the future";
        fields(e);
        const p = parcel(body.parcelId);
        return addTask({ kind: body.kind, parcelId: body.parcelId ?? null, ticketId: body.ticketId ?? null, customerName: body.customerName || p?.receiverName || "Customer", phone: normPhone(body.phone), officeId: who.officeScope ?? body.officeId ?? p?.officeId ?? ctx.homeOfficeId, reason: `${body.reason.trim()} (by ${who.name})`, dueAt: Number(body.dueAt), notBefore: Number(body.dueAt) - 5 * MIN_MS, codAmount: codOf(p) });
    });
    on("post", new RegExp(`${BASE}/tasks/([^/]+)/cancel$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "remove work from the queue");
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Say why it's no longer needed" });
        const t = task404(match[1], who);
        return Object.assign(t, { status: "CANCELLED", doneAt: Date.now(), doneByName: `${who.name}: ${body.reason.trim()}` });
    });

    // Customers
    on("get", new RegExp(`${BASE}/lookup$`), ({ params, config }) => {
        whoFrom(config);
        const q = (params.get("q") ?? "").trim().toLowerCase();
        if (q.length < 3) return [];
        const digits = q.replace(/\D/g, "");
        const hits = new Map<string, { phone: string; name: string | null; parcelIds: string[] }>();
        const add = (phone: string, name: string | null, pid: string) => { const k = normPhone(phone); const h = hits.get(k) ?? { phone: k, name, parcelIds: [] }; if (!h.parcelIds.includes(pid)) h.parcelIds.push(pid); hits.set(k, h); };
        parcels.forEach((p) => {
            const recv = normPhone(p.recieverPhoneNumber);
            const send = normPhone(p.senderPhoneNumber);
            if (p.parcelId.toLowerCase().includes(q) || (digits.length >= 4 && recv.includes(digits)) || p.receiverName?.toLowerCase().includes(q)) add(recv, p.receiverName, p.parcelId);
            if ((digits.length >= 4 && send.includes(digits)) || p.senderName?.toLowerCase().includes(q)) add(send, p.senderName, p.parcelId);
        });
        return [...hits.values()].slice(0, 15);
    });
    on("get", new RegExp(`${BASE}/customers/([^/]+)$`), ({ match, config }): Customer360 => {
        const who = whoFrom(config);
        const phone = normPhone(decodeURIComponent(match[1]));
        const asRecv = parcels.filter((p) => normPhone(p.recieverPhoneNumber) === phone || normPhone(p.alternativePhoneNumber) === phone);
        const asSend = parcels.filter((p) => normPhone(p.senderPhoneNumber) === phone);
        const list = [...asRecv.map((p) => summary(p, "RECEIVER")), ...asSend.map((p) => summary(p, "SENDER"))].sort((a, b) => (b.registeredAt ?? 0) - (a.registeredAt ?? 0));
        refreshTickets();
        const tickets = inScope(S.tickets, who).filter((t) => t.phone === phone);
        const interactions = S.interactions.filter((i) => i.phone === phone).slice(0, 50);
        const flags: string[] = [];
        const failed = asRecv.filter((p) => p.returned).length;
        if (failed) flags.push(`${failed} failed deliver${failed === 1 ? "y" : "ies"}`);
        const recent = tickets.filter((t) => t.openedAt > Date.now() - 30 * DAY_MS).length;
        if (recent >= 2) flags.push(`${recent} complaints in 30 days`);
        const unreached = interactions.filter((i) => i.channel === "CALL" && i.reached === false && i.startedAt > Date.now() - 7 * DAY_MS).length;
        if (unreached >= 2) flags.push(`${unreached} missed calls this week`);
        const cod = asRecv.filter((p) => p.pod && !p.delivered).reduce((t, p) => t + (Number(p.itemCost) || 0), 0);
        if (cod) flags.push(`GHS ${cod} to collect on delivery`);
        if (asRecv.length + asSend.length >= 5) flags.push("Regular customer");
        return {
            phone, name: asRecv[0]?.receiverName ?? asSend[0]?.senderName ?? tickets[0]?.customerName ?? null, parcels: list, interactions, tickets,
            openTasks: S.tasks.filter((t) => t.status === "OPEN" && (t.phone === phone || t.altPhone === phone)), flags,
        };
    });
    on("post", new RegExp(`${BASE}/interactions/inbound$`), ({ body, config }) => {
        const who = whoFrom(config);
        if (!/^0\d{9}$/.test(normPhone(body?.phone))) fail(400, "Check the highlighted fields", { phone: "Enter a 10-digit number starting with 0" });
        const p = parcel(body.parcelId);
        return applyOutcome({ task: null, kind: "INBOUND", parcelId: body.parcelId, phone: body.phone, customerName: body.customerName || p?.receiverName, input: { code: body.disposition, fields: body.fields, notes: body.notes, complaintCategory: body.complaintCategory, startedAt: Number(body.startedAt), endedAt: Number(body.endedAt) }, who, direction: "INBOUND" });
    });
    on("get", new RegExp(`${BASE}/interactions$`), ({ params, config }) => {
        const who = whoFrom(config);
        const agentId = who.isAgent ? who.id : params.get("agentId");
        const from = Number(params.get("from") || 0);
        const to = Number(params.get("to") || Date.now() + DAY_MS);
        const reviewed = new Set(S.qa.map((q) => q.interactionId));
        return inScope(S.interactions, who, params).filter((i) => (!agentId || i.agentId === agentId) && i.startedAt >= from && i.startedAt <= to
            && (params.get("reached") == null || String(!!i.reached) === params.get("reached"))
            && (params.get("reviewed") == null || String(reviewed.has(i.id)) === params.get("reviewed"))).slice(0, 300);
    });
    on("post", new RegExp(`${BASE}/messages$`), ({ body, config }) => {
        const who = whoFrom(config);
        const e: Record<string, string> = {};
        if (!/^0\d{9}$/.test(normPhone(body?.phone))) e.phone = "Enter a 10-digit number starting with 0";
        if (!String(body?.body ?? "").trim()) e.body = "Write the message";
        else if (unfilledFields(body.body).length) e.body = `Fill in ${unfilledFields(body.body).map((k) => `{{${k}}}`).join(", ")} before sending`;
        else if (body.body.length > 918) e.body = "At most 918 characters (6 SMS)";
        if (!["SMS", "WHATSAPP"].includes(body?.channel)) e.channel = "Choose SMS or WhatsApp";
        fields(e);
        const p = parcel(body.parcelId);
        const ix: Interaction = { id: id("ix"), direction: "OUTBOUND", channel: body.channel, phone: normPhone(body.phone), customerName: p?.receiverName ?? null, parcelId: body.parcelId ?? null, ticketId: body.ticketId ?? null, taskId: body.taskId ?? null, officeId: p?.officeId ?? ctx.homeOfficeId, agentId: who.id, agentName: who.name, startedAt: Date.now(), endedAt: Date.now(), messageBody: body.body.trim() };
        S.interactions.unshift(ix);
        if (ix.ticketId) { const t = S.tickets.find((x) => x.id === ix.ticketId); if (t) { t.firstResponseAt ??= Date.now(); t.notes.push({ at: Date.now(), byName: who.name, text: `${body.channel === "SMS" ? "SMS" : "WhatsApp"} to customer: ${ix.messageBody}`, internal: false }); } }
        return ix;
    });

    // Tickets
    on("get", new RegExp(`${BASE}/tickets$`), ({ params, config }) => {
        const who = whoFrom(config);
        refreshTickets();
        const st = params.get("status");
        const q = (params.get("q") ?? "").toLowerCase();
        return inScope(S.tickets, who, params).filter((t) => (!st || (st === "ACTIVE" ? !["RESOLVED", "CLOSED"].includes(t.status) : t.status === st))
            && (params.get("mine") !== "true" || t.assignedToId === who.id) && (!params.get("category") || t.category === params.get("category"))
            && (!q || `${t.ref} ${t.customerName} ${t.phone} ${t.parcelId ?? ""} ${t.summary}`.toLowerCase().includes(q)))
            .sort((a, b) => Number(["RESOLVED", "CLOSED"].includes(a.status)) - Number(["RESOLVED", "CLOSED"].includes(b.status)) || a.resolveDueAt - b.resolveDueAt);
    });
    on("get", new RegExp(`${BASE}/tickets/([^/]+)$`), ({ match, config }) => {
        const who = whoFrom(config);
        refreshTickets();
        const t = ticketOr404(match[1], who);
        return { ...t, interactions: S.interactions.filter((i) => i.ticketId === t.id || (t.parcelId && i.parcelId === t.parcelId && i.startedAt >= t.openedAt - HOUR_MS)) };
    });
    on("post", new RegExp(`${BASE}/tickets$`), ({ body, config }) => {
        const who = whoFrom(config);
        fields(ticketProblems(body ?? {}));
        if (body.parcelId && !parcel(body.parcelId)) fail(400, "Check the highlighted fields", { parcelId: "No parcel with that ID" });
        const spoken = body.channel === "CALL" || body.channel === "INBOUND_CALL";
        const t = openTicket({ ...body, officeId: who.officeScope ?? body.officeId }, who, spoken);
        if (spoken) sendSms(t.phone, "tpl-ticket", { ...varsFor(parcel(t.parcelId), who), ticketRef: t.ref, customerName: t.customerName.split(" ")[0] }, { id: "system", name: "ParcelFlow" }, { ticketId: t.id, parcelId: t.parcelId, officeId: t.officeId });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/notes$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        if (!String(body?.text ?? "").trim()) fail(400, "Check the highlighted fields", { text: "Write the note" });
        const contacted = !!body.contacted;
        t.notes.push({ at: Date.now(), byName: who.name, text: contacted ? `Spoke to the customer: ${body.text.trim()}` : body.text.trim(), internal: contacted ? false : !!body.internal });
        if (contacted) {
            t.firstResponseAt ??= Date.now();
            if (t.status === "WAITING_CUSTOMER") t.status = "OPEN";
            S.interactions.unshift({ id: id("ix"), direction: "OUTBOUND", channel: "CALL", ticketId: t.id, taskKind: "TICKET", parcelId: t.parcelId, phone: t.phone, customerName: t.customerName, officeId: t.officeId, agentId: who.id, agentName: who.name, startedAt: Date.now() - 3 * MIN_MS, endedAt: Date.now(), disposition: "TICKET_UPDATE", notes: body.text.trim(), reached: true });
            S.tasks.filter((x) => x.ticketId === t.id && x.status === "OPEN" && x.kind === "TICKET").forEach((x) => Object.assign(x, { status: "DONE", doneAt: Date.now(), doneByName: who.name }));
        }
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/assign$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        const agentId = body?.agentId ?? null;
        if (!who.isSupervisor && agentId !== who.id) fail(403, "You can only take a ticket yourself; a supervisor assigns it to others.");
        const a = S.agents.find((x) => x.agentId === agentId);
        if (agentId && !a && agentId !== who.id) fail(400, "Unknown agent");
        Object.assign(t, { assignedToId: agentId, assignedToName: agentId ? (a?.name ?? who.name) : null });
        t.notes.push({ at: Date.now(), byName: who.name, text: agentId ? `Assigned to ${t.assignedToName}` : "Unassigned", internal: true });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/status$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        const st = body?.status as TicketStatus;
        if (!["OPEN", "WAITING_CUSTOMER", "WAITING_STATION"].includes(st)) fail(400, "Use Escalate, Resolve or Reopen for that");
        if (["RESOLVED", "CLOSED"].includes(t.status)) fail(409, "Reopen the ticket first.");
        t.status = st;
        t.notes.push({ at: Date.now(), byName: who.name, text: `Status: ${st.replace("_", " ").toLowerCase()}${body?.note ? ` – ${body.note}` : ""}`, internal: true });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/priority$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        if (!["URGENT", "HIGH", "NORMAL", "LOW"].includes(body?.priority)) fail(400, "Choose a priority");
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Say why the priority changes" });
        Object.assign(t, { priority: body.priority, ...ticketDeadlines(body.priority, t.openedAt, S.settings) });
        if (t.firstResponseAt) t.firstResponseDueAt = Math.min(t.firstResponseDueAt, t.firstResponseAt);
        S.tasks.filter((x) => x.ticketId === t.id && x.status === "OPEN").forEach((x) => { x.ticketPriority = body.priority; x.dueAt = t.firstResponseDueAt; });
        t.notes.push({ at: Date.now(), byName: who.name, text: `Priority → ${body.priority.toLowerCase()}: ${body.reason.trim()}`, internal: true });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/escalate$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        if (!["STATION", "HQ"].includes(body?.to)) fail(400, "Escalate to the station or HQ");
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Say what you need them to do" });
        if (["RESOLVED", "CLOSED"].includes(t.status)) fail(409, "Reopen the ticket first.");
        Object.assign(t, { escalatedTo: body.to, escalationReason: body.reason.trim(), status: body.to === "HQ" ? "ESCALATED" : "WAITING_STATION" });
        t.notes.push({ at: Date.now(), byName: who.name, text: `Escalated to ${body.to === "HQ" ? "HQ" : `the ${t.officeName} station manager`}: ${body.reason.trim()}`, internal: true });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/resolve$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        if (["RESOLVED", "CLOSED"].includes(t.status)) fail(409, "Already resolved.");
        const contacted = !!t.firstResponseAt || S.interactions.some((i) => i.ticketId === t.id);
        const p = resolveProblems(t, { code: body?.code, note: body?.note, compensationAmount: body?.compensationAmount }, { isSupervisor: who.isSupervisor, contactedCustomer: contacted });
        if (p.length) fail(400, p.join(". ") + ".");
        Object.assign(t, { status: "RESOLVED", resolvedAt: Date.now(), resolutionCode: body.code, resolutionNote: body.note.trim(), compensationAmount: body.compensationAmount ?? null, compensationApprovedByName: body.compensationAmount ? who.name : null });
        t.notes.push({ at: Date.now(), byName: who.name, text: `Resolved: ${body.note.trim()}`, internal: false });
        S.tasks.filter((x) => x.ticketId === t.id && x.status === "OPEN").forEach((x) => Object.assign(x, { status: "DONE", doneAt: Date.now(), doneByName: who.name }));
        if (S.settings.csatEnabled && body.code !== "DUPLICATE") sendSms(t.phone, "tpl-csat", { ticketRef: t.ref }, { id: "system", name: "ParcelFlow" }, { ticketId: t.id, parcelId: t.parcelId, officeId: t.officeId });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/reopen$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        refreshTickets();
        const t = ticketOr404(match[1], who);
        if (t.status === "CLOSED") fail(409, `Closed tickets can't be reopened (more than ${REOPEN_DAYS} days after resolution). Open a new ticket and mention ${t.ref}.`);
        if (t.status !== "RESOLVED") fail(409, "Only a resolved ticket can be reopened.");
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Say why it's being reopened" });
        Object.assign(t, { status: "OPEN", resolvedAt: null, resolutionCode: null, reopenedCount: t.reopenedCount + 1, resolveDueAt: Date.now() + S.settings.sla[t.priority].resolveHours * HOUR_MS, csat: null });
        t.notes.push({ at: Date.now(), byName: who.name, text: `Reopened: ${body.reason.trim()}`, internal: true });
        addTask({ kind: "TICKET", ticketId: t.id, parcelId: t.parcelId, customerName: t.customerName, phone: t.phone, officeId: t.officeId, reason: `${t.ref} reopened: ${body.reason.trim()}`, dueAt: Date.now() + S.settings.sla[t.priority].firstResponseMinutes * MIN_MS, ticketPriority: t.priority });
        return t;
    });
    on("post", new RegExp(`${BASE}/tickets/([^/]+)/csat$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const t = ticketOr404(match[1], who);
        const score = Number(body?.score);
        if (!Number.isInteger(score) || score < 1 || score > 5) fail(400, "Check the highlighted fields", { score: "A whole number from 1 to 5" });
        if (!["RESOLVED", "CLOSED"].includes(t.status)) fail(409, "Satisfaction is recorded after the ticket is resolved.");
        t.csat = { score, comment: body.comment ?? null, at: Date.now() };
        if (score <= 2) t.notes.push({ at: Date.now(), byName: "ParcelFlow", text: `Low satisfaction (${score}/5): supervisor to review`, internal: true });
        return t;
    });

    // Agents, board, reports
    const agentRows = (who: Who, params?: URLSearchParams): AgentRow[] => {
        const since = new Date(); since.setHours(0, 0, 0, 0);
        return inScope(S.agents, who, params).map((a) => {
            const today = S.interactions.filter((i) => i.agentId === a.agentId && i.channel === "CALL" && i.startedAt >= since.getTime());
            const k = kpisOf(today);
            const cur = S.tasks.find((t) => t.id === a.currentTaskId);
            return { agentId: a.agentId, name: a.name, officeId: a.officeId, status: a.status, since: a.since, currentTaskId: a.currentTaskId ?? null, currentCustomer: cur?.customerName ?? (a.status === "ON_CALL" ? "Customer" : null), today: { calls: k.calls, reached: k.reached, handled: new Set(today.map((i) => i.taskId)).size, avgHandleSec: k.avgHandleSec } };
        });
    };
    on("get", new RegExp(`${BASE}/agents$`), ({ params, config }) => agentRows(whoFrom(config), params));
    on("post", new RegExp(`${BASE}/agents/me/status$`), ({ body, config }) => {
        const who = whoFrom(config);
        if (!["AVAILABLE", "BREAK", "OFFLINE", "WRAP_UP"].includes(body?.status)) fail(400, "Choose Available, Break or Offline");
        const a = S.agents.find((x) => x.agentId === who.id) ?? fail(403, "Only call-centre agents have a status.");
        if (a.status !== body.status) a.since = Date.now();
        a.status = body.status;
        if (body.status !== "WRAP_UP") { S.tasks.filter((t) => t.claimedById === who.id && t.status === "OPEN").forEach((t) => Object.assign(t, { claimedById: null, claimedByName: null, claimedAt: null })); a.currentTaskId = null; }
        return agentRows(who).find((x) => x.agentId === who.id);
    });
    on("get", new RegExp(`${BASE}/board$`), ({ params, config }) => {
        const who = whoFrom(config);
        refreshTickets();
        const now = Date.now();
        const open = inScope(S.tasks.filter((t) => t.status === "OPEN"), who, params);
        const kinds = Object.keys(TASK_KIND_LABEL) as TaskKind[];
        const queue = kinds.map((kind) => {
            const l = open.filter((t) => t.kind === kind);
            return { kind, open: l.length, workable: l.filter((t) => isWorkable(t, now, "", S.settings)).length, overdue: l.filter((t) => !["PRE_DELIVERY", "FOLLOW_UP"].includes(kind) && t.dueAt < now).length, oldestAt: l.length ? Math.min(...l.map((t) => t.createdAt)) : null };
        });
        const tks = inScope(S.tickets, who, params).filter((t) => !["RESOLVED", "CLOSED"].includes(t.status));
        const cats = new Map<TicketCategory, number>();
        tks.forEach((t) => cats.set(t.category, (cats.get(t.category) ?? 0) + 1));
        const since = new Date(); since.setHours(0, 0, 0, 0);
        const todayIx = inScope(S.interactions, who, params).filter((i) => i.startedAt >= since.getTime());
        const hourly = Array.from({ length: 12 }, (_, k) => k + 8).map((hour) => {
            const l = todayIx.filter((i) => i.channel === "CALL" && new Date(i.startedAt).getHours() === hour);
            return { hour, calls: l.length, reached: l.filter((i) => i.reached).length };
        });
        const agents = agentRows(who, params);
        const alerts: string[] = [];
        const urgentLate = tks.filter((t) => t.priority === "URGENT" && firstResponseState(t, now) === "BREACHED").length;
        if (urgentLate) alerts.push(`${urgentLate} urgent complaint${urgentLate > 1 ? "s" : ""} past the first-response time`);
        const failedOld = open.filter((t) => t.kind === "FAILED_DELIVERY" && now - t.createdAt > 30 * MIN_MS).length;
        if (failedOld) alerts.push(`${failedOld} failed deliver${failedOld > 1 ? "ies" : "y"} waiting over 30 minutes`);
        const overdueCb = open.filter((t) => t.kind === "CALLBACK" && t.dueAt < now - 15 * MIN_MS).length;
        if (overdueCb) alerts.push(`${overdueCb} callback${overdueCb > 1 ? "s" : ""} more than 15 minutes late`);
        if (!agents.some((a) => a.status === "AVAILABLE" || a.status === "ON_CALL")) alerts.push("No agents available");
        agents.filter((a) => a.status === "BREAK" && now - a.since > 30 * MIN_MS).forEach((a) => alerts.push(`${a.name} has been on break ${Math.round((now - a.since) / MIN_MS)} minutes`));
        return {
            at: now, queue,
            tickets: { open: tks.length, atRisk: tks.filter((t) => slaState(t, now) === "AT_RISK").length, breached: tks.filter((t) => slaState(t, now) === "BREACHED").length, unassigned: tks.filter((t) => !t.assignedToId).length, responseOverdue: tks.filter((t) => firstResponseState(t, now) === "BREACHED").length, byCategory: [...cats].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count) },
            agents, today: kpisOf(todayIx, { csat: S.tickets.filter((t) => t.csat && t.csat.at >= since.getTime()).map((t) => t.csat!.score) }), hourly, alerts,
        };
    });
    on("get", new RegExp(`${BASE}/reports$`), ({ params, config }) => {
        const who = whoFrom(config);
        const from = Number(params.get("from")) || Date.now() - 7 * DAY_MS;
        const to = Number(params.get("to")) || Date.now();
        const agentFilter = who.isAgent ? who.id : params.get("agentId");
        const ix = inScope(S.interactions, who, params).filter((i) => i.startedAt >= from && i.startedAt <= to && (!agentFilter || i.agentId === agentFilter));
        const tks = inScope(S.tickets, who, params).filter((t) => t.openedAt >= from && t.openedAt <= to);
        const resolved = inScope(S.tickets, who, params).filter((t) => t.resolvedAt && t.resolvedAt >= from && t.resolvedAt <= to);
        const csatOf = (l: Ticket[]) => l.filter((t) => t.csat).map((t) => t.csat!.score);
        const qaOf = (aid?: string) => S.qa.filter((q) => q.at >= from && q.at <= to && (!aid || q.agentId === aid)).map((q) => q.total);
        const failedOf = (l: Interaction[]) => {
            const byTask = new Map<string, boolean>();
            l.filter((i) => i.taskKind === "FAILED_DELIVERY" && i.taskId).forEach((i) => byTask.set(i.taskId!, (byTask.get(i.taskId!) ?? false) || ["CONFIRMED_HOME", "CHOSE_PICKUP", "RESCHEDULED", "ADDRESS_UPDATED"].includes(i.disposition ?? "")));
            return { total: byTask.size, recovered: [...byTask.values()].filter(Boolean).length };
        };
        // Everyone who handled this station's contacts in the period (agents from other stations included), plus its own agents.
        const people = new Map<string, string>();
        inScope(S.agents, who, params).filter((a) => !agentFilter || a.agentId === agentFilter).forEach((a) => people.set(a.agentId, a.name));
        ix.forEach((i) => { if (i.agentId !== "system") people.set(i.agentId, i.agentName); });
        const agents = [...people].map(([agentId, name]) => ({ agentId, name })).map((a) => {
            const mine = ix.filter((i) => i.agentId === a.agentId);
            return { agentId: a.agentId, name: a.name, qaCount: qaOf(a.agentId).length, ...kpisOf(mine, { csat: csatOf(resolved.filter((t) => t.assignedToId === a.agentId)), qa: qaOf(a.agentId), failed: failedOf(mine) }) };
        });
        const days: { date: string; calls: number; reached: number; tickets: number; resolved: number }[] = [];
        for (let t = from - (from % DAY_MS); t <= to; t += DAY_MS) {
            const date = new Date(t).toISOString().slice(0, 10);
            const inDay = <T,>(l: T[], at: (x: T) => number | null | undefined) => l.filter((x) => { const v = at(x); return v != null && v >= t && v < t + DAY_MS; });
            const calls = inDay(ix, (i) => i.startedAt).filter((i) => i.channel === "CALL");
            days.push({ date, calls: calls.length, reached: calls.filter((i) => i.reached).length, tickets: inDay(tks, (x) => x.openedAt).length, resolved: inDay(resolved, (x) => x.resolvedAt).length });
        }
        const disp = new Map<DispositionCode, number>();
        ix.filter((i) => i.disposition).forEach((i) => disp.set(i.disposition!, (disp.get(i.disposition!) ?? 0) + 1));
        const cats = [...new Set([...tks, ...resolved].map((t) => t.category))].map((category) => ({
            category, opened: tks.filter((t) => t.category === category).length, resolved: resolved.filter((t) => t.category === category).length,
            slaMet: resolved.filter((t) => t.category === category && t.resolvedAt! <= t.resolveDueAt).length,
        }));
        const fr = [...tks, ...resolved].filter((t, k, l) => l.indexOf(t) === k && t.firstResponseAt);
        return {
            from, to, total: kpisOf(ix, { csat: csatOf(resolved), qa: qaOf(agentFilter ?? undefined), failed: failedOf(ix) }), agents, days,
            dispositions: [...disp].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count), ticketCategories: cats,
            sla: { resolved: resolved.length, met: resolved.filter((t) => t.resolvedAt! <= t.resolveDueAt).length, firstResponseMet: fr.filter((t) => t.firstResponseAt! <= t.firstResponseDueAt).length, firstResponseTotal: fr.length },
        };
    });

    // QA
    on("get", new RegExp(`${BASE}/qa$`), ({ params, config }) => {
        const who = whoFrom(config);
        const agentId = who.isAgent ? who.id : params.get("agentId");
        return inScope(S.qa, who, params).filter((q) => (!agentId || q.agentId === agentId) && (!params.get("status") || q.status === params.get("status"))).sort((a, b) => b.at - a.at);
    });
    on("get", new RegExp(`${BASE}/qa/sample$`), ({ params, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "pick calls for review");
        const reviewed = new Set(S.qa.map((q) => q.interactionId));
        const week = Date.now() - 7 * DAY_MS;
        const pool = inScope(S.interactions, who, params).filter((i) => i.channel === "CALL" && i.reached && i.startedAt >= week && !reviewed.has(i.id));
        const out: Interaction[] = [];
        for (const a of inScope(S.agents, who, params)) {
            const done = S.qa.filter((q) => q.agentId === a.agentId && q.at >= week).length;
            const mine = pool.filter((i) => i.agentId === a.agentId);
            // Spread across outcomes: one of each disposition first, then the rest.
            const seen = new Set<string>();
            const spread = [...mine.filter((i) => { const k = i.disposition ?? ""; if (seen.has(k)) return false; seen.add(k); return true; }), ...mine];
            out.push(...[...new Set(spread)].slice(0, Math.max(0, S.settings.qaPerAgentWeekly - done)));
        }
        return out;
    });
    on("post", new RegExp(`${BASE}/qa$`), ({ body, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "review calls");
        const ix = S.interactions.find((i) => i.id === body?.interactionId) ?? fail(404, "Call not found");
        if (who.officeScope && ix.officeId !== who.officeScope) fail(403, "That call belongs to another station.");
        if (ix.agentId === who.id) fail(403, "You can't review your own call.");
        if (S.qa.some((q) => q.interactionId === ix.id)) fail(409, "This call has already been reviewed.");
        const p = qaProblems({ scores: body.scores ?? [], criticalFail: !!body.criticalFail, comments: String(body.comments ?? "") });
        if (p.length) fail(400, p.join(". ") + ".");
        const r: QaReview = { id: id("qa"), interactionId: ix.id, agentId: ix.agentId, agentName: ix.agentName, officeId: ix.officeId, reviewerName: who.name, at: Date.now(), scores: body.scores, criticalFail: !!body.criticalFail, total: qaTotal(body.scores, !!body.criticalFail), comments: body.comments.trim(), status: "SUBMITTED" };
        S.qa.unshift(r);
        return r;
    });
    const qa404 = (qid: string) => S.qa.find((q) => q.id === qid) ?? fail(404, "Review not found");
    on("post", new RegExp(`${BASE}/qa/([^/]+)/acknowledge$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const q = qa404(match[1]);
        if (q.agentId !== who.id) fail(403, "Only the agent reviewed can acknowledge it.");
        if (q.status !== "SUBMITTED") fail(409, "Already answered.");
        return Object.assign(q, { status: "ACKNOWLEDGED", agentComment: String(body?.comment ?? "").trim() || null });
    });
    on("post", new RegExp(`${BASE}/qa/([^/]+)/dispute$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const q = qa404(match[1]);
        if (q.agentId !== who.id) fail(403, "Only the agent reviewed can dispute it.");
        if (q.status !== "SUBMITTED") fail(409, "You can dispute a review only before acknowledging it.");
        if (!String(body?.note ?? "").trim()) fail(400, "Check the highlighted fields", { note: "Say which part you disagree with and why" });
        return Object.assign(q, { status: "DISPUTED", disputeNote: body.note.trim() });
    });
    on("post", new RegExp(`${BASE}/qa/([^/]+)/decide$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "decide a QA dispute");
        const q = qa404(match[1]);
        if (q.status !== "DISPUTED") fail(409, "Only a disputed review can be decided.");
        if (q.reviewerName === who.name) fail(403, "Another supervisor must decide a dispute on your own review.");
        if (!String(body?.note ?? "").trim()) fail(400, "Check the highlighted fields", { note: "Explain the decision" });
        if (body.outcome === "REVISED") {
            const p = qaProblems({ scores: body.scores ?? [], criticalFail: !!body.criticalFail, comments: q.comments });
            if (p.length) fail(400, p.join(". ") + ".");
            Object.assign(q, { scores: body.scores, criticalFail: !!body.criticalFail, total: qaTotal(body.scores, !!body.criticalFail) });
        } else if (body.outcome !== "UPHELD") fail(400, "Choose upheld or revised");
        return Object.assign(q, { status: body.outcome, decisionNote: body.note.trim(), decidedByName: who.name });
    });

    // Knowledge and templates
    on("get", new RegExp(`${BASE}/articles$`), ({ params, config }) => {
        whoFrom(config);
        const kind = params.get("kind");
        const list = S.articles.filter((a) => !kind || a.kind === kind);
        return params.get("q") ? searchArticles(list, params.get("q")!) : list.slice().sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
    });
    const articleProblems = (b: any) => {
        const e: Record<string, string> = {};
        if (!["SCRIPT", "ANSWER", "POLICY"].includes(b?.kind)) e.kind = "Choose the type";
        if (!String(b?.title ?? "").trim()) e.title = "Give it a title";
        if (String(b?.body ?? "").trim().length < 20) e.body = "Write the content (at least a sentence)";
        return e;
    };
    on("post", new RegExp(`${BASE}/articles$`), ({ body, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "edit the knowledge base");
        fields(articleProblems(body));
        const a: Article = { id: id("kb"), kind: body.kind, title: body.title.trim(), body: body.body.trim(), tags: (body.tags ?? []).map((t: string) => t.trim()).filter(Boolean), forKinds: body.forKinds ?? undefined, updatedAt: Date.now(), updatedByName: who.name };
        S.articles.push(a);
        return a;
    });
    on("put", new RegExp(`${BASE}/articles/([^/]+)$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        supervisorOnly(who, "edit the knowledge base");
        fields(articleProblems(body));
        const a = S.articles.find((x) => x.id === match[1]) ?? fail(404, "Not found");
        return Object.assign(a, { kind: body.kind, title: body.title.trim(), body: body.body.trim(), tags: body.tags ?? [], forKinds: body.forKinds ?? a.forKinds, updatedAt: Date.now(), updatedByName: who.name });
    });
    on("delete", new RegExp(`${BASE}/articles/([^/]+)$`), ({ match, config }) => {
        supervisorOnly(whoFrom(config), "edit the knowledge base");
        S.articles = S.articles.filter((a) => a.id !== match[1]);
        return { ok: true };
    });
    on("get", new RegExp(`${BASE}/templates$`), ({ config }) => { whoFrom(config); return S.templates; });
    on("post", new RegExp(`${BASE}/templates$`), ({ body, config }) => {
        supervisorOnly(whoFrom(config), "edit message templates");
        fields(templateProblems(body ?? {}));
        const t: MessageTemplate = { id: id("tpl"), name: body.name.trim(), channel: body.channel === "WHATSAPP" ? "WHATSAPP" : "SMS", body: body.body.trim(), useFor: body.useFor };
        S.templates.push(t);
        return t;
    });
    on("put", new RegExp(`${BASE}/templates/([^/]+)$`), ({ match, body, config }) => {
        supervisorOnly(whoFrom(config), "edit message templates");
        fields(templateProblems(body ?? {}));
        const t = S.templates.find((x) => x.id === match[1]) ?? fail(404, "Not found");
        return Object.assign(t, { name: body.name.trim(), channel: body.channel, body: body.body.trim(), useFor: body.useFor ?? t.useFor });
    });
    on("delete", new RegExp(`${BASE}/templates/([^/]+)$`), ({ match, config }) => {
        supervisorOnly(whoFrom(config), "edit message templates");
        if (["tpl-missed", "tpl-confirm", "tpl-pickup", "tpl-location", "tpl-storage", "tpl-ticket", "tpl-csat"].includes(match[1])) fail(409, "This template is used by automatic messages. Edit it instead.");
        S.templates = S.templates.filter((t) => t.id !== match[1]);
        return { ok: true };
    });
};
