/**
 * The agent's workspace: status, next call, inbound call, customer search and the work queue.
 */
import { useEffect, useState } from "react";
import { Hourglass, PhoneCall, PhoneIncoming, Search, Trash2 } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService, { type AttemptResult, type QueueItem } from "../../services/contactService";
import { AGENT_STATUS_LABEL, TASK_KIND_LABEL, fmtDuration, normPhone, type AgentStatus, type TaskKind } from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, TextArea, dayTime, money, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";
import { CallPanel, OutcomeDone, type CallContext } from "./CcCall";
import { KIND_TONE, KindPill } from "./ccUi";

const STATUS_DOT: Record<AgentStatus, string> = { AVAILABLE: "bg-emerald-500", ON_CALL: "bg-sky-500", WRAP_UP: "bg-amber-500", BREAK: "bg-orange-400", OFFLINE: "bg-gray-400" };

export const CcWorkspace = () => {
    const { officeId, me, reloadAgents, isSupervisor } = useCc();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [kind, setKind] = useState<TaskKind | "">("");
    const queue = useLoad(() => contactService.queue({ officeId, kind: kind || undefined }), [officeId, kind]);
    const [active, setActive] = useState<CallContext | null>(null);
    const [done, setDone] = useState<AttemptResult | null>(null);
    const [inbound, setInbound] = useState(false);
    const [cancel, setCancel] = useState<QueueItem | null>(null);

    // Refresh the queue every 30 s while idle.
    useEffect(() => {
        if (active) return;
        const t = setInterval(() => queue.reload(), 30_000);
        return () => clearInterval(t);
    }, [active, queue.reload]);

    const open = (i: QueueItem) => setActive({ kind: i.kind, phone: i.phone, customerName: i.customerName, parcelId: i.parcelId, task: i });
    const next = async () => {
        setDone(null);
        const r = await run(() => contactService.next({ officeId, kind: kind || undefined }), showToast);
        if (r === null) return;
        if (!r) { showToast("Nothing to call right now. Waiting items come back at their retry time.", "info"); return; }
        open(r);
        reloadAgents();
    };
    const take = async (i: QueueItem) => {
        setDone(null);
        const r = await run(() => contactService.claim(i.id), showToast);
        if (r) { open({ ...i, ...r }); reloadAgents(); }
    };
    const close = async () => {
        if (active?.task && !done) await contactService.release(active.task.id);
        setActive(null);
        setDone(null);
        queue.reload();
        reloadAgents();
    };
    const finished = (r: AttemptResult) => { setDone(r); setActive(null); queue.reload(); reloadAgents(); window.scrollTo({ top: 0, behavior: "smooth" }); };
    const setStatus = async (s: AgentStatus) => { if (await run(() => contactService.setMyStatus(s), showToast, `You're ${AGENT_STATUS_LABEL[s].toLowerCase()}`)) reloadAgents(); };

    const items = queue.data?.items ?? [];
    const workable = items.filter((i) => i.workable);
    const waiting = items.filter((i) => !i.workable);

    return (
        <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <div className="space-y-4 lg:col-span-1">
                <Card>
                    <div className="space-y-3 p-4">
                        {me && (
                            <div className="flex items-center gap-2">
                                <span className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[me.status]}`} />
                                <Select aria-label="My status" value={me.status} onChange={(e) => setStatus(e.target.value as AgentStatus)} className="!mt-0">
                                    {(["AVAILABLE", "WRAP_UP", "BREAK", "OFFLINE"] as AgentStatus[]).map((s) => <option key={s} value={s}>{AGENT_STATUS_LABEL[s]}</option>)}
                                    {me.status === "ON_CALL" && <option value="ON_CALL">{AGENT_STATUS_LABEL.ON_CALL}</option>}
                                </Select>
                                <span className="whitespace-nowrap text-xs text-[#6b7280]">{fmtDuration(Date.now() - me.since)}</span>
                            </div>
                        )}
                        {me && <p className="text-xs text-[#6b7280]">Today: {me.today.calls} calls · {me.today.reached} reached · {me.today.handled} finished</p>}
                        <div className="grid grid-cols-2 gap-2">
                            <Btn onClick={next} disabled={busy || !!active}><PhoneCall className="h-4 w-4" />Next call</Btn>
                            <Btn kind="outline" onClick={() => setInbound(true)} disabled={!!active}><PhoneIncoming className="h-4 w-4" />Inbound</Btn>
                        </div>
                        <Lookup disabled={!!active} onOpen={(c) => { setDone(null); setActive(c); }} />
                    </div>
                </Card>

                <Card title={<>Queue <span className="font-normal text-[#6b7280]">· {workable.length} ready{waiting.length ? `, ${waiting.length} waiting` : ""}</span></>}>
                    <div className="flex gap-1 overflow-x-auto border-b px-3 py-2">
                        <button onClick={() => setKind("")} className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${kind === "" ? "bg-neutral-900 text-white" : "bg-gray-100 text-neutral-700"}`}>All</button>
                        {(Object.keys(TASK_KIND_LABEL) as TaskKind[]).filter((k) => queue.data?.counts[k] || kind === k).map((k) => (
                            <button key={k} onClick={() => setKind(k)} className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${kind === k ? "bg-neutral-900 text-white" : "bg-gray-100 text-neutral-700"}`}>
                                {TASK_KIND_LABEL[k]} {queue.data?.counts[k] ?? 0}
                            </button>
                        ))}
                    </div>
                    {queue.loading && !queue.data ? <Loading /> : queue.error ? <ErrorNote message={queue.error} onRetry={queue.reload} /> : !items.length ? <Empty>The queue is empty.</Empty> : (
                        <ul className="max-h-[60vh] divide-y divide-[#f1f2f4] overflow-y-auto">
                            {[...workable, ...waiting].map((i) => (
                                <li key={i.id} className={`px-3 py-2.5 ${active?.task?.id === i.id ? "bg-orange-50" : ""}`}>
                                    <div className="flex items-start gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="truncate text-sm font-medium text-neutral-900">{i.customerName}</span>
                                                <Pill tone={KIND_TONE[i.kind]}>{TASK_KIND_LABEL[i.kind]}</Pill>
                                                {i.codAmount ? <Pill tone="orange">{money(i.codAmount)}</Pill> : null}
                                            </div>
                                            <p className="truncate text-xs text-[#6b7280]">{i.reason}</p>
                                            <p className="text-[11px] text-[#9ca3af]">{i.parcelId ?? "—"} · {i.officeName}{i.attempts ? ` · ${i.attempts} tr${i.attempts > 1 ? "ies" : "y"}` : ""}{i.kind === "CALLBACK" ? ` · due ${dayTime(i.dueAt)}` : ""}</p>
                                        </div>
                                        <div className="flex shrink-0 flex-col items-end gap-1">
                                            {i.workable ? (
                                                <Btn small kind={i.claimedById ? "primary" : "outline"} disabled={busy || !!active} onClick={() => take(i)}>{i.claimedById ? "Resume" : "Call"}</Btn>
                                            ) : <span className="inline-flex items-center gap-1 text-[11px] text-[#6b7280]"><Hourglass className="h-3 w-3" />{i.waitReason}</span>}
                                            {isSupervisor && <button onClick={() => setCancel(i)} className="text-gray-400 hover:text-red-600" aria-label="Remove from queue" title="Remove from queue"><Trash2 className="h-3.5 w-3.5" /></button>}
                                        </div>
                                    </div>
                                    <p className="mt-1 text-[11px] text-[#9ca3af]" title={i.priority.reasons.join(" · ")}>Priority {i.priority.score}{i.priority.reasons.length ? `: ${i.priority.reasons.slice(0, 2).join(", ")}` : ""}</p>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>

            <div className="lg:col-span-2">
                {active ? <CallPanel key={active.task?.id ?? active.phone} ctx={active} onFinished={finished} onClose={close} />
                    : done ? <OutcomeDone r={done} onNext={next} onClose={() => setDone(null)} />
                        : (
                            <Card>
                                <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                                    <span className="rounded-full bg-orange-50 p-4"><PhoneCall className="h-8 w-8 text-[#ea690c]" /></span>
                                    <h2 className="text-lg font-semibold">Ready when you are</h2>
                                    <p className="max-w-md text-sm text-[#6b7280]">“Next call” gives you the most urgent customer: failed deliveries and complaints first, then callbacks, missing locations, confirmations, uncollected parcels and after-delivery checks. You call from your own phone; save the outcome here.</p>
                                    <Btn onClick={next} disabled={busy}><PhoneCall className="h-4 w-4" />Next call</Btn>
                                </div>
                            </Card>
                        )}
            </div>

            {inbound && <InboundModal onClose={() => setInbound(false)} onOpen={(c) => { setInbound(false); setDone(null); setActive(c); }} />}
            {cancel && <CancelModal item={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); queue.reload(); }} />}
        </div>
    );
};

const Lookup = ({ onOpen, disabled }: { onOpen: (c: CallContext) => void; disabled: boolean }) => {
    const [q, setQ] = useState("");
    const [hits, setHits] = useState<{ phone: string; name: string | null; parcelIds: string[] }[] | null>(null);
    useEffect(() => {
        if (q.trim().length < 3) { setHits(null); return; }
        const t = setTimeout(async () => { const r = await contactService.lookup(q.trim()); setHits(r.success ? r.data : []); }, 300);
        return () => clearTimeout(t);
    }, [q]);
    return (
        <div>
            <label className="relative block">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer: phone, name or parcel ID" aria-label="Find a customer"
                    className="h-10 w-full rounded-lg border border-[#d1d1d1] pl-9 pr-3 text-sm focus:border-[#ea690c] focus:outline-none" />
            </label>
            {hits && (
                <ul className="mt-1 max-h-60 divide-y overflow-y-auto rounded-lg border bg-white text-sm">
                    {!hits.length && <li className="px-3 py-2 text-[#6b7280]">No match.</li>}
                    {hits.map((h) => (
                        <li key={h.phone}>
                            <button disabled={disabled} onClick={() => { onOpen({ kind: "INBOUND", phone: h.phone, customerName: h.name ?? "", parcelId: h.parcelIds[0] }); setQ(""); }}
                                className="w-full px-3 py-2 text-left hover:bg-gray-50 disabled:opacity-50">
                                <span className="font-medium">{h.name ?? "Unknown"}</span> <span className="text-[#6b7280]">{h.phone}</span>
                                <span className="block text-xs text-[#9ca3af]">{h.parcelIds.slice(0, 3).join(", ")}{h.parcelIds.length > 3 ? ` +${h.parcelIds.length - 3}` : ""}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

const InboundModal = ({ onClose, onOpen }: { onClose: () => void; onOpen: (c: CallContext) => void }) => {
    const [phone, setPhone] = useState("");
    const [name, setName] = useState("");
    const [err, setErr] = useState("");
    const go = async () => {
        const p = normPhone(phone);
        if (!/^0\d{9}$/.test(p)) { setErr("Enter a 10-digit number starting with 0"); return; }
        const r = await contactService.lookup(p);
        const hit = r.success ? r.data.find((h) => h.phone === p) : undefined;
        onOpen({ kind: "INBOUND", phone: p, customerName: name.trim() || hit?.name || "", parcelId: hit?.parcelIds[0] });
    };
    return (
        <Modal title="Inbound call" subtitle="The caller's number shows their parcels and history." onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={go}>Open</Btn></>}>
            <div className="space-y-3">
                <Field label="Caller's number" error={err}><Input type="tel" autoFocus value={phone} onChange={(e) => { setPhone(e.target.value); setErr(""); }} placeholder="024 000 0000" /></Field>
                <Field label="Name (if new)"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            </div>
        </Modal>
    );
};

const CancelModal = ({ item, onClose, onDone }: { item: QueueItem; onClose: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [reason, setReason] = useState("");
    return (
        <Modal title="Remove from the queue" subtitle={`${item.customerName} · ${TASK_KIND_LABEL[item.kind]}`} onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Keep it</Btn><Btn kind="danger" disabled={busy || !reason.trim()} onClick={async () => { if (await run(() => contactService.cancelTask(item.id, reason.trim()), showToast, "Removed")) onDone(); }}>Remove</Btn></>}>
            <Field label="Why isn't it needed?" error={errors.reason}><TextArea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer came to the station" /></Field>
            <div className="mt-2"><KindPill kind={item.kind} /></div>
        </Modal>
    );
};
