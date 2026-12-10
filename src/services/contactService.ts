/**
 * Contact centre API (docs/CONTACT_CENTRE_BACKEND_SPEC.md). One base path for everyone:
 * /api-call-center/contact. The server scopes by role: CALLER agents (their own work and all stations' queues,
 * as configured), MANAGER (their station, supervisor actions), ADMIN (all stations).
 */
import axios, { type AxiosInstance } from "axios";
import { API_ENDPOINTS } from "../config/api";
import authService from "./authService";
import type { Result } from "./fleetService";
import type {
    AgentStatus, Article, CcKpis, CcSettings, CcTask, DispositionCode, DispositionField, Interaction, MessageTemplate, Priority, QaReview,
    ResolutionCode, Ticket, TicketCategory, TicketPriority, TicketStatus, Channel, TaskKind,
} from "../utils/ccRules";

export type { Result };

export interface QueueItem extends CcTask { priority: Priority; workable: boolean; waitReason?: string | null }
export interface QueueResponse {
    items: QueueItem[];
    counts: Partial<Record<TaskKind, number>>;
    /** Items waiting for a retry time or calling hours. */
    waiting: number;
    mine: number;
}

/** Everything about one customer (by phone): their parcels as receiver or sender, contacts, tickets and open work. */
export interface Customer360 {
    phone: string;
    name: string | null;
    parcels: ParcelSummary[];
    interactions: Interaction[];
    tickets: Ticket[];
    openTasks: CcTask[];
    /** Agent-visible flags: e.g. "3 failed deliveries in 30 days", "Complained twice this month". */
    flags: string[];
}
export interface ParcelSummary {
    parcelId: string;
    role: "RECEIVER" | "SENDER";
    receiverName?: string;
    receiverPhone?: string;
    senderName?: string;
    senderPhone?: string;
    description?: string;
    officeId?: string;
    officeName?: string;
    status: string;
    statusLabel: string;
    homeDelivery: boolean;
    address?: string | null;
    locationName?: string | null;
    hasPin: boolean;
    deliveryFee?: number | null;
    inboundFee?: number | null;
    storageFee?: number | null;
    codAmount?: number | null;
    paid?: boolean;
    shelf?: string | null;
    riderName?: string | null;
    riderPhone?: string | null;
    preferredDeliveryDate?: string | null;
    registeredAt?: number;
    updatedAt?: number;
    trackingLink?: string;
    /** Status history for the timeline. */
    events: { at: number; text: string }[];
}

export interface AgentRow {
    agentId: string;
    name: string;
    officeId?: string;
    status: AgentStatus;
    since: number;
    currentTaskId?: string | null;
    currentCustomer?: string | null;
    today: { calls: number; reached: number; handled: number; avgHandleSec: number | null };
}

export interface BoardResponse {
    at: number;
    queue: { kind: TaskKind; open: number; workable: number; overdue: number; oldestAt: number | null }[];
    tickets: { open: number; atRisk: number; breached: number; unassigned: number; responseOverdue: number; byCategory: { category: TicketCategory; count: number }[] };
    agents: AgentRow[];
    today: CcKpis;
    hourly: { hour: number; calls: number; reached: number }[];
    alerts: string[];
}

export interface ReportResponse {
    from: number;
    to: number;
    total: CcKpis;
    agents: (CcKpis & { agentId: string; name: string; qaCount: number })[];
    days: { date: string; calls: number; reached: number; tickets: number; resolved: number }[];
    dispositions: { code: DispositionCode; count: number }[];
    ticketCategories: { category: TicketCategory; opened: number; resolved: number; slaMet: number }[];
    sla: { resolved: number; met: number; firstResponseMet: number; firstResponseTotal: number };
}

export interface AttemptInput {
    startedAt: number;
    endedAt: number;
    disposition: DispositionCode;
    fields?: Partial<Record<DispositionField, string>>;
    notes?: string;
    complaintCategory?: TicketCategory;
    /** Number actually dialled (main or alternative). */
    phoneUsed?: string;
}
export interface AttemptResult {
    task: CcTask;
    interaction: Interaction;
    /** Created by the outcome: a callback, ticket or follow-up. */
    created: { kind: "TICKET" | "TASK" | "SMS"; id?: string; text: string }[];
    nextRetryAt?: number | null;
}

const make = (baseURL: string) => {
    const c = axios.create({ baseURL, headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" }, timeout: 30000 });
    c.interceptors.request.use((config) => {
        const token = authService.getToken();
        if (token) config.headers.Authorization = `Bearer ${token}`;
        return config;
    });
    return c;
};

const failure = (e: any): Result<never> => {
    const status = e?.response?.status;
    const body = e?.response?.data;
    if (!e?.response) return { success: false, message: "Couldn't reach the server. Check your connection and try again." };
    if (status === 401) {
        authService.logout();
        return { success: false, status, message: "Your session has expired. Please log in again." };
    }
    if (status === 403) return { success: false, status, message: body?.message || "You don't have permission to do that." };
    if (status === 404) return { success: false, status, message: body?.message || "The contact centre isn't available on the server yet." };
    const fieldErrors = status === 400 && body?.data && typeof body.data === "object" ? (body.data as Record<string, string>) : undefined;
    return { success: false, status, message: body?.message || "Something went wrong.", fieldErrors };
};

class ContactService {
    private c: AxiosInstance = make(`${API_ENDPOINTS.CALL_CENTER}/contact`);

    private async call<T>(method: "get" | "post" | "put" | "delete", path: string, body?: unknown, params?: Record<string, unknown>): Promise<Result<T>> {
        try {
            const clean = params ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")) : undefined;
            const r = method === "get" || method === "delete" ? await this.c[method]<T>(path, { params: clean }) : await this.c[method]<T>(path, body, { params: clean });
            const d: any = r.data;
            return { success: true, data: (d && typeof d === "object" && !Array.isArray(d) && "data" in d && ("message" in d || "success" in d) ? d.data : d) as T };
        } catch (e) {
            return failure(e);
        }
    }

    // Settings
    getSettings = () => this.call<CcSettings>("get", "/settings");
    saveSettings = (s: CcSettings) => this.call<CcSettings>("put", "/settings", s);

    // Queue and work
    queue = (p: { officeId?: string; kind?: TaskKind; mine?: boolean } = {}) => this.call<QueueResponse>("get", "/queue", undefined, p);
    /** Claims the best workable item (or a given one) for this agent. */
    next = (p: { officeId?: string; kind?: TaskKind } = {}) => this.call<QueueItem | null>("post", "/queue/next", {}, p);
    claim = (taskId: string) => this.call<CcTask>("post", `/tasks/${taskId}/claim`, {});
    release = (taskId: string) => this.call<CcTask>("post", `/tasks/${taskId}/release`, {});
    attempt = (taskId: string, a: AttemptInput) => this.call<AttemptResult>("post", `/tasks/${taskId}/attempt`, a);
    createTask = (t: { kind: "CALLBACK" | "FOLLOW_UP"; phone: string; customerName: string; parcelId?: string | null; ticketId?: string | null; dueAt: number; reason: string; officeId?: string }) =>
        this.call<CcTask>("post", "/tasks", t);
    cancelTask = (taskId: string, reason: string) => this.call<CcTask>("post", `/tasks/${taskId}/cancel`, { reason });

    // Customers and parcels
    lookup = (q: string) => this.call<{ phone: string; name: string | null; parcelIds: string[] }[]>("get", "/lookup", undefined, { q });
    customer = (phone: string) => this.call<Customer360>("get", `/customers/${encodeURIComponent(phone)}`);
    /** An inbound call or walk-in contact not tied to a queue item. */
    logInbound = (i: { phone: string; customerName?: string; parcelId?: string | null; startedAt: number; endedAt: number; disposition: DispositionCode; fields?: Partial<Record<DispositionField, string>>; notes?: string; complaintCategory?: TicketCategory }) =>
        this.call<AttemptResult>("post", "/interactions/inbound", i);
    sendMessage = (m: { phone: string; channel: Channel; body: string; parcelId?: string | null; ticketId?: string | null; taskId?: string | null; templateId?: string | null }) =>
        this.call<Interaction>("post", "/messages", m);

    // Tickets
    tickets = (p: { status?: TicketStatus | "ACTIVE"; mine?: boolean; category?: TicketCategory; officeId?: string; q?: string } = {}) => this.call<Ticket[]>("get", "/tickets", undefined, p);
    ticket = (id: string) => this.call<Ticket & { interactions: Interaction[] }>("get", `/tickets/${id}`);
    openTicket = (t: { category: TicketCategory; priority?: TicketPriority; summary: string; phone: string; customerName: string; parcelId?: string | null; channel: Ticket["channel"]; officeId?: string }) =>
        this.call<Ticket>("post", "/tickets", t);
    /** `contacted`: the agent spoke to the customer (counts as the first response and is logged as a call). */
    addNote = (id: string, text: string, internal: boolean, contacted = false) => this.call<Ticket>("post", `/tickets/${id}/notes`, { text, internal, contacted });
    assignTicket = (id: string, agentId: string | null) => this.call<Ticket>("post", `/tickets/${id}/assign`, { agentId });
    setTicketStatus = (id: string, status: TicketStatus, note?: string) => this.call<Ticket>("post", `/tickets/${id}/status`, { status, note });
    setTicketPriority = (id: string, priority: TicketPriority, reason: string) => this.call<Ticket>("post", `/tickets/${id}/priority`, { priority, reason });
    escalate = (id: string, to: "STATION" | "HQ", reason: string) => this.call<Ticket>("post", `/tickets/${id}/escalate`, { to, reason });
    resolve = (id: string, r: { code: ResolutionCode; note: string; compensationAmount?: number | null }) => this.call<Ticket>("post", `/tickets/${id}/resolve`, r);
    reopen = (id: string, reason: string) => this.call<Ticket>("post", `/tickets/${id}/reopen`, { reason });
    /** Satisfaction score from the customer's SMS reply (the backend's SMS webhook) or entered on a call. */
    recordCsat = (id: string, score: number, comment?: string) => this.call<Ticket>("post", `/tickets/${id}/csat`, { score, comment });

    // Agents and supervision
    agents = (p: { officeId?: string } = {}) => this.call<AgentRow[]>("get", "/agents", undefined, p);
    setMyStatus = (status: AgentStatus) => this.call<AgentRow>("post", "/agents/me/status", { status });
    board = (p: { officeId?: string } = {}) => this.call<BoardResponse>("get", "/board", undefined, p);
    reports = (p: { from: number; to: number; officeId?: string; agentId?: string }) => this.call<ReportResponse>("get", "/reports", undefined, p);
    interactions = (p: { agentId?: string; from?: number; to?: number; reached?: boolean; reviewed?: boolean; officeId?: string } = {}) => this.call<Interaction[]>("get", "/interactions", undefined, p);

    // QA
    qaReviews = (p: { agentId?: string; status?: string; officeId?: string } = {}) => this.call<QaReview[]>("get", "/qa", undefined, p);
    /** A fair random sample of calls to review this week, spread across agents and outcomes. */
    qaSample = (p: { officeId?: string } = {}) => this.call<Interaction[]>("get", "/qa/sample", undefined, p);
    submitQa = (r: { interactionId: string; scores: { key: string; score: number; note?: string }[]; criticalFail: boolean; comments: string }) => this.call<QaReview>("post", "/qa", r);
    acknowledgeQa = (id: string, comment?: string) => this.call<QaReview>("post", `/qa/${id}/acknowledge`, { comment });
    disputeQa = (id: string, note: string) => this.call<QaReview>("post", `/qa/${id}/dispute`, { note });
    decideQa = (id: string, d: { outcome: "UPHELD" | "REVISED"; note: string; scores?: { key: string; score: number; note?: string }[]; criticalFail?: boolean }) =>
        this.call<QaReview>("post", `/qa/${id}/decide`, d);

    // Knowledge, scripts and templates
    articles = (p: { q?: string; kind?: string } = {}) => this.call<Article[]>("get", "/articles", undefined, p);
    saveArticle = (a: Partial<Article> & Pick<Article, "kind" | "title" | "body" | "tags">) =>
        a.id ? this.call<Article>("put", `/articles/${a.id}`, a) : this.call<Article>("post", "/articles", a);
    deleteArticle = (id: string) => this.call<{ ok: true }>("delete", `/articles/${id}`);
    templates = () => this.call<MessageTemplate[]>("get", "/templates");
    saveTemplate = (t: Partial<MessageTemplate> & Pick<MessageTemplate, "name" | "channel" | "body">) =>
        t.id ? this.call<MessageTemplate>("put", `/templates/${t.id}`, t) : this.call<MessageTemplate>("post", "/templates", t);
    deleteTemplate = (id: string) => this.call<{ ok: true }>("delete", `/templates/${id}`);
}

export const contactService = new ContactService();
export default contactService;
