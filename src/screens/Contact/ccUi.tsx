/** Small pieces shared by the contact-centre screens. */
import { useMemo, useState } from "react";
import { Send } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService, { type ParcelSummary } from "../../services/contactService";
import {
    TASK_KIND_LABEL, TICKET_PRIORITY_LABEL, TICKET_STATUS_LABEL, renderTemplate, smsSegments, unfilledFields, slaState, firstResponseState, fmtDuration,
    type Channel, type MessageTemplate, type SlaState, type TaskKind, type Ticket, type TicketPriority, type TicketStatus, type TemplateField,
} from "../../utils/ccRules";
import { Btn, Field, Pill, Select, TextArea, useLoad, useSubmit, type Tone } from "../Fleet/fleetUi";

export const KIND_TONE: Record<TaskKind | "INBOUND", Tone> = {
    FAILED_DELIVERY: "red", TICKET: "orange", CALLBACK: "blue", ADDRESS_FIX: "amber", PRE_DELIVERY: "green", STORAGE_REMINDER: "amber", FOLLOW_UP: "gray", INBOUND: "blue",
};
export const KindPill = ({ kind }: { kind: TaskKind | "INBOUND" }) => <Pill tone={KIND_TONE[kind]}>{kind === "INBOUND" ? "Inbound" : TASK_KIND_LABEL[kind]}</Pill>;

export const PRIORITY_TONE: Record<TicketPriority, Tone> = { URGENT: "red", HIGH: "orange", NORMAL: "blue", LOW: "gray" };
export const PriorityPill = ({ p }: { p: TicketPriority }) => <Pill tone={PRIORITY_TONE[p]}>{TICKET_PRIORITY_LABEL[p]}</Pill>;
export const STATUS_TONE: Record<TicketStatus, Tone> = { OPEN: "orange", WAITING_CUSTOMER: "blue", WAITING_STATION: "amber", ESCALATED: "red", RESOLVED: "green", CLOSED: "gray" };
export const TicketStatusPill = ({ s }: { s: TicketStatus }) => <Pill tone={STATUS_TONE[s]}>{TICKET_STATUS_LABEL[s]}</Pill>;

const SLA_TONE: Record<SlaState, Tone> = { MET: "green", OK: "gray", AT_RISK: "amber", BREACHED: "red" };
/** Resolution deadline (and first-response deadline while it's still pending). */
export const SlaPill = ({ t, now = Date.now() }: { t: Ticket; now?: number }) => {
    const s = slaState(t, now);
    const fr = firstResponseState(t, now);
    if (!t.firstResponseAt && (fr === "BREACHED" || fr === "AT_RISK") && !["RESOLVED", "CLOSED"].includes(t.status))
        return <Pill tone={SLA_TONE[fr]} title="First response deadline">{fr === "BREACHED" ? `Response ${fmtDuration(now - t.firstResponseDueAt)} late` : `Respond in ${fmtDuration(t.firstResponseDueAt - now)}`}</Pill>;
    if (s === "MET") return <Pill tone="green">On time</Pill>;
    if (["RESOLVED", "CLOSED"].includes(t.status)) return <Pill tone="red">Resolved late</Pill>;
    if (s === "BREACHED") return <Pill tone="red" title="Resolution deadline">{fmtDuration(now - t.resolveDueAt)} overdue</Pill>;
    return <Pill tone={SLA_TONE[s]} title="Resolution deadline">{fmtDuration(t.resolveDueAt - now)} left</Pill>;
};

export const secs = (s?: number | null) => (s == null ? "—" : s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`);

/** Template fields from a parcel. */
export const varsFor = (p: ParcelSummary | null | undefined, extra: Partial<Record<TemplateField, string | number | null | undefined>> = {}) => ({
    customerName: (p?.role === "SENDER" ? p?.senderName : p?.receiverName)?.split(" ")[0],
    parcelId: p?.parcelId,
    stationName: p?.officeName,
    trackingLink: p?.trackingLink,
    locationLink: p?.trackingLink ? `${p.trackingLink}&share=location` : undefined,
    amount: p ? ((p.deliveryFee ?? 0) + (p.inboundFee ?? 0) + (p.storageFee ?? 0)).toFixed(2) : undefined,
    ...extra,
});

/** Pick a template, fill in the parcel details, edit, send by SMS or WhatsApp. */
export const MessageComposer = ({ phone, parcel, ticketId, ticketRef, taskId, agentName, suggest, onSent }: {
    phone: string; parcel?: ParcelSummary | null; ticketId?: string | null; ticketRef?: string; taskId?: string | null; agentName: string;
    /** Template ids or uses to put first. */
    suggest?: string[]; onSent?: () => void;
}) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const templates = useLoad(() => contactService.templates(), []);
    const [tplId, setTplId] = useState("");
    const [channel, setChannel] = useState<Channel>("SMS");
    const [body, setBody] = useState("");
    const list = useMemo(() => {
        const l = templates.data ?? [];
        const rank = (t: MessageTemplate) => (suggest?.some((s) => s === t.id || t.useFor?.includes(s as never)) ? 0 : 1);
        return [...l].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    }, [templates.data, suggest]);
    const pick = (id: string) => {
        setTplId(id);
        const t = list.find((x) => x.id === id);
        if (!t) return;
        setChannel(t.channel);
        setBody(renderTemplate(t.body, varsFor(parcel, { agentName, ticketRef })));
    };
    const missing = unfilledFields(body);
    const send = async () => {
        const ok = await run(() => contactService.sendMessage({ phone, channel, body, parcelId: parcel?.parcelId ?? null, ticketId: ticketId ?? null, taskId: taskId ?? null, templateId: tplId || null }), showToast, channel === "SMS" ? "SMS sent" : "WhatsApp message sent");
        if (ok) { setBody(""); setTplId(""); onSent?.(); }
    };
    return (
        <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Template" className="sm:col-span-2">
                    <Select value={tplId} onChange={(e) => pick(e.target.value)}>
                        <option value="">Write your own…</option>
                        {list.map((t) => <option key={t.id} value={t.id}>{t.name}{t.channel === "WHATSAPP" ? " (WhatsApp)" : ""}</option>)}
                    </Select>
                </Field>
                <Field label="Send by">
                    <Select value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                        <option value="SMS">SMS</option>
                        <option value="WHATSAPP">WhatsApp</option>
                    </Select>
                </Field>
            </div>
            <Field label={`Message to ${phone}`} error={missing.length ? `Fill in ${missing.map((m) => `{{${m}}}`).join(", ")} before sending` : undefined}
                hint={channel === "SMS" ? `${body.length} characters · ${smsSegments(body)} SMS part${smsSegments(body) > 1 ? "s" : ""}` : "WhatsApp: outside the 24-hour reply window only approved templates are delivered."}>
                <TextArea rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <div className="flex justify-end"><Btn onClick={send} disabled={busy || !body.trim() || missing.length > 0}><Send className="h-4 w-4" />Send</Btn></div>
        </div>
    );
};

/** Tiny horizontal bar for in-table numbers. */
export const Bar = ({ value, max, tone = "orange" }: { value: number; max: number; tone?: "orange" | "green" | "gray" }) => (
    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
        <div className={`h-full rounded-full ${tone === "green" ? "bg-emerald-500" : tone === "gray" ? "bg-gray-400" : "bg-[#ea690c]"}`} style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
    </div>
);
