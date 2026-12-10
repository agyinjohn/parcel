/**
 * HR-021/022 transfers, promotions and acting; HR-025 exits. Both need clearance: parcels, cash, vehicle,
 * keys and fuel are checked from ParcelFlow records, the rest is ticked. "Separation does not cancel unresolved accountability."
 */
import { useState } from "react";
import { CheckCircle2, Circle, MinusCircle } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type Exit, type Movement } from "../../services/peopleService";
import {
    CLEARANCE_ITEMS, MOVEMENT_LABEL, ROLE_LABEL, SEPARATION_LABEL, accountabilityText, clearanceOutstanding,
    type ClearanceKey, type MovementKind, type SeparationType, type StaffRole,
} from "../../utils/peopleRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, TextArea, day, fromDateInput, money, toDateInput, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { FileUpload } from "./peopleUi";

export const PeopleMoves = () => {
    const { officeId, openFile } = usePeople();
    const [showDone, setShowDone] = useState(false);
    const moves = useLoad(() => peopleService.listMovements({ officeId }), [officeId]);
    const exits = useLoad(() => peopleService.listExits({ officeId, status: showDone ? undefined : "OPEN" }), [officeId, showDone]);
    const [move, setMove] = useState<Movement | null>(null);
    const [exit, setExit] = useState<Exit | null>(null);
    const [newMove, setNewMove] = useState(false);
    const [newExit, setNewExit] = useState(false);
    const moveRows = (moves.data ?? []).filter((m) => showDone || ["PROPOSED", "APPROVED"].includes(m.status) || (m.status === "COMPLETED" && !m.orientation));
    return (
        <div className="space-y-4">
            <div className="flex justify-end"><Check checked={showDone} onChange={setShowDone}>Show completed</Check></div>
            <Card title="Exits" actions={<Btn small onClick={() => setNewExit(true)}>Start an exit</Btn>}>
                {exits.loading && !exits.data ? <Loading /> : exits.error ? <ErrorNote message={exits.error} onRetry={exits.reload} /> : !exits.data?.length ? <Empty>No one leaving.</Empty> : (
                    <ul className="divide-y divide-[#eef0f2]">
                        {exits.data.map((x) => {
                            const left = x.status === "OPEN" ? clearanceOutstanding(x.clearance, x.waived, true) : [];
                            return (
                                <li key={x.id}>
                                    <button onClick={() => setExit(x)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
                                        <div className="min-w-0 flex-1">
                                            <div className="font-medium">{x.employeeName} <span className="font-normal text-[#6b7280]">· {SEPARATION_LABEL[x.type]} · {x.officeName}</span></div>
                                            <div className="text-xs text-[#6b7280]">Final day {day(x.finalDay)}{accountabilityText(x.accountability).length > 0 && x.status === "OPEN" && <span className="text-red-700"> · {accountabilityText(x.accountability).join("; ")}</span>}</div>
                                        </div>
                                        {x.status === "CLOSED" ? <Pill tone="gray">Closed</Pill> : left.length ? <Pill tone="amber">{left.length} to clear</Pill> : <Pill tone="green">Cleared</Pill>}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
            <Card title="Transfers, promotions and acting" actions={<Btn small kind="outline" onClick={() => setNewMove(true)}>Propose a move</Btn>}>
                {moves.loading && !moves.data ? <Loading /> : moves.error ? <ErrorNote message={moves.error} onRetry={moves.reload} /> : moveRows.length === 0 ? <Empty>No moves in progress.</Empty> : (
                    <ul className="divide-y divide-[#eef0f2]">
                        {moveRows.map((m) => (
                            <li key={m.id}>
                                <button onClick={() => setMove(m)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-gray-50">
                                    <div className="min-w-0 flex-1">
                                        <div className="font-medium"><span role="link" className="hover:underline" onClick={(e) => { e.stopPropagation(); openFile(m.employeeId, "moves"); }}>{m.employeeName}</span> <span className="font-normal text-[#6b7280]">· {MOVEMENT_LABEL[m.kind]}</span></div>
                                        <div className="text-xs text-[#6b7280]">{m.fromOfficeName} {ROLE_LABEL[m.fromRole].toLowerCase()} → {m.toOfficeName} {(m.newJobTitle ?? ROLE_LABEL[m.toRole]).toLowerCase()} · from {day(m.effectiveOn)}{m.endsOn && ` to ${day(m.endsOn)}`}</div>
                                    </div>
                                    {m.status === "COMPLETED" && !m.orientation && <Pill tone="amber">Orientation due</Pill>}
                                    <Pill tone={m.status === "COMPLETED" ? "green" : m.status === "CANCELLED" ? "gray" : m.status === "APPROVED" ? "blue" : "amber"}>{m.status === "PROPOSED" ? "Waiting for HQ" : m.status.charAt(0) + m.status.slice(1).toLowerCase()}</Pill>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
            {move && <MoveModal m={move} onClose={() => { setMove(null); moves.reload(); }} />}
            {exit && <ExitModal x={exit} onClose={() => { setExit(null); exits.reload(); }} />}
            {newMove && <MovementForm onClose={() => setNewMove(false)} onSaved={() => { setNewMove(false); moves.reload(); }} />}
            {newExit && <StartExit onClose={() => setNewExit(false)} onSaved={() => { setNewExit(false); exits.reload(); }} />}
        </div>
    );
};

const ORIENTATION_HINT = "HR-021: the receiving manager walks them through the new station or role: people, local routes and customers, cash and custody rules, safety, who to call. Note what was covered.";

const OrientationInline = ({ m, onSaved }: { m: Movement; onSaved: (r: Movement | null) => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [note, setNote] = useState("");
    return (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
            <div className="font-semibold">Orientation at the new post</div>
            <p className="text-xs text-[#6b7280]">{ORIENTATION_HINT}</p>
            <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Met the team, rode the Osu loop with Kwame, went through cash-up and the safe" />
            <Btn small disabled={busy || !note.trim()} onClick={async () => onSaved(await run(() => peopleService.recordOrientation(m.id, note), showToast, "Orientation recorded"))}>Record orientation</Btn>
        </div>
    );
};

export const Orientation = ({ movementId, onClose, onSaved }: { movementId: string; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [note, setNote] = useState("");
    const save = async () => { if (await run(() => peopleService.recordOrientation(movementId, note), showToast, "Orientation recorded")) onSaved(); };
    return (
        <Modal title="Record orientation" subtitle={ORIENTATION_HINT} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !note.trim()}>Save</Btn></>}>
            <Field label="What was covered"><TextArea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Modal>
    );
};

/** The clearance list for a move or an exit. */
const Clearance = ({ target, forExit, onTick, onWaive, locked }: {
    target: { clearance: Partial<Record<ClearanceKey, boolean>>; waived: Partial<Record<ClearanceKey, string>> };
    forExit: boolean; locked: boolean; onTick: (k: ClearanceKey, v: boolean) => void; onWaive: (k: ClearanceKey) => void;
}) => {
    const { isAdmin } = usePeople();
    return (
        <ul className="divide-y divide-[#f1f2f4] rounded-lg border">
            {CLEARANCE_ITEMS.filter((i) => forExit || !i.exitOnly).map((i) => {
                const done = !!target.clearance[i.key];
                const waived = target.waived[i.key];
                return (
                    <li key={i.key} className="flex items-start gap-2 px-3 py-2 text-sm">
                        {done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : waived ? <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-300" />}
                        <div className="min-w-0 flex-1">
                            {i.label}{i.optional && <span className="text-xs text-[#6b7280]"> (optional)</span>}
                            <div className="text-xs text-[#6b7280]">{i.auto ? (i.key === "access" ? "Done when access is removed" : "Checked from ParcelFlow records") : "Ticked by the manager"}{waived && <> · waived: {waived}</>}</div>
                        </div>
                        {!locked && !i.auto && <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#ea690c]" checked={done} onChange={(e) => onTick(i.key, e.target.checked)} aria-label={i.label} />}
                        {!locked && isAdmin && !done && !waived && <button className="text-xs text-[#6b7280] underline" onClick={() => onWaive(i.key)}>Waive</button>}
                    </li>
                );
            })}
        </ul>
    );
};

const MoveModal = ({ m: initial, onClose }: { m: Movement; onClose: () => void }) => {
    const { isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [m, setM] = useState(initial);
    const [handover, setHandover] = useState("");
    const [note, setNote] = useState("");
    const left = clearanceOutstanding({ ...m.clearance, access: true }, m.waived, false);
    const apply = (r: Movement | null) => { if (r) setM(r); };
    const waive = async (k: ClearanceKey) => { const why = window.prompt("Why is this being waived?"); if (why) apply(await run(() => peopleService.tickMovement(m.id, k, false, why), showToast, "Waived")); };
    return (
        <Modal wide title={`${m.employeeName}: ${MOVEMENT_LABEL[m.kind]}`} subtitle={`${m.fromOfficeName} ${ROLE_LABEL[m.fromRole].toLowerCase()} → ${m.toOfficeName} ${(m.newJobTitle ?? ROLE_LABEL[m.toRole]).toLowerCase()} · from ${day(m.effectiveOn)}${m.endsOn ? ` to ${day(m.endsOn)}` : ""}`} onClose={onClose}
            footer={<Btn kind="outline" onClick={onClose}>Close</Btn>}>
            <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3 text-sm">
                    <p><b>Reason:</b> {m.reason}</p>
                    {m.newSalary != null && <p><b>New salary:</b> {money(m.newSalary)}</p>}
                    <p className="text-xs text-[#6b7280]">Proposed by {m.proposedByName}{m.approvedByName && ` · ${m.status === "CANCELLED" ? "declined" : "approved"} by ${m.approvedByName} ${day(m.approvedAt)}`}</p>
                    {m.status === "PROPOSED" && (isAdmin ? (
                        <div className="space-y-2 rounded-lg border p-3">
                            <div className="font-semibold">HQ decision</div>
                            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" />
                            <div className="flex gap-2"><Btn small disabled={busy} onClick={async () => apply(await run(() => peopleService.approveMovement(m.id, true, note), showToast, "Approved"))}>Approve</Btn><Btn small kind="outline" disabled={busy} onClick={async () => apply(await run(() => peopleService.approveMovement(m.id, false, note), showToast, "Not approved"))}>Don't approve</Btn></div>
                        </div>
                    ) : <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">Waiting for HQ to approve.</p>)}
                    {m.status === "APPROVED" && (
                        <div className="space-y-2 rounded-lg border p-3">
                            <div className="font-semibold">Complete the move</div>
                            <p className="text-xs text-[#6b7280]">On completion ParcelFlow changes their station and role, so access follows the new job. Anything they still hold from the old role stays theirs to settle.</p>
                            <TextArea value={handover} onChange={(e) => setHandover(e.target.value)} placeholder="Handover: what was handed to whom (keys, float, open parcels)" />
                            {left.length > 0 && <p className="text-xs text-amber-800">Still to clear: {left.map((i) => i.label.toLowerCase()).join("; ")}</p>}
                            <Btn small disabled={busy || left.length > 0 || !handover.trim()} onClick={async () => apply(await run(() => peopleService.completeMovement(m.id, handover), showToast, "Move completed"))}>Complete</Btn>
                        </div>
                    )}
                    {m.handoverNote && <p><b>Handover:</b> {m.handoverNote}</p>}
                    {m.status === "COMPLETED" && (m.orientation
                        ? <p><b>Orientation:</b> {day(m.orientation.at)}{m.orientation.byName && ` by ${m.orientation.byName}`}. {m.orientation.note}</p>
                        : <OrientationInline m={m} onSaved={apply} />)}
                    {m.reviewOn && <p className="text-xs text-[#6b7280]">Review on {day(m.reviewOn)}</p>}
                </div>
                <div>
                    <div className="mb-2 text-sm font-semibold">Clearance from the old role</div>
                    {m.accountability && accountabilityText(m.accountability).length > 0 && <p className="mb-2 text-xs text-red-700">{accountabilityText(m.accountability).join("; ")}</p>}
                    <Clearance target={m} forExit={false} locked={m.status !== "APPROVED" && m.status !== "PROPOSED"} onTick={async (k, v) => apply(await run(() => peopleService.tickMovement(m.id, k, v), showToast))} onWaive={waive} />
                </div>
            </div>
        </Modal>
    );
};

const ExitModal = ({ x: initial, onClose }: { x: Exit; onClose: () => void }) => {
    const { isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [x, setX] = useState(initial);
    const [pay, setPay] = useState(String(x.finalPayAmount ?? ""));
    const [interview, setInterview] = useState(x.exitInterviewNote ?? "");
    const left = clearanceOutstanding(x.clearance, x.waived, true);
    const open = x.status === "OPEN";
    const apply = (r: Exit | null) => { if (r) setX(r); };
    const waive = async (k: ClearanceKey) => { const why = window.prompt("Why is this being waived? (e.g. police report for a stolen phone)"); if (why) apply(await run(() => peopleService.tickExit(x.id, k, false, why), showToast, "Waived")); };
    return (
        <Modal wide title={`${x.employeeName}: ${SEPARATION_LABEL[x.type]}`} subtitle={`Notice ${day(x.noticeOn)} · final day ${day(x.finalDay)} · ${x.officeName}`} onClose={onClose}
            footer={<>
                <Btn kind="outline" onClick={onClose}>Close</Btn>
                {open && <Btn disabled={busy || left.length > 0} onClick={async () => { const r = await run(() => peopleService.closeExit(x.id), showToast, "Exit closed; the record is kept"); if (r) { setX(r); } }}>Close exit</Btn>}
            </>}>
            <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3 text-sm">
                    {x.reason && <p><b>Reason:</b> {x.reason}</p>}
                    {x.documentUrl && <p><a href={x.documentUrl} target="_blank" rel="noreferrer" className="text-[#ea690c] underline">Resignation / notice letter</a></p>}
                    {accountabilityText(x.accountability).length > 0 && open && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">Still held: {accountabilityText(x.accountability).join("; ")}. Settle these in ParcelFlow (reassign parcels, cash-up, check the vehicle in) before the final day.</div>
                    )}
                    <div className="space-y-2 rounded-lg border p-3">
                        <div className="font-semibold">ParcelFlow access</div>
                        {x.accessRemovedAt ? <p>Removed {day(x.accessRemovedAt)}.</p> : open && <><p className="text-xs text-[#6b7280]">Removed automatically at the end of the final day. Remove it now if they shouldn't have access during notice (e.g. dismissal).</p><Btn small kind="danger" disabled={busy} onClick={async () => apply(await run(() => peopleService.removeAccess(x.id), showToast, "Access removed"))}>Remove access now</Btn></>}
                    </div>
                    <div className="space-y-2 rounded-lg border p-3">
                        <Field label="Final pay (GHS)" hint={isAdmin ? "Salary to the final day, unused leave, less anything owed. Approved by finance." : "Worked out by HQ / finance."}><Input type="number" min={0} disabled={!isAdmin || !open} value={pay} onChange={(e) => setPay(e.target.value)} /></Field>
                        <Field label="Exit interview notes"><TextArea disabled={!open} value={interview} onChange={(e) => setInterview(e.target.value)} placeholder="Why they're leaving; what would have kept them" /></Field>
                        {open && <Btn small kind="outline" disabled={busy} onClick={async () => apply(await run(() => peopleService.updateExit(x.id, { ...(isAdmin ? { finalPayAmount: pay ? Number(pay) : null } : {}), exitInterviewNote: interview || null }), showToast, "Saved"))}>Save</Btn>}
                    </div>
                    {x.status === "CLOSED" && <p className="text-xs text-[#6b7280]">Closed {day(x.closedAt)} by {x.closedByName}. The personnel file is kept.</p>}
                </div>
                <div>
                    <div className="mb-2 text-sm font-semibold">Clearance {open && left.length > 0 && <span className="font-normal text-amber-700">· {left.length} to go</span>}</div>
                    <Clearance target={x} forExit locked={!open} onTick={async (k, v) => apply(await run(() => peopleService.tickExit(x.id, k, v), showToast))} onWaive={waive} />
                </div>
            </div>
        </Modal>
    );
};

export const MovementForm = ({ employeeId, onClose, onSaved }: { employeeId?: string; onClose: () => void; onSaved: () => void }) => {
    const { staff, stations, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [who, setWho] = useState(employeeId ?? "");
    const [kind, setKind] = useState<MovementKind>("TRANSFER");
    const e = staff.find((x) => x.id === who);
    const [toOffice, setToOffice] = useState("");
    const [toRole, setToRole] = useState<StaffRole | "">("");
    const [title, setTitle] = useState("");
    const [from, setFrom] = useState(toDateInput(Date.now() + 7 * 864e5));
    const [until, setUntil] = useState("");
    const [reason, setReason] = useState("");
    const [salary, setSalary] = useState("");
    const save = async () => {
        const ok = await run(() => peopleService.proposeMovement({ employeeId: who, kind, toOfficeId: toOffice || e?.officeId || "", toRole: (toRole || e?.role) as StaffRole, newJobTitle: title || null, effectiveOn: fromDateInput(from) ?? Date.now(), endsOn: kind === "ACTING" ? fromDateInput(until) : null, reason, newSalary: isAdmin && salary ? Number(salary) : null }), showToast, isAdmin ? "Proposed; approve it to go ahead" : "Proposed; HQ will approve");
        if (ok) onSaved();
    };
    return (
        <Modal title="Propose a move" subtitle="HQ approves transfers, promotions and acting appointments." onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !who || !reason.trim()}>Propose</Btn></>}>
            <div className="space-y-3">
                {!employeeId && <Field label="Who"><Select value={who} onChange={(x) => setWho(x.target.value)}><option value="">Choose…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.jobTitle} · {s.officeName}</option>)}</Select></Field>}
                <Field label="Kind"><Select value={kind} onChange={(x) => setKind(x.target.value as MovementKind)}>{(Object.keys(MOVEMENT_LABEL) as MovementKind[]).map((k) => <option key={k} value={k}>{MOVEMENT_LABEL[k]}</option>)}</Select></Field>
                {kind === "TRANSFER" ? (
                    <Field label="To station"><Select value={toOffice} onChange={(x) => setToOffice(x.target.value)}><option value="">Choose…</option>{stations.filter((s) => s.id !== e?.officeId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                ) : (
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="New role"><Select value={toRole} onChange={(x) => setToRole(x.target.value as StaffRole)}><option value="">Same role</option>{(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
                        <Field label="New job title"><Input value={title} onChange={(x) => setTitle(x.target.value)} /></Field>
                    </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Effective from"><Input type="date" value={from} onChange={(x) => setFrom(x.target.value)} /></Field>
                    {kind === "ACTING" && <Field label="Acting until"><Input type="date" value={until} onChange={(x) => setUntil(x.target.value)} /></Field>}
                </div>
                <Field label="Reason" hint={kind === "PROMOTION" ? "Evidence: reviews, training signed off for the new role." : kind === "ACTING" ? "Who they're covering and why." : undefined}><TextArea value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
                {isAdmin && kind === "PROMOTION" && <Field label="New monthly salary (GHS, optional)"><Input type="number" min={0} value={salary} onChange={(x) => setSalary(x.target.value)} /></Field>}
                <p className="text-xs text-[#6b7280]">They'll need training signed off for any new controlled skills before working alone in the new role.</p>
            </div>
        </Modal>
    );
};

export const StartExit = ({ employeeId, onClose, onSaved }: { employeeId?: string; onClose: () => void; onSaved: () => void }) => {
    const { staff, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [who, setWho] = useState(employeeId ?? "");
    const [type, setType] = useState<SeparationType>("RESIGNATION");
    const [notice, setNotice] = useState(toDateInput(Date.now()));
    const [final, setFinal] = useState(toDateInput(Date.now() + 30 * 864e5));
    const [reason, setReason] = useState("");
    const [url, setUrl] = useState<string | null>(null);
    const types = (Object.keys(SEPARATION_LABEL) as SeparationType[]).filter((t) => isAdmin || !["TERMINATION", "DISMISSAL"].includes(t));
    const save = async () => {
        const ok = await run(() => peopleService.startExit({ employeeId: who, type, noticeOn: fromDateInput(notice) ?? Date.now(), finalDay: fromDateInput(final) ?? Date.now(), reason: reason || undefined, documentUrl: url }), showToast, "Exit started; work through clearance");
        if (ok) onSaved();
    };
    return (
        <Modal title="Start an exit" onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !who}>Start exit</Btn></>}>
            <div className="space-y-3">
                {!employeeId && <Field label="Who"><Select value={who} onChange={(x) => setWho(x.target.value)}><option value="">Choose…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.jobTitle}</option>)}</Select></Field>}
                <Field label="Type"><Select value={type} onChange={(x) => setType(x.target.value as SeparationType)}>{types.map((t) => <option key={t} value={t}>{SEPARATION_LABEL[t]}</option>)}</Select></Field>
                {!isAdmin && <p className="text-xs text-[#6b7280]">Termination and dismissal are decided by HQ (dismissal through a disciplinary case).</p>}
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Notice given"><Input type="date" value={notice} onChange={(x) => setNotice(x.target.value)} /></Field>
                    <Field label="Final working day"><Input type="date" value={final} onChange={(x) => setFinal(x.target.value)} /></Field>
                </div>
                <Field label="Reason / notes"><TextArea value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
                <Field label="Letter"><FileUpload url={url} onChange={setUrl} label="Attach the letter" /></Field>
                <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-[#6b7280]">They stop getting new parcels after the final day, booked leave after it is cancelled, and ParcelFlow access ends with the final day. The exit can only close when parcels, cash, vehicle, keys, fuel advances, uniform and devices are cleared.</p>
            </div>
        </Modal>
    );
};
