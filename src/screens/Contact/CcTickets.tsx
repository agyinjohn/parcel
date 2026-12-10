/**
 * Complaints: every ticket has a first-response and a resolution deadline by priority, an owner, notes (internal or
 * shared with the customer), escalation to the station or HQ, a resolution code, and a satisfaction score.
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpRight, Plus, RotateCcw, Star } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService from "../../services/contactService";
import {
    RESOLUTION_LABEL, STATION_CATEGORIES, TICKET_CATEGORY_LABEL, TICKET_PRIORITY_LABEL, TICKET_STATUS_LABEL, CATEGORY_PRIORITY, REOPEN_DAYS, DAY_MS, normPhone,
    resolveProblems, ticketProblems, dispositionDef,
    type ResolutionCode, type Ticket, type TicketCategory, type TicketPriority, type TicketStatus,
} from "../../utils/ccRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, dayTime, money, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";
import { MessageComposer, PriorityPill, SlaPill, TicketStatusPill } from "./ccUi";

const CATS = Object.keys(TICKET_CATEGORY_LABEL) as TicketCategory[];
const PRIOS = Object.keys(TICKET_PRIORITY_LABEL) as TicketPriority[];

export const CcTickets = () => {
    const { officeId } = useCc();
    const [params, setParams] = useSearchParams();
    const [status, setStatus] = useState<TicketStatus | "ACTIVE" | "">("ACTIVE");
    const [mine, setMine] = useState(false);
    const [category, setCategory] = useState<TicketCategory | "">("");
    const [q, setQ] = useState("");
    const [qq, setQq] = useState("");
    useEffect(() => { const t = setTimeout(() => setQq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
    const list = useLoad(() => contactService.tickets({ status: status || undefined, mine, category: category || undefined, officeId, q: qq || undefined }), [status, mine, category, officeId, qq]);
    const [creating, setCreating] = useState(false);
    const openId = params.get("ticket");
    const openTicket = (id: string | null) => { const n = new URLSearchParams(params); if (id) n.set("ticket", id); else n.delete("ticket"); setParams(n); };
    const now = Date.now();
    const rows = list.data ?? [];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
                <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as TicketStatus | "ACTIVE" | "")} className="!mt-0 w-auto">
                    <option value="ACTIVE">Not resolved</option>
                    <option value="">All</option>
                    {(Object.keys(TICKET_STATUS_LABEL) as TicketStatus[]).map((s) => <option key={s} value={s}>{TICKET_STATUS_LABEL[s]}</option>)}
                </Select>
                <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as TicketCategory | "")} className="!mt-0 w-auto">
                    <option value="">All types</option>
                    {CATS.map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABEL[c]}</option>)}
                </Select>
                <Input aria-label="Search tickets" placeholder="Ref, name, phone or parcel" value={q} onChange={(e) => setQ(e.target.value)} className="!mt-0 w-56" />
                <div className="pb-2"><Check checked={mine} onChange={setMine}>Mine only</Check></div>
                <Btn className="ml-auto" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New complaint</Btn>
            </div>
            <Card>
                {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : !rows.length ? <Empty>No complaints match.</Empty> : (
                    <Table head={["Ref", "Customer", "Type", "Priority", "Status", "Deadline", "Owner", "Opened"]}>
                        {rows.map((t) => (
                            <tr key={t.id} onClick={() => openTicket(t.id)} className="cursor-pointer hover:bg-gray-50">
                                <td className="px-3 py-2 font-mono text-xs">{t.ref}{t.reopenedCount > 0 && <span className="ml-1 text-amber-700" title="Reopened">↺</span>}</td>
                                <td className="px-3 py-2"><div className="font-medium">{t.customerName}</div><div className="max-w-[220px] truncate text-xs text-[#6b7280]">{t.summary}</div></td>
                                <td className="px-3 py-2 text-xs">{TICKET_CATEGORY_LABEL[t.category]}</td>
                                <td className="px-3 py-2"><PriorityPill p={t.priority} /></td>
                                <td className="px-3 py-2"><TicketStatusPill s={t.status} /></td>
                                <td className="px-3 py-2"><SlaPill t={t} now={now} /></td>
                                <td className="px-3 py-2 text-xs">{t.assignedToName ?? <span className="text-amber-700">Unassigned</span>}</td>
                                <td className="px-3 py-2 text-xs text-[#6b7280]">{dayTime(t.openedAt)}</td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            {creating && <NewTicket onClose={() => setCreating(false)} onDone={(t) => { setCreating(false); list.reload(); openTicket(t.id); }} />}
            {openId && <TicketDrawer id={openId} onClose={() => { openTicket(null); list.reload(); }} />}
        </div>
    );
};

const NewTicket = ({ onClose, onDone }: { onClose: () => void; onDone: (t: Ticket) => void }) => {
    const { officeId } = useCc();
    const { showToast } = useToast();
    const { busy, errors: se, run } = useSubmit();
    const [f, setF] = useState<{ category?: TicketCategory; priority?: TicketPriority; summary: string; phone: string; customerName: string; parcelId: string; channel: Ticket["channel"] }>({ summary: "", phone: "", customerName: "", parcelId: "", channel: "INBOUND_CALL" });
    const [tried, setTried] = useState(false);
    const e = { ...(tried ? ticketProblems({ ...f, phone: normPhone(f.phone) }) : {}), ...se };
    const save = async () => {
        setTried(true);
        if (Object.keys(ticketProblems({ ...f, phone: normPhone(f.phone) })).length) return;
        const t = await run(() => contactService.openTicket({ category: f.category!, priority: f.priority, summary: f.summary.trim(), phone: normPhone(f.phone), customerName: f.customerName.trim(), parcelId: f.parcelId.trim() || null, channel: f.channel, officeId }), showToast, "Complaint opened");
        if (t) onDone(t);
    };
    return (
        <Modal title="New complaint" subtitle="Deadlines are set from the priority. The customer gets an SMS with the reference." onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy}>Open complaint</Btn></>}>
            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Customer's number" error={e.phone}><Input type="tel" value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} /></Field>
                <Field label="Customer's name" error={e.customerName}><Input value={f.customerName} onChange={(x) => setF({ ...f, customerName: x.target.value })} /></Field>
                <Field label="Type" error={e.category}>
                    <Select value={f.category ?? ""} onChange={(x) => { const c = (x.target.value || undefined) as TicketCategory | undefined; setF({ ...f, category: c, priority: f.priority ?? (c ? CATEGORY_PRIORITY[c] : undefined) }); }}>
                        <option value="">Choose…</option>
                        {CATS.map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABEL[c]}</option>)}
                    </Select>
                </Field>
                <Field label="Priority" hint={f.category ? `Usual for this type: ${TICKET_PRIORITY_LABEL[CATEGORY_PRIORITY[f.category]]}` : undefined} error={e.priority}>
                    <Select value={f.priority ?? ""} onChange={(x) => setF({ ...f, priority: (x.target.value || undefined) as TicketPriority | undefined })}>
                        <option value="">From the type</option>
                        {PRIOS.map((p) => <option key={p} value={p}>{TICKET_PRIORITY_LABEL[p]}</option>)}
                    </Select>
                </Field>
                <Field label="Parcel ID (if any)"><Input value={f.parcelId} onChange={(x) => setF({ ...f, parcelId: x.target.value })} /></Field>
                <Field label="Came in by">
                    <Select value={f.channel} onChange={(x) => setF({ ...f, channel: x.target.value as Ticket["channel"] })}>
                        <option value="INBOUND_CALL">Customer called</option><option value="CALL">Our call</option><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option><option value="STATION">At the station</option><option value="SOCIAL">Social media</option>
                    </Select>
                </Field>
                <Field label="What happened?" error={e.summary} className="sm:col-span-2"><TextArea value={f.summary} onChange={(x) => setF({ ...f, summary: x.target.value })} /></Field>
            </div>
        </Modal>
    );
};

type Panel = "resolve" | "escalate" | "reopen" | "priority" | "csat" | null;

export const TicketDrawer = ({ id, onClose }: { id: string; onClose: () => void }) => {
    const { isSupervisor, agents, myName, me } = useCc();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const t = useLoad(() => contactService.ticket(id), [id]);
    const [panel, setPanel] = useState<Panel>(null);
    const [note, setNote] = useState("");
    const [internal, setInternal] = useState(true);
    const [contacted, setContacted] = useState(false);
    const [showMsg, setShowMsg] = useState(false);
    const d = t.data;
    const act = async (fn: () => Promise<any>, ok: string) => { const r = await run(fn, showToast, ok); if (r) { setPanel(null); t.reload(); } return r; };
    const closed = d && ["RESOLVED", "CLOSED"].includes(d.status);
    const myId = me?.agentId;

    return (
        <Modal wide onClose={onClose} title={d ? <span className="flex flex-wrap items-center gap-2"><span className="font-mono">{d.ref}</span><PriorityPill p={d.priority} /><TicketStatusPill s={d.status} /><SlaPill t={d} /></span> : "Complaint"}
            subtitle={d ? `${TICKET_CATEGORY_LABEL[d.category]} · ${d.customerName} · ${d.phone}${d.parcelId ? ` · ${d.parcelId}` : ""} · ${d.officeName ?? ""}` : undefined}>
            {t.loading && !d ? <Loading /> : t.error ? <ErrorNote message={t.error} onRetry={t.reload} /> : d && (
                <div className="space-y-4">
                    <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm">{d.summary}</p>
                    <div className="grid gap-2 text-xs text-[#4b5563] sm:grid-cols-3">
                        <span>Opened {dayTime(d.openedAt)}{d.openedByName && ` by ${d.openedByName}`}</span>
                        <span>First response {d.firstResponseAt ? dayTime(d.firstResponseAt) : `due ${dayTime(d.firstResponseDueAt)}`}</span>
                        <span>{d.resolvedAt ? `Resolved ${dayTime(d.resolvedAt)}` : `Resolve by ${dayTime(d.resolveDueAt)}`}</span>
                    </div>
                    {d.escalatedTo && <p className="text-sm text-red-700">Escalated to {d.escalatedTo === "HQ" ? "HQ" : "the station manager"}: {d.escalationReason}</p>}
                    {d.resolutionCode && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                            <b>{RESOLUTION_LABEL[d.resolutionCode]}</b>{d.compensationAmount ? ` · ${money(d.compensationAmount)} approved by ${d.compensationApprovedByName}` : ""}<div>{d.resolutionNote}</div>
                            {d.csat && <div className="mt-1 flex items-center gap-1"><Star className="h-4 w-4 fill-amber-400 text-amber-400" />{d.csat.score}/5{d.csat.comment && ` · “${d.csat.comment}”`}</div>}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm text-[#6b7280]">Owner</span>
                        {isSupervisor ? (
                            <Select aria-label="Owner" value={d.assignedToId ?? ""} disabled={busy} onChange={(e) => act(() => contactService.assignTicket(d.id, e.target.value || null), "Owner changed")} className="!mt-0 w-auto">
                                <option value="">Unassigned</option>
                                {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.name}</option>)}
                            </Select>
                        ) : (
                            <>
                                <span className="text-sm font-medium">{d.assignedToName ?? "Unassigned"}</span>
                                {myId && d.assignedToId !== myId && !closed && <Btn small kind="outline" disabled={busy} onClick={() => act(() => contactService.assignTicket(d.id, myId), "It's yours")}>Take it</Btn>}
                            </>
                        )}
                        {!closed && (
                            <Select aria-label="Status" value={["OPEN", "WAITING_CUSTOMER", "WAITING_STATION"].includes(d.status) ? d.status : ""} disabled={busy} className="!mt-0 w-auto"
                                onChange={(e) => e.target.value && act(() => contactService.setTicketStatus(d.id, e.target.value as TicketStatus), "Status changed")}>
                                {!["OPEN", "WAITING_CUSTOMER", "WAITING_STATION"].includes(d.status) && <option value="">{TICKET_STATUS_LABEL[d.status]}</option>}
                                <option value="OPEN">Open</option><option value="WAITING_CUSTOMER">Waiting for customer</option><option value="WAITING_STATION">Waiting for station</option>
                            </Select>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {!closed && <Btn small onClick={() => setPanel("resolve")}>Resolve</Btn>}
                        {!closed && <Btn small kind="outline" onClick={() => setPanel("escalate")}><ArrowUpRight className="h-4 w-4" />Escalate</Btn>}
                        {!closed && <Btn small kind="outline" onClick={() => setPanel("priority")}>Change priority</Btn>}
                        {d.status === "RESOLVED" && <Btn small kind="outline" onClick={() => setPanel("reopen")}><RotateCcw className="h-4 w-4" />Reopen</Btn>}
                        {closed && !d.csat && <Btn small kind="outline" onClick={() => setPanel("csat")}><Star className="h-4 w-4" />Record satisfaction</Btn>}
                        <Btn small kind="ghost" onClick={() => setShowMsg(!showMsg)}>{showMsg ? "Hide message" : "Message the customer"}</Btn>
                    </div>

                    {panel === "resolve" && <ResolvePanel t={d} contacted={!!d.firstResponseAt || d.interactions.length > 0} isSupervisor={isSupervisor} busy={busy} errors={errors}
                        onCancel={() => setPanel(null)} onSave={(r) => act(() => contactService.resolve(d.id, r), "Resolved")} />}
                    {panel === "escalate" && <ReasonPanel title="Escalate" choices={[["STATION", `Station manager (${d.officeName ?? "station"})`], ["HQ", "HQ"]]} defaultChoice={STATION_CATEGORIES.includes(d.category) ? "STATION" : "HQ"}
                        placeholder="What do you need them to do, by when?" busy={busy} error={errors.reason} onCancel={() => setPanel(null)} onSave={(c, r) => act(() => contactService.escalate(d.id, c as "STATION" | "HQ", r), "Escalated")} />}
                    {panel === "priority" && <ReasonPanel title="Change priority" choices={PRIOS.map((p) => [p, TICKET_PRIORITY_LABEL[p]])} defaultChoice={d.priority} placeholder="Why? Deadlines are recalculated."
                        busy={busy} error={errors.reason} onCancel={() => setPanel(null)} onSave={(c, r) => act(() => contactService.setTicketPriority(d.id, c as TicketPriority, r), "Priority changed")} />}
                    {panel === "reopen" && <ReasonPanel title={`Reopen (within ${REOPEN_DAYS} days of resolution)`} placeholder="What's still wrong?" busy={busy} error={errors.reason}
                        onCancel={() => setPanel(null)} onSave={(_, r) => act(() => contactService.reopen(d.id, r), "Reopened")} />}
                    {panel === "csat" && <CsatPanel busy={busy} onCancel={() => setPanel(null)} onSave={(s, c) => act(() => contactService.recordCsat(d.id, s, c), "Saved")} />}
                    {d.status === "RESOLVED" && d.resolvedAt && Date.now() - d.resolvedAt > (REOPEN_DAYS - 1) * DAY_MS && <p className="text-xs text-[#6b7280]">Closes automatically {REOPEN_DAYS} days after resolution.</p>}

                    {showMsg && <div className="rounded-lg border p-3"><MessageComposer phone={d.phone} ticketId={d.id} ticketRef={d.ref} agentName={myName} suggest={["tpl-ticket"]} onSent={t.reload} /></div>}

                    <div>
                        <h4 className="mb-2 text-xs font-semibold uppercase text-[#6b7280]">Notes and contact</h4>
                        <div className="space-y-2 rounded-lg border p-3">
                            <TextArea aria-label="Note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={contacted ? "What did you tell the customer, and what did they say?" : "Add a note"} />
                            <div className="flex flex-wrap items-center gap-4">
                                <Check checked={contacted} onChange={(v) => { setContacted(v); if (v) setInternal(false); }}>I spoke to the customer</Check>
                                {!contacted && <Check checked={internal} onChange={setInternal}>Internal (not for the customer)</Check>}
                                <Btn small className="ml-auto" disabled={busy || !note.trim()} onClick={async () => { if (await act(() => contactService.addNote(d.id, note.trim(), internal, contacted), contacted ? "Call logged" : "Note added")) { setNote(""); setContacted(false); } }}>Add</Btn>
                            </div>
                            {errors.text && <p className="text-xs text-red-600">{errors.text}</p>}
                        </div>
                        <ul className="mt-3 space-y-2">
                            {[...d.notes.map((n) => ({ at: n.at, el: <><b>{n.byName ?? "—"}</b>{n.internal ? <Pill>Internal</Pill> : <Pill tone="blue">Customer</Pill>} {n.text}</> })),
                            ...d.interactions.map((i) => ({ at: i.startedAt, el: <><b>{i.agentName}</b><Pill tone="green">{i.channel === "CALL" ? "Call" : i.channel === "SMS" ? "SMS" : "WhatsApp"}</Pill> {i.disposition ? dispositionDef(i.disposition).label : ""}{i.messageBody ?? ""}{i.notes ? ` · ${i.notes}` : ""}</> }))]
                                .sort((a, b) => b.at - a.at).map((x, k) => (
                                    <li key={k} className="text-sm"><span className="text-xs text-[#6b7280]">{dayTime(x.at)}</span><div className="flex flex-wrap items-center gap-1.5">{x.el}</div></li>
                                ))}
                        </ul>
                    </div>
                </div>
            )}
        </Modal>
    );
};

const ResolvePanel = ({ t, contacted, isSupervisor, busy, errors, onCancel, onSave }: {
    t: Ticket; contacted: boolean; isSupervisor: boolean; busy: boolean; errors: Record<string, string>; onCancel: () => void;
    onSave: (r: { code: ResolutionCode; note: string; compensationAmount?: number | null }) => void;
}) => {
    const [code, setCode] = useState<ResolutionCode | undefined>();
    const [note, setNote] = useState("");
    const [amount, setAmount] = useState("");
    const paid = code === "COMPENSATED" || code === "REFUNDED";
    const r = { code, note, compensationAmount: paid ? Number(amount) || null : null };
    const problems = resolveProblems(t, r, { isSupervisor, contactedCustomer: contacted });
    return (
        <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
            <h4 className="text-sm font-semibold">Resolve</h4>
            <Field label="How was it resolved?" error={errors.code}>
                <Select value={code ?? ""} onChange={(e) => setCode((e.target.value || undefined) as ResolutionCode | undefined)}>
                    <option value="">Choose…</option>
                    {(Object.keys(RESOLUTION_LABEL) as ResolutionCode[]).map((c) => <option key={c} value={c}>{RESOLUTION_LABEL[c]}</option>)}
                </Select>
            </Field>
            {paid && <Field label="Amount (GHS)" error={errors.compensationAmount}><Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>}
            <Field label="What was done (the customer sees this)" error={errors.note}><TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            {problems.length > 0 && code && <ul className="list-disc pl-5 text-xs text-amber-800">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <div className="flex justify-end gap-2"><Btn small kind="outline" onClick={onCancel}>Cancel</Btn><Btn small disabled={busy || problems.length > 0} onClick={() => onSave({ code: code!, note: note.trim(), compensationAmount: r.compensationAmount })}>Resolve</Btn></div>
        </div>
    );
};

const ReasonPanel = ({ title, choices, defaultChoice, placeholder, busy, error, onCancel, onSave }: {
    title: string; choices?: [string, string][]; defaultChoice?: string; placeholder: string; busy: boolean; error?: string; onCancel: () => void; onSave: (choice: string, reason: string) => void;
}) => {
    const [choice, setChoice] = useState(defaultChoice ?? "");
    const [reason, setReason] = useState("");
    return (
        <div className="space-y-3 rounded-lg border bg-gray-50 p-3">
            <h4 className="text-sm font-semibold">{title}</h4>
            {choices && <Select aria-label={title} value={choice} onChange={(e) => setChoice(e.target.value)}>{choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
            <Field label="Reason" error={error}><TextArea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} /></Field>
            <div className="flex justify-end gap-2"><Btn small kind="outline" onClick={onCancel}>Cancel</Btn><Btn small disabled={busy || !reason.trim()} onClick={() => onSave(choice, reason.trim())}>Save</Btn></div>
        </div>
    );
};

const CsatPanel = ({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: (score: number, comment?: string) => void }) => {
    const [score, setScore] = useState(0);
    const [comment, setComment] = useState("");
    return (
        <div className="space-y-3 rounded-lg border bg-gray-50 p-3">
            <h4 className="text-sm font-semibold">How satisfied was the customer? (1–5)</h4>
            <p className="text-xs text-[#6b7280]">Usually recorded automatically from the customer's SMS reply. Enter it here if they told you on a call.</p>
            <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => setScore(n)} aria-label={`${n} of 5`}><Star className={`h-7 w-7 ${n <= score ? "fill-amber-400 text-amber-400" : "text-gray-300"}`} /></button>)}</div>
            <TextArea rows={2} aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What they said (optional)" />
            <div className="flex justify-end gap-2"><Btn small kind="outline" onClick={onCancel}>Cancel</Btn><Btn small disabled={busy || !score} onClick={() => onSave(score, comment.trim() || undefined)}>Save</Btn></div>
        </div>
    );
};
