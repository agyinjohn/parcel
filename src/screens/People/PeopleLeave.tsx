/**
 * HR-013 Leave: requests from staff (My HR), decisions with a reason, and leave recorded by the manager.
 */
import { useMemo, useState } from "react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import { LEAVE_TYPE_LABEL, workingDays, type LeaveRequest, type LeaveType } from "../../utils/peopleRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, dayTime, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { FileUpload, fmtIso, isoDay } from "./peopleUi";

const STATUS_TONE = { PENDING: "amber", APPROVED: "green", TAKEN: "green", DECLINED: "red", CANCELLED: "gray" } as const;

export const PeopleLeave = () => {
    const { officeId, openFile } = usePeople();
    const { showToast } = useToast();
    const [status, setStatus] = useState("PENDING");
    const list = useLoad(() => peopleService.listLeave({ officeId, status: status || undefined }), [officeId, status]);
    const [decide, setDecide] = useState<{ l: LeaveRequest; approve: boolean } | null>(null);
    const [record, setRecord] = useState(false);
    const today = isoDay();
    const away = useLoad(() => peopleService.listLeave({ officeId, status: "APPROVED" }), [officeId]);
    const awayNow = (away.data ?? []).filter((l) => l.from <= today && l.to >= today);

    return (
        <div className="space-y-4">
            <Card title={`Away today (${awayNow.length})`}>
                {awayNow.length === 0 ? <p className="px-4 py-3 text-sm text-[#6b7280]">Nobody is on approved leave today.</p> : (
                    <ul className="flex flex-wrap gap-2 px-4 py-3">{awayNow.map((l) => <li key={l.id}><button onClick={() => openFile(l.employeeId, "attendance")} className="rounded-full bg-sky-50 px-3 py-1 text-sm text-sky-800 ring-1 ring-sky-200">{l.employeeName} · {LEAVE_TYPE_LABEL[l.type].toLowerCase()} until {fmtIso(l.to)}{l.coverName && ` · cover: ${l.coverName}`}</button></li>)}</ul>
                )}
            </Card>
            <Card title="Leave" actions={
                <div className="flex gap-2">
                    <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Status">
                        <option value="PENDING">Waiting for a decision</option><option value="APPROVED">Approved</option><option value="DECLINED">Declined</option><option value="CANCELLED">Cancelled</option><option value="">All</option>
                    </Select>
                    <Btn small onClick={() => setRecord(true)}>Record leave</Btn>
                </div>
            }>
                {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : !list.data?.length ? <Empty>{status === "PENDING" ? "No leave requests waiting." : "Nothing here."}</Empty> : (
                    <Table head={["Name", "Type", "Dates", "Days", "Cover / handover", "Requested", "Status", ""]}>
                        {list.data.map((l) => (
                            <tr key={l.id}>
                                <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(l.employeeId, "attendance")}>{l.employeeName}</button></td>
                                <td className="px-3 py-2">{LEAVE_TYPE_LABEL[l.type]}{l.reason && <div className="max-w-[180px] truncate text-xs text-[#6b7280]" title={l.reason}>{l.reason}</div>}</td>
                                <td className="px-3 py-2">{fmtIso(l.from)} – {fmtIso(l.to)}</td>
                                <td className="px-3 py-2">{l.days}</td>
                                <td className="px-3 py-2 text-xs">{l.coverName ?? "—"}{l.handoverNote && <div className="max-w-[200px] truncate text-[#6b7280]" title={l.handoverNote}>{l.handoverNote}</div>}{l.attachmentUrl && <a className="text-[#ea690c] underline" href={l.attachmentUrl} target="_blank" rel="noreferrer">note</a>}</td>
                                <td className="px-3 py-2 text-xs">{dayTime(l.requestedAt)}{l.retroactive && <div className="text-amber-700">recorded after the fact</div>}</td>
                                <td className="px-3 py-2"><Pill tone={STATUS_TONE[l.status]}>{l.status.charAt(0) + l.status.slice(1).toLowerCase()}</Pill>{l.decidedByName && <div className="text-xs text-[#6b7280]">{l.decidedByName}{l.decisionNote && `: ${l.decisionNote}`}</div>}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-right">
                                    {l.status === "PENDING" && <><Btn small onClick={() => setDecide({ l, approve: true })}>Approve</Btn> <Btn small kind="outline" onClick={() => setDecide({ l, approve: false })}>Decline</Btn></>}
                                    {l.status === "APPROVED" && l.from > today && <Btn small kind="ghost" onClick={async () => { const r = await peopleService.cancelLeave(l.id, "Cancelled by manager"); if (r.success) { showToast("Leave cancelled", "success"); list.reload(); } else showToast(r.message, "error"); }}>Cancel</Btn>}
                                </td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            {decide && <Decide l={decide.l} approve={decide.approve} onClose={() => setDecide(null)} onSaved={() => { setDecide(null); list.reload(); away.reload(); }} />}
            {record && <LeaveForm onClose={() => setRecord(false)} onSaved={() => { setRecord(false); list.reload(); away.reload(); }} />}
        </div>
    );
};

const Decide = ({ l, approve, onClose, onSaved }: { l: LeaveRequest; approve: boolean; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [note, setNote] = useState("");
    const save = async () => {
        const ok = await run(() => peopleService.decideLeave(l.id, approve, note || undefined), showToast, approve ? "Leave approved" : "Leave declined");
        if (ok) onSaved();
    };
    return (
        <Modal title={`${approve ? "Approve" : "Decline"} ${l.employeeName}'s leave`} subtitle={`${LEAVE_TYPE_LABEL[l.type]} · ${fmtIso(l.from)} to ${fmtIso(l.to)} · ${l.days} working day${l.days === 1 ? "" : "s"}`} onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn kind={approve ? "primary" : "danger"} onClick={save} disabled={busy || (!approve && !note.trim())}>{approve ? "Approve" : "Decline"}</Btn></>}>
            <div className="space-y-3 text-sm">
                {l.coverName ? <p>Cover: <b>{l.coverName}</b>{l.handoverNote && <> · {l.handoverNote}</>}</p> : <p className="text-amber-700">No cover named. Make sure the station can run without them.</p>}
                <Field label={approve ? "Note (optional)" : "Reason for declining"} hint={!approve ? "E.g. coverage, peak period. Suggest other dates if you can." : undefined}><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
        </Modal>
    );
};

/** Manager records leave for someone (approved straight away); used here and in the personnel file. */
export const LeaveForm = ({ employeeId, onClose, onSaved }: { employeeId?: string; onClose: () => void; onSaved: () => void }) => {
    const { staff, settings } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [who, setWho] = useState(employeeId ?? "");
    const [type, setType] = useState<LeaveType>("ANNUAL");
    const [from, setFrom] = useState(isoDay());
    const [to, setTo] = useState(isoDay());
    const [reason, setReason] = useState("");
    const [cover, setCover] = useState("");
    const [handover, setHandover] = useState("");
    const [url, setUrl] = useState<string | null>(null);
    const [retro, setRetro] = useState(false);
    const person = staff.find((e) => e.id === who);
    const days = useMemo(() => workingDays(from, to, { workSaturday: settings.workSaturday, holidays: settings.publicHolidays }), [from, to, settings]);
    const save = async () => {
        const ok = await run(() => peopleService.recordLeave({ employeeId: who, type, from, to, reason: reason || null, coverEmployeeId: cover || null, handoverNote: handover || null, attachmentUrl: url, retroactive: retro }), showToast, "Leave recorded");
        if (ok) onSaved();
    };
    return (
        <Modal title="Record leave" subtitle="Leave you record is approved straight away. Staff request their own from My HR." onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !who || days <= 0}>Record leave</Btn></>}>
            <div className="space-y-3">
                {!employeeId && <Field label="Who"><Select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>{staff.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle}</option>)}</Select></Field>}
                <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value as LeaveType)}>{(Object.keys(LEAVE_TYPE_LABEL) as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>)}</Select></Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="From"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></Field>
                    <Field label="To"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
                </div>
                <p className="text-xs text-[#6b7280]">{days} working day{days === 1 ? "" : "s"} ({settings.workSaturday ? "Mon–Sat" : "Mon–Fri"}, public holidays excluded){type === "ANNUAL" && " · comes off the annual balance"}.</p>
                <Check checked={retro} onChange={setRetro}>Recording after the fact (sickness, emergency)</Check>
                <Field label={retro ? "Reason (required)" : "Reason"}><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Field label="Who covers"><Select value={cover} onChange={(e) => setCover(e.target.value)}><option value="">—</option>{staff.filter((e) => e.id !== who && (!person || e.officeId === person.officeId)).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle}</option>)}</Select></Field>
                <Field label="Handover"><TextArea value={handover} onChange={(e) => setHandover(e.target.value)} placeholder="Open parcels, cash, keys, anything the cover needs to know" /></Field>
                {(type === "SICK" || type === "MATERNITY") && <Field label="Medical note"><FileUpload url={url} onChange={setUrl} /></Field>}
            </div>
        </Modal>
    );
};
