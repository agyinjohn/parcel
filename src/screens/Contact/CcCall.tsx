/**
 * One call in progress: who and why, the parcel, the customer's history, the script, a message composer
 * and the outcome form. Works for a queue item and for an inbound call.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, MessageSquare, Phone, PhoneCall, X } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService, { type AttemptResult, type Customer360, type ParcelSummary, type QueueItem } from "../../services/contactService";
import {
    DISPOSITIONS, FIELD_LABEL, TASK_KIND_HINT, TICKET_CATEGORY_LABEL, dispositionDef, dispositionProblems, dispositionsFor, fmtDuration, withinCallingHours,
    type DispositionCode, type DispositionField, type TaskKind, type TicketCategory,
} from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Pill, Select, TextArea, dayTime, money, toDateInput, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";
import { KindPill, MessageComposer, TicketStatusPill, secs } from "./ccUi";

export interface CallContext {
    kind: TaskKind | "INBOUND";
    phone: string;
    customerName: string;
    parcelId?: string | null;
    task?: QueueItem | null;
}

const useTicker = (on: boolean) => {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (!on) return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [on]);
    return now;
};

export const CallPanel = ({ ctx, onFinished, onClose }: { ctx: CallContext; onFinished: (r: AttemptResult) => void; onClose: () => void }) => {
    const { settings, myName } = useCc();
    const t = ctx.task;
    const [dialled, setDialled] = useState<string | null>(null);
    /** Inbound calls are already in progress when the panel opens. */
    const [startedAt, setStartedAt] = useState<number | null>(ctx.kind === "INBOUND" ? Date.now() : null);
    const [tab, setTab] = useState<"parcel" | "customer" | "script" | "message">("parcel");
    const [parcelId, setParcelId] = useState<string | null>(ctx.parcelId ?? null);
    const now = useTicker(startedAt != null);
    const cust = useLoad(() => contactService.customer(ctx.phone), [ctx.phone]);
    const parcel = cust.data?.parcels.find((p) => p.parcelId === parcelId) ?? null;
    useEffect(() => { if (!parcelId && cust.data?.parcels[0]) setParcelId(cust.data.parcels[0].parcelId); }, [cust.data, parcelId]);

    const dial = (n: string) => { setDialled(n); if (!startedAt) setStartedAt(Date.now()); };
    const quiet = !withinCallingHours(Date.now(), settings.callingHours);

    return (
        <Card>
            <div className="flex flex-wrap items-start gap-3 border-b px-4 py-3">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-neutral-900">{ctx.customerName || "Unknown caller"}</h2>
                        <KindPill kind={ctx.kind} />
                        {t?.attempts ? <Pill tone="amber">Attempt {t.attempts + 1}</Pill> : null}
                        {t?.codAmount ? <Pill tone="orange">Cash on delivery {money(t.codAmount)}</Pill> : null}
                    </div>
                    <p className="mt-0.5 text-sm text-[#6b7280]">{t ? t.reason : "Inbound call"}{t?.officeName && ` · ${t.officeName}`}</p>
                    {ctx.kind !== "INBOUND" && <p className="mt-1 text-xs text-[#6b7280]">{TASK_KIND_HINT[ctx.kind]}</p>}
                </div>
                <div className="flex flex-col items-end gap-2">
                    <div className="flex flex-wrap justify-end gap-2">
                        <a href={`tel:${ctx.phone}`} onClick={() => dial(ctx.phone)} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700">
                            <Phone className="h-4 w-4" />{ctx.phone}
                        </a>
                        {t?.altPhone && (
                            <a href={`tel:${t.altPhone}`} onClick={() => dial(t.altPhone!)} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-600 px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
                                <Phone className="h-4 w-4" />Alt {t.altPhone}
                            </a>
                        )}
                        <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
                    </div>
                    {startedAt ? (
                        <span className="inline-flex items-center gap-1 text-sm font-medium tabular-nums text-emerald-700"><Clock className="h-4 w-4" />{secs(Math.round((now - startedAt) / 1000))}</span>
                    ) : (
                        <button onClick={() => setStartedAt(Date.now())} className="text-xs text-[#ea690c] underline">Calling from another phone? Start the timer</button>
                    )}
                </div>
            </div>
            {quiet && ctx.kind !== "INBOUND" && (
                <p className="flex items-center gap-2 border-b bg-amber-50 px-4 py-2 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" />Outside calling hours ({settings.callingHours.start}–{settings.callingHours.end}). Only call if the customer asked for this time.</p>
            )}
            {startedAt && settings.recordingNotice && <p className="border-b bg-sky-50 px-4 py-1.5 text-xs text-sky-800">Say: “{settings.recordingNotice}” (only when calls are recorded)</p>}

            <div className="grid gap-0 lg:grid-cols-5 [&>*]:min-w-0">
                <div className="border-b lg:col-span-3 lg:border-b-0 lg:border-r">
                    <div className="flex gap-1 overflow-x-auto border-b px-3 pt-2 text-sm">
                        {([["parcel", "Parcel"], ["customer", "Customer"], ["script", "Script"], ["message", "Message"]] as const).map(([k, l]) => (
                            <button key={k} onClick={() => setTab(k)} className={`whitespace-nowrap border-b-2 px-3 py-2 font-medium ${tab === k ? "border-[#ea690c] text-[#ea690c]" : "border-transparent text-[#6b7280] hover:text-neutral-800"}`}>{l}</button>
                        ))}
                    </div>
                    <div className="p-4">
                        {cust.loading && !cust.data ? <Loading /> : cust.error ? <ErrorNote message={cust.error} onRetry={cust.reload} /> : (
                            <>
                                {tab === "parcel" && <ParcelTab c={cust.data!} parcel={parcel} onPick={setParcelId} />}
                                {tab === "customer" && <CustomerTab c={cust.data!} />}
                                {tab === "script" && <ScriptTab kind={ctx.kind} />}
                                {tab === "message" && <MessageComposer phone={dialled ?? ctx.phone} parcel={parcel} taskId={t?.id} agentName={myName} suggest={t ? [t.kind] : undefined} onSent={cust.reload} />}
                            </>
                        )}
                    </div>
                </div>
                <div className="lg:col-span-2">
                    <OutcomeForm ctx={ctx} parcel={parcel} startedAt={startedAt} dialled={dialled} onFinished={onFinished} />
                </div>
            </div>
        </Card>
    );
};

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div className="flex gap-3 py-1 text-sm"><span className="w-32 shrink-0 text-[#6b7280]">{k}</span><span className="min-w-0 flex-1 text-neutral-900">{v ?? "—"}</span></div>
);

const ParcelTab = ({ c, parcel, onPick }: { c: Customer360; parcel: ParcelSummary | null; onPick: (id: string) => void }) => {
    if (!c.parcels.length) return <Empty>No parcels found for this number. Ask for the parcel ID or the sender's number and search.</Empty>;
    return (
        <div className="space-y-3">
            {c.parcels.length > 1 && (
                <Select aria-label="Parcel" value={parcel?.parcelId ?? ""} onChange={(e) => onPick(e.target.value)}>
                    {c.parcels.map((p) => <option key={p.parcelId} value={p.parcelId}>{p.parcelId} · {p.role === "SENDER" ? "sent" : "receiving"} · {p.statusLabel}</option>)}
                </Select>
            )}
            {parcel && (
                <>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{parcel.parcelId}</span>
                        <Pill tone={parcel.status === "DELIVERED" || parcel.status === "COLLECTED" ? "green" : parcel.status === "FAILED" ? "red" : "blue"}>{parcel.statusLabel}</Pill>
                        <Pill>{parcel.homeDelivery ? "Home delivery" : "Station pickup"}</Pill>
                        {parcel.homeDelivery && !parcel.hasPin && <Pill tone="amber">No location pin</Pill>}
                    </div>
                    <div className="divide-y divide-[#f1f2f4]">
                        <Row k="This customer is" v={parcel.role === "SENDER" ? "the sender" : "the receiver"} />
                        <Row k="Receiver" v={`${parcel.receiverName ?? "—"} · ${parcel.receiverPhone ?? ""}`} />
                        <Row k="Sender" v={`${parcel.senderName ?? "—"} · ${parcel.senderPhone ?? ""}`} />
                        <Row k="Item" v={parcel.description} />
                        <Row k="Station" v={`${parcel.officeName ?? "—"}${parcel.shelf ? ` · shelf ${parcel.shelf}` : ""}`} />
                        {parcel.homeDelivery && <Row k="Address" v={[parcel.address, parcel.locationName].filter(Boolean).join(" · ") || "—"} />}
                        {parcel.preferredDeliveryDate && <Row k="Delivery date" v={parcel.preferredDeliveryDate} />}
                        {parcel.riderName && <Row k="Rider" v={<>{parcel.riderName}{parcel.riderPhone && <a className="ml-2 text-[#ea690c] underline" href={`tel:${parcel.riderPhone}`}>{parcel.riderPhone}</a>}</>} />}
                        <Row k="Charges" v={<>Delivery {money(parcel.deliveryFee)} · Inbound {money(parcel.inboundFee)}{parcel.storageFee ? ` · Storage ${money(parcel.storageFee)}` : ""} {parcel.paid ? <Pill tone="green">Paid</Pill> : <Pill tone="amber">To pay</Pill>}</>} />
                        {parcel.codAmount ? <Row k="Collect on delivery" v={money(parcel.codAmount)} /> : null}
                    </div>
                    <div>
                        <h4 className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">History</h4>
                        <ol className="space-y-1.5 border-l-2 border-gray-200 pl-3">
                            {parcel.events.slice(0, 10).map((e, i) => <li key={i} className="text-sm"><span className="text-xs text-[#6b7280]">{dayTime(e.at)}</span> · {e.text}</li>)}
                        </ol>
                    </div>
                </>
            )}
        </div>
    );
};

const CustomerTab = ({ c }: { c: Customer360 }) => (
    <div className="space-y-4">
        {c.flags.length > 0 && <div className="space-y-1">{c.flags.map((f) => <p key={f} className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" />{f}</p>)}</div>}
        <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">Parcels ({c.parcels.length})</h4>
            <ul className="divide-y divide-[#f1f2f4] text-sm">
                {c.parcels.map((p) => <li key={p.parcelId} className="flex flex-wrap gap-2 py-1.5"><span className="font-mono">{p.parcelId}</span><span className="text-[#6b7280]">{p.role === "SENDER" ? "sent" : "receiving"}</span><span className="ml-auto">{p.statusLabel}</span></li>)}
            </ul>
        </div>
        <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">Complaints ({c.tickets.length})</h4>
            {c.tickets.length ? (
                <ul className="divide-y divide-[#f1f2f4] text-sm">
                    {c.tickets.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-2 py-1.5"><span className="font-mono text-xs">{t.ref}</span><span className="min-w-0 flex-1 truncate">{t.summary}</span><TicketStatusPill s={t.status} /></li>)}
                </ul>
            ) : <p className="text-sm text-[#6b7280]">None.</p>}
        </div>
        <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">Contact history</h4>
            {c.interactions.length ? (
                <ul className="space-y-1.5 text-sm">
                    {c.interactions.slice(0, 12).map((i) => (
                        <li key={i.id} className="flex gap-2">
                            {i.channel === "CALL" ? <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" /> : <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />}
                            <div className="min-w-0">
                                <span className="text-xs text-[#6b7280]">{dayTime(i.startedAt)} · {i.agentName}</span>
                                <div>{i.disposition ? dispositionDef(i.disposition).label : i.messageBody ? <span className="text-[#4b5563]">{i.messageBody}</span> : "—"}{i.notes && <span className="text-[#6b7280]"> · {i.notes}</span>}</div>
                            </div>
                        </li>
                    ))}
                </ul>
            ) : <p className="text-sm text-[#6b7280]">No earlier contact.</p>}
        </div>
    </div>
);

const ScriptTab = ({ kind }: { kind: TaskKind | "INBOUND" }) => {
    const a = useLoad(() => contactService.articles({ kind: "SCRIPT" }), []);
    const scripts = (a.data ?? []).filter((x) => x.forKinds?.includes(kind));
    if (a.loading && !a.data) return <Loading />;
    if (!scripts.length) return <Empty>No script for this kind of call yet. Supervisors can add one under Scripts & answers.</Empty>;
    return (
        <div className="space-y-4">
            {scripts.map((s) => (
                <div key={s.id}>
                    <h4 className="font-semibold text-neutral-900">{s.title}</h4>
                    <div className="mt-1 whitespace-pre-line text-sm leading-relaxed text-neutral-800">{s.body}</div>
                </div>
            ))}
        </div>
    );
};

const DATE_FIELDS: DispositionField[] = ["deliveryDate", "collectBy"];

const OutcomeForm = ({ ctx, parcel, startedAt, dialled, onFinished }: { ctx: CallContext; parcel: ParcelSummary | null; startedAt: number | null; dialled: string | null; onFinished: (r: AttemptResult) => void }) => {
    const { settings } = useCc();
    const { showToast } = useToast();
    const { busy, errors: serverErrors, run } = useSubmit();
    const [code, setCode] = useState<DispositionCode | undefined>();
    const [fields, setFields] = useState<Partial<Record<DispositionField, string>>>({});
    const [notes, setNotes] = useState("");
    const [category, setCategory] = useState<TicketCategory | undefined>();
    const [tried, setTried] = useState(false);
    const options = useMemo(() => dispositionsFor(ctx.kind), [ctx.kind]);
    const def = code ? dispositionDef(code) : null;
    const problems = dispositionProblems(ctx.kind, { code, fields, notes, complaintCategory: category }, Date.now(), settings);
    const errors = tried ? { ...problems, ...serverErrors } : serverErrors;

    const choose = (c: DispositionCode) => {
        setCode(c);
        const d = dispositionDef(c);
        const f: Partial<Record<DispositionField, string>> = {};
        if (d.needs.includes("address")) f.address = parcel?.address ?? "";
        if (d.needs.includes("landmark")) f.landmark = parcel?.locationName ?? "";
        if (d.needs.includes("deliveryDate")) f.deliveryDate = parcel?.preferredDeliveryDate ?? toDateInput(Date.now() + 86_400_000);
        setFields(f);
        if (c === "NOT_RECEIVED") setCategory("NOT_RECEIVED");
    };

    const save = async () => {
        setTried(true);
        if (Object.keys(problems).length) return;
        const end = Date.now();
        const base = { startedAt: startedAt ?? end, endedAt: end, disposition: code!, fields, notes: notes.trim() || undefined, complaintCategory: category };
        const r = await run(
            () => ctx.task
                ? contactService.attempt(ctx.task.id, { ...base, phoneUsed: dialled ?? ctx.phone })
                : contactService.logInbound({ ...base, phone: ctx.phone, customerName: ctx.customerName, parcelId: parcel?.parcelId ?? ctx.parcelId ?? null }),
            showToast, "Outcome saved",
        );
        if (r) onFinished(r);
    };

    const reached = options.filter((o) => o.reached);
    const missed = options.filter((o) => !o.reached);
    const btn = (o: (typeof DISPOSITIONS)[number]) => (
        <button key={o.code} onClick={() => choose(o.code)} aria-pressed={code === o.code}
            className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium ${code === o.code ? "border-[#ea690c] bg-orange-50 text-[#c2570a]" : "border-[#e5e7eb] bg-white text-neutral-700 hover:border-gray-300"}`}>{o.label}</button>
    );

    return (
        <div className="space-y-3 p-4">
            <h3 className="text-sm font-semibold text-neutral-900">Outcome</h3>
            {!startedAt && <p className="text-xs text-[#6b7280]">Tap the number to call. The timer starts when you dial.</p>}
            <div>
                <p className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">Not reached</p>
                <div className="flex flex-wrap gap-1.5">{missed.map(btn)}</div>
            </div>
            <div>
                <p className="mb-1 text-xs font-semibold uppercase text-[#6b7280]">Spoke to them</p>
                <div className="flex flex-wrap gap-1.5">{reached.map(btn)}</div>
            </div>
            {errors.code && <p className="text-xs text-red-600">{errors.code}</p>}
            {def && (
                <div className="space-y-3 rounded-lg bg-gray-50 p-3">
                    {def.needs.map((f) => (
                        <Field key={f} label={FIELD_LABEL[f]} error={errors[f]}>
                            {DATE_FIELDS.includes(f) ? <Input type="date" min={toDateInput(Date.now())} value={fields[f] ?? ""} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} />
                                : f === "callbackAt" ? <Input type="datetime-local" value={fields[f] ?? ""} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} />
                                    : f === "complaint" || f === "reason" ? <TextArea rows={2} value={fields[f] ?? ""} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} />
                                        : <Input type={f === "correctPhone" ? "tel" : "text"} value={fields[f] ?? ""} onChange={(e) => setFields({ ...fields, [f]: e.target.value })} />}
                        </Field>
                    ))}
                    {code === "COMPLAINT" && (
                        <Field label="Complaint type" error={errors.complaintCategory}>
                            <Select value={category ?? ""} onChange={(e) => setCategory((e.target.value || undefined) as TicketCategory | undefined)}>
                                <option value="">Choose…</option>
                                {(Object.keys(TICKET_CATEGORY_LABEL) as TicketCategory[]).map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABEL[c]}</option>)}
                            </Select>
                        </Field>
                    )}
                    <p className="flex gap-2 text-xs text-[#4b5563]"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />{def.effect}</p>
                </div>
            )}
            <Field label="Notes (optional)"><TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the next person should know" /></Field>
            <Btn onClick={save} disabled={busy || !code} className="w-full">Save outcome</Btn>
        </div>
    );
};

/** What the saved outcome did. */
export const OutcomeDone = ({ r, onNext, onClose }: { r: AttemptResult; onNext: () => void; onClose: () => void }) => (
    <Card>
        <div className="space-y-3 px-4 py-4">
            <div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="h-5 w-5" /><span className="font-semibold">{r.interaction.disposition ? dispositionDef(r.interaction.disposition).label : "Saved"}</span>
                <span className="text-sm text-[#6b7280]">· {r.interaction.customerName} · {r.interaction.endedAt && r.interaction.startedAt ? fmtDuration(r.interaction.endedAt - r.interaction.startedAt) : ""}</span></div>
            {r.created.length > 0 && <ul className="space-y-1 text-sm">{r.created.map((c, i) => <li key={i} className="flex gap-2"><Pill tone={c.kind === "TICKET" ? "orange" : c.kind === "SMS" ? "blue" : "gray"}>{c.kind === "TASK" ? "Queued" : c.kind === "SMS" ? "SMS" : "Ticket"}</Pill>{c.text}</li>)}</ul>}
            {r.nextRetryAt && !r.created.length && <p className="text-sm text-[#4b5563]">Next try {dayTime(r.nextRetryAt)}.</p>}
            {r.task.status === "OPEN" && !r.nextRetryAt && <p className="text-sm text-[#4b5563]">This item stays in the queue.</p>}
            <div className="flex flex-wrap gap-2"><Btn onClick={onNext}><PhoneCall className="h-4 w-4" />Next call</Btn><Btn kind="outline" onClick={onClose}>Done</Btn></div>
        </div>
    </Card>
);
