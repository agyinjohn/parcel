/**
 * One person's personnel file (HR-008/009 + Appendix A): details, documents, onboarding, training, probation,
 * attendance and leave, reviews, cases, moves and exit, and the history of everything done.
 */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Circle } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type EmployeeDetail } from "../../services/peopleService";
import {
    ATTENDANCE_LABEL, CASE_KIND_LABEL, CASE_STATUS_LABEL, EMPLOYEE_STATUS_LABEL, EMPLOYMENT_TYPE_LABEL, FILE_DOC_LABEL, LEAVE_TYPE_LABEL, MOVEMENT_LABEL, ONBOARDING_ITEMS,
    PROBATION_CHECKPOINTS, PROBATION_DECISION_LABEL, PROBATION_RATINGS, ROLE_LABEL, SEPARATION_LABEL, accountabilityText, attendanceSummary, competenciesFor,
    fileCompleteness, probationDecisionProblems, probationSchedule, requiredFileDocs, reviewTotal, scorecardFor, trainingState,
    DEVELOPMENTAL_TYPES, END_ASSESSMENT_LABEL, addMonths, endAssessmentProblems, probationTargetProblem,
    type CheckInRating, type EmployeeStatus, type EndAssessment, type EndAssessmentOutcome, type FileDocType, type ProbationDecision,
} from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, dayTime, fromDateInput, money, time, toDateInput, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { FileUpload, StatusPill, TrainingPill, currentQuarter, fmtIso, pct } from "./peopleUi";
import { TrainingRecordModal } from "./PeopleTraining";
import { LeaveForm } from "./PeopleLeave";
import { KpiPlanModal, ReviewModal, StartReview } from "./PeoplePerformance";
import { CaseModal, OpenCase } from "./PeopleCases";
import { MovementForm, Orientation, StartExit } from "./PeopleMoves";
import { printOfferLetter } from "./offerLetter";

const SECTIONS = [
    { key: "details", label: "Details" },
    { key: "file", label: "File" },
    { key: "onboarding", label: "Onboarding" },
    { key: "training", label: "Training" },
    { key: "probation", label: "Probation" },
    { key: "attendance", label: "Attendance & leave" },
    { key: "reviews", label: "Reviews" },
    { key: "cases", label: "Cases" },
    { key: "moves", label: "Moves & exit" },
    { key: "history", label: "History" },
];

export const EmployeeFile = ({ employeeId, initialSection, onClose }: { employeeId: string; initialSection?: string; onClose: () => void }) => {
    const d = useLoad(() => peopleService.getEmployee(employeeId), [employeeId]);
    const [section, setSection] = useState(SECTIONS.some((s) => s.key === initialSection) ? initialSection! : "details");
    const e = d.data?.employee;
    return (
        <Modal wide onClose={onClose}
            title={e ? e.name : "Personnel file"}
            subtitle={e && <span className="flex flex-wrap items-center gap-2">{e.staffNo} · {e.jobTitle} · {e.officeName} <StatusPill status={e.status} /></span>}
            footer={<Btn kind="outline" onClick={onClose}>Close</Btn>}>
            {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorNote message={d.error ?? "Couldn't load"} onRetry={d.reload} /> : (
                <div className="space-y-4">
                    <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist">
                        {SECTIONS.map((s) => (
                            <button key={s.key} role="tab" aria-selected={section === s.key} onClick={() => setSection(s.key)}
                                className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium ${section === s.key ? "bg-neutral-800 text-white" : "bg-gray-100 text-neutral-700 hover:bg-gray-200"}`}>{s.label}</button>
                        ))}
                    </div>
                    {e!.untrainedControlled && e!.untrainedControlled.length > 0 && e!.status !== "SEPARATED" && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Not signed off for: {e!.untrainedControlled.map((k) => competenciesFor(e!.role).find((c) => c.key === k)?.label ?? k).join("; ")}. No independent work on these yet.
                        </div>
                    )}
                    {section === "details" && <Details d={d.data} reload={d.reload} />}
                    {section === "file" && <Documents d={d.data} reload={d.reload} />}
                    {section === "onboarding" && <Onboarding d={d.data} reload={d.reload} />}
                    {section === "training" && <Training d={d.data} reload={d.reload} />}
                    {section === "probation" && <ProbationSection d={d.data} reload={d.reload} />}
                    {section === "attendance" && <AttendanceLeave d={d.data} reload={d.reload} />}
                    {section === "reviews" && <Reviews d={d.data} reload={d.reload} />}
                    {section === "cases" && <Cases d={d.data} reload={d.reload} />}
                    {section === "moves" && <Moves d={d.data} reload={d.reload} />}
                    {section === "history" && (
                        <ul className="space-y-2 text-sm">
                            {d.data.timeline.length === 0 ? <Empty>Nothing recorded yet.</Empty> : d.data.timeline.slice().sort((a, b) => b.at - a.at).map((t, i) => (
                                <li key={i} className="flex gap-3"><span className="w-32 shrink-0 text-xs text-[#6b7280]">{dayTime(t.at)}</span><span>{t.text}{t.byName && <span className="text-xs text-[#6b7280]"> · {t.byName}</span>}</span></li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </Modal>
    );
};

type P = { d: EmployeeDetail; reload: () => void };
const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-3 border-b border-[#f1f2f4] py-1.5 text-sm last:border-0"><span className="text-[#6b7280]">{k}</span><span className="text-right font-medium">{v}</span></div>;

const Details = ({ d, reload }: P) => {
    const { isAdmin, staff, settings } = usePeople();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const e = d.employee;
    const [edit, setEdit] = useState(false);
    const [pay, setPay] = useState(false);
    const [statusTo, setStatusTo] = useState<EmployeeStatus | "">("");
    const [statusWhy, setStatusWhy] = useState("");
    const [f, setF] = useState({ name: e.name, phoneNumber: e.phoneNumber, email: e.email ?? "", jobTitle: e.jobTitle, shiftStart: e.shiftStart ?? "", supervisorId: e.supervisorId ?? "", emergencyContact: e.emergencyContact ?? "", end: toDateInput(e.endDate) });
    const [sal, setSal] = useState({ amount: String(e.monthlySalary ?? ""), allow: String(e.allowances ?? ""), on: toDateInput(Date.now()), reason: "" });
    const save = async () => {
        const ok = await run(() => peopleService.updateEmployee(e.id, { name: f.name, phoneNumber: f.phoneNumber, email: f.email || null, jobTitle: f.jobTitle, shiftStart: f.shiftStart || null, supervisorId: f.supervisorId || null, emergencyContact: f.emergencyContact || null, endDate: f.end ? fromDateInput(f.end) : e.endDate }), showToast, "Saved");
        if (ok) { setEdit(false); reload(); }
    };
    const savePay = async () => {
        const ok = await run(() => peopleService.changeSalary(e.id, { monthlySalary: Number(sal.amount), allowances: sal.allow ? Number(sal.allow) : null, effectiveOn: fromDateInput(sal.on) ?? Date.now(), reason: sal.reason }), showToast, "Pay change recorded");
        if (ok) { setPay(false); reload(); }
    };
    const saveStatus = async () => {
        if (!statusTo) return;
        const ok = await run(() => peopleService.setStatus(e.id, statusTo, statusWhy), showToast, "Status changed");
        if (ok) { setStatusTo(""); setStatusWhy(""); reload(); }
    };
    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Card title="Employment" actions={<div className="flex gap-1">{isAdmin && e.status !== "SEPARATED" && e.status !== "ARCHIVED" && <Btn small kind="ghost" onClick={() => printOfferLetter(e, settings.probationMonths)}>Print offer letter</Btn>}<Btn small kind="ghost" onClick={() => setEdit(true)}>Edit</Btn></div>}>
                <div className="px-4 py-2">
                    <Row k="Role" v={`${e.jobTitle} (${ROLE_LABEL[e.role]})`} />
                    <Row k="Station" v={e.officeName} />
                    <Row k="Type" v={EMPLOYMENT_TYPE_LABEL[e.employmentType]} />
                    <Row k="Started" v={day(e.startDate)} />
                    {e.endDate && <Row k="Ends" v={day(e.endDate)} />}
                    <Row k="Supervisor" v={e.supervisorName ?? "—"} />
                    <Row k="Shift starts" v={e.shiftStart ?? "—"} />
                    <Row k="Phone" v={e.phoneNumber} />
                    {e.email && <Row k="Email" v={e.email} />}
                    <Row k="Emergency contact" v={e.emergencyContact ?? "—"} />
                    <Row k="ParcelFlow login" v={e.accessActive ? <Pill tone="green">Active</Pill> : <Pill tone="gray">None</Pill>} />
                </div>
            </Card>
            <div className="space-y-4">
                {DEVELOPMENTAL_TYPES.includes(e.employmentType) && <AssignmentCard d={d} reload={reload} />}
                {isAdmin && (
                    <Card title="Pay" actions={<Btn small kind="ghost" onClick={() => setPay(true)}>Change pay</Btn>}>
                        <div className="px-4 py-2">
                            <Row k="Monthly salary" v={money(e.monthlySalary)} />
                            <Row k="Allowances" v={money(e.allowances)} />
                        </div>
                        {!!d.salaryHistory?.length && (
                            <ul className="border-t px-4 py-2 text-xs text-[#6b7280]">
                                {d.salaryHistory.slice().sort((a, b) => b.at - a.at).map((s) => <li key={s.id}>{day(s.effectiveOn)}: {money(s.from)} → {money(s.to)} · {s.reason} · {s.approvedByName}</li>)}
                            </ul>
                        )}
                    </Card>
                )}
                <Card title="What they hold now">
                    <div className="px-4 py-3 text-sm">
                        {accountabilityText(d.accountability).length ? <ul className="list-disc pl-5">{accountabilityText(d.accountability).map((t) => <li key={t}>{t}</li>)}</ul> : <span className="text-[#6b7280]">No parcels, cash, vehicle, keys or fuel advances outstanding.</span>}
                    </div>
                </Card>
                {e.status !== "SEPARATED" && e.status !== "ARCHIVED" && (
                    <Card title="Change status">
                        <div className="space-y-2 px-4 py-3">
                            <Select value={statusTo} onChange={(x) => setStatusTo(x.target.value as EmployeeStatus)} aria-label="New status">
                                <option value="">Choose…</option>
                                {(["ONBOARDING", "PROBATION", "CONFIRMED", "ON_LEAVE", ...(isAdmin ? ["SUSPENDED"] : [])] as EmployeeStatus[]).filter((s) => s !== e.status).map((s) => <option key={s} value={s}>{EMPLOYEE_STATUS_LABEL[s]}</option>)}
                            </Select>
                            {statusTo && <Input value={statusWhy} onChange={(x) => setStatusWhy(x.target.value)} placeholder="Reason" />}
                            <p className="text-xs text-[#6b7280]">Resignations, contract ends and dismissals go through Moves &amp; exit so clearance and access are handled. Moves between stations or roles go through Moves.</p>
                            {statusTo && <Btn small onClick={saveStatus} disabled={busy || !statusWhy.trim()}>Change status</Btn>}
                        </div>
                    </Card>
                )}
            </div>
            {edit && (
                <Modal title="Edit details" onClose={() => setEdit(false)} footer={<><Btn kind="outline" onClick={() => setEdit(false)}>Cancel</Btn><Btn onClick={save} disabled={busy}>Save</Btn></>}>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Full name" error={errors.name}><Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} /></Field>
                        <Field label="Phone" error={errors.phoneNumber}><Input value={f.phoneNumber} onChange={(x) => setF({ ...f, phoneNumber: x.target.value.replace(/\D/g, "").slice(0, 10) })} /></Field>
                        <Field label="Email"><Input value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} /></Field>
                        <Field label="Job title"><Input value={f.jobTitle} onChange={(x) => setF({ ...f, jobTitle: x.target.value })} /></Field>
                        <Field label="Shift starts"><Input type="time" value={f.shiftStart} onChange={(x) => setF({ ...f, shiftStart: x.target.value })} /></Field>
                        <Field label="Supervisor" error={errors.supervisorId}><Select value={f.supervisorId} onChange={(x) => setF({ ...f, supervisorId: x.target.value })}><option value="">—</option>{staff.filter((s) => s.id !== e.id && ["MANAGER", "ADMIN", "FRONTDESK"].includes(s.role)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                        {e.endDate != null && <Field label="End date" error={errors.endDate}><Input type="date" value={f.end} onChange={(x) => setF({ ...f, end: x.target.value })} /></Field>}
                        <Field label="Emergency contact" className="sm:col-span-2"><Input value={f.emergencyContact} onChange={(x) => setF({ ...f, emergencyContact: x.target.value })} /></Field>
                    </div>
                </Modal>
            )}
            {pay && (
                <Modal title="Change pay" subtitle="Recorded with the reason and your name; payroll picks it up from the effective date." onClose={() => setPay(false)} footer={<><Btn kind="outline" onClick={() => setPay(false)}>Cancel</Btn><Btn onClick={savePay} disabled={busy}>Save</Btn></>}>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="New monthly salary (GHS)" error={errors.monthlySalary}><Input type="number" min={0} value={sal.amount} onChange={(x) => setSal({ ...sal, amount: x.target.value })} /></Field>
                        <Field label="Allowances (GHS)"><Input type="number" min={0} value={sal.allow} onChange={(x) => setSal({ ...sal, allow: x.target.value })} /></Field>
                        <Field label="Effective from"><Input type="date" value={sal.on} onChange={(x) => setSal({ ...sal, on: x.target.value })} /></Field>
                        <Field label="Reason and approval" error={errors.reason} className="sm:col-span-2"><TextArea value={sal.reason} onChange={(x) => setSal({ ...sal, reason: x.target.value })} placeholder="e.g. Annual review 2026, approved by MD" /></Field>
                    </div>
                </Modal>
            )}
        </div>
    );
};

const Documents = ({ d, reload }: P) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const e = d.employee;
    const comp = fileCompleteness(e.role, e.employmentType, d.documents, Date.now());
    const [type, setType] = useState<FileDocType>(comp.missing[0] ?? "OTHER");
    const [url, setUrl] = useState<string | null>(null);
    const [num, setNum] = useState("");
    const [exp, setExp] = useState("");
    const add = async () => {
        const ok = await run(() => peopleService.addDocument(e.id, { type, url, number: num || null, expiresOn: exp ? fromDateInput(exp) : null }), showToast, "Added to the file");
        if (ok) { setUrl(null); setNum(""); setExp(""); reload(); }
    };
    const required = requiredFileDocs(e.role, e.employmentType);
    const extras = d.documents.filter((x) => !required.includes(x.type));
    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Card title={`Checklist · ${comp.have} of ${comp.required}`}>
                <ul className="divide-y divide-[#f1f2f4]">
                    {[...required.map((t) => ({ t, doc: d.documents.filter((x) => x.type === t).sort((a, b) => b.addedAt - a.addedAt)[0] })), ...extras.map((x) => ({ t: x.type, doc: x }))].map(({ t, doc }, i) => {
                        const expired = doc?.expiresOn && doc.expiresOn < Date.now();
                        return (
                            <li key={`${t}-${i}`} className="flex items-start gap-2 px-4 py-2 text-sm">
                                {doc && !expired ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-300" />}
                                <div className="min-w-0 flex-1">
                                    <div>{FILE_DOC_LABEL[t]}</div>
                                    {doc && <div className="text-xs text-[#6b7280]">{doc.number && <>No. {doc.number} · </>}{doc.expiresOn && <span className={expired ? "text-red-600" : ""}>{expired ? "expired" : "expires"} {day(doc.expiresOn)} · </span>}added {day(doc.addedAt)}{doc.url && <> · <a href={doc.url} target="_blank" rel="noreferrer" className="text-[#ea690c] underline">view</a></>}</div>}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </Card>
            <Card title="Add a document">
                <div className="space-y-3 px-4 py-3">
                    <Field label="Document"><Select value={type} onChange={(x) => setType(x.target.value as FileDocType)}>{(Object.keys(FILE_DOC_LABEL) as FileDocType[]).map((t) => <option key={t} value={t}>{FILE_DOC_LABEL[t]}{comp.missing.includes(t) ? " (missing)" : ""}</option>)}</Select></Field>
                    <Field label="Scan or photo"><FileUpload url={url} onChange={setUrl} /></Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Number (if any)"><Input value={num} onChange={(x) => setNum(x.target.value)} /></Field>
                        <Field label="Expires (if any)"><Input type="date" value={exp} onChange={(x) => setExp(x.target.value)} /></Field>
                    </div>
                    <p className="text-xs text-[#6b7280]">Personnel files are confidential: only the branch manager, HQ and the employee can see them.</p>
                    <Btn onClick={add} disabled={busy || (!url && !num.trim())}>Add to file</Btn>
                </div>
            </Card>
        </div>
    );
};

const Onboarding = ({ d, reload }: P) => {
    const { showToast } = useToast();
    const e = d.employee;
    const done = ONBOARDING_ITEMS.filter((i) => e.onboarding[i.key]).length;
    const tick = async (key: string, v: boolean) => {
        const r = await peopleService.tickOnboarding(e.id, key, v);
        if (r.success) reload(); else showToast(r.message, "error");
    };
    return (
        <Card title={`Onboarding checklist · ${done} of ${ONBOARDING_ITEMS.length}`}>
            <p className="border-b px-4 py-2 text-xs text-[#6b7280]">HR-009: complete within the first week. When every item is ticked, the person moves to probation (or straight to working, for interns, national service and temporary staff). Controlled work still waits for training sign-off.</p>
            <ul className="divide-y divide-[#f1f2f4]">
                {ONBOARDING_ITEMS.map((i) => {
                    const t = e.onboarding[i.key];
                    return (
                        <li key={i.key} className="flex items-start gap-3 px-4 py-2 text-sm">
                            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#ea690c]" checked={!!t} onChange={(x) => tick(i.key, x.target.checked)} aria-label={i.label} />
                            <div className="flex-1">{i.label}{t && <div className="text-xs text-[#6b7280]">{day(t.at)}{t.byName && ` · ${t.byName}`}</div>}{i.key === "policy_ack" && !t && <div className="text-xs text-[#6b7280]">Upload the signed acknowledgement under File first.</div>}</div>
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
};

const Training = ({ d, reload }: P) => {
    const [open, setOpen] = useState<string | null>(null);
    const e = d.employee;
    const now = Date.now();
    return (
        <Card title="Skills for this role">
            <Table head={["Skill", "Status", "Assessment", "Signed off", "Refresher"]}>
                {competenciesFor(e.role).map((c) => {
                    const r = d.training.find((x) => x.competency === c.key);
                    return (
                        <tr key={c.key} className="cursor-pointer hover:bg-gray-50" onClick={() => setOpen(c.key)}>
                            <td className="px-3 py-2">{c.label}{c.controlled && <span className="ml-1 text-xs text-[#6b7280]">(controlled)</span>}</td>
                            <td className="px-3 py-2"><TrainingPill state={trainingState(r, now)} /></td>
                            <td className="px-3 py-2">{r?.assessmentScore != null ? `${r.assessmentScore}%` : "—"}</td>
                            <td className="px-3 py-2">{r?.authorizedAt ? <>{day(r.authorizedAt)}<div className="text-xs text-[#6b7280]">{r.authorizedByName}</div></> : "—"}</td>
                            <td className="px-3 py-2">{day(r?.refresherDueOn)}</td>
                        </tr>
                    );
                })}
            </Table>
            {open && <TrainingRecordModal employee={e} competency={open} record={d.training.find((x) => x.competency === open)} onClose={() => setOpen(null)} onSaved={reload} />}
        </Card>
    );
};

const RATING_TONE: Record<CheckInRating, string> = { MEETS: "bg-emerald-500 text-white", DEVELOPING: "bg-amber-400 text-white", CONCERN: "bg-red-500 text-white" };

const ProbationSection = ({ d, reload }: P) => {
    const { isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const p = d.probation;
    const [checkKey, setCheckKey] = useState<string | null>(null);
    const [ratings, setRatings] = useState<Record<string, CheckInRating>>({});
    const [notes, setNotes] = useState("");
    const [decide, setDecide] = useState<ProbationDecision | null>(null);
    const [note, setNote] = useState("");
    const [ext, setExt] = useState("");
    if (!p) return <Empty>No probation for this person (interns, national service and temporary staff don't have one).</Empty>;
    const sched = probationSchedule(p, Date.now());
    const decisionIssues = decide ? probationDecisionProblems(p, decide, note) : [];
    const saveCheck = async () => {
        const ok = await run(() => peopleService.checkIn(d.employee.id, { key: checkKey!, at: Date.now(), ratings, notes }), showToast, "Check-in recorded");
        if (ok) { setCheckKey(null); setRatings({}); setNotes(""); reload(); }
    };
    const saveDecision = async () => {
        const ok = await run(() => peopleService.decideProbation(d.employee.id, { decision: decide!, note, extendedTo: decide === "EXTEND" ? fromDateInput(ext) : null }), showToast, "Decision recorded");
        if (ok) { setDecide(null); setNote(""); reload(); }
    };
    return (
        <div className="space-y-4">
            <ProbationTargets d={d} reload={reload} />
            <Card title={`Probation · ${day(p.startOn)} to ${day(p.extendedTo ?? p.endOn)}${p.extendedTo ? " (extended)" : ""}`}>
                <ul className="divide-y divide-[#f1f2f4]">
                    {sched.map((c) => (
                        <li key={c.key} className="px-4 py-3 text-sm">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">{c.label}</span>
                                <span className="text-xs text-[#6b7280]">{c.done ? `done ${day(c.done.at)}` : `due ${day(c.dueOn)}`}</span>
                                <Pill tone={c.state === "DONE" ? "green" : c.state === "OVERDUE" ? "red" : c.state === "DUE" ? "amber" : "gray"}>{c.state === "DONE" ? "Done" : c.state === "OVERDUE" ? "Overdue" : c.state === "DUE" ? "Due" : "Upcoming"}</Pill>
                                {!c.done && !p.decision && (probationTargetProblem(p, c.key) ? <span className="text-xs text-amber-700">{probationTargetProblem(p, c.key)}</span> : <Btn small kind="ghost" onClick={() => setCheckKey(c.key)}>Record check-in</Btn>)}
                            </div>
                            <div className="text-xs text-[#6b7280]">Focus: {c.focus}. Evidence: {c.evidence}.</div>
                            {c.done && (
                                <div className="mt-1.5">
                                    <div className="flex flex-wrap gap-1">{Object.entries(c.done.ratings).map(([k, v]) => <span key={k} className={`rounded px-1.5 py-0.5 text-[11px] ${RATING_TONE[v]}`}>{k}</span>)}</div>
                                    <div className="mt-1 text-xs">{c.done.notes} <span className="text-[#6b7280]">· {c.done.byName}</span></div>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </Card>
            <Card title="Decision">
                <div className="space-y-3 px-4 py-3 text-sm">
                    {p.decision ? (
                        <p><b>{PROBATION_DECISION_LABEL[p.decision]}</b> on {day(p.decidedAt)} by {p.decidedByName}: {p.decisionNote}</p>
                    ) : (
                        <>
                            <div className="flex flex-wrap gap-2">
                                {(["CONFIRM", "EXTEND", "REDEPLOY", "SEPARATE"] as ProbationDecision[]).map((x) => <Btn key={x} small kind={decide === x ? "primary" : "outline"} onClick={() => setDecide(x)}>{PROBATION_DECISION_LABEL[x]}</Btn>)}
                            </div>
                            {decide && (
                                <>
                                    {decide === "EXTEND" && <Field label="New end date" hint="Probation can be extended once."><Input type="date" value={ext} onChange={(x) => setExt(x.target.value)} /></Field>}
                                    <Field label="Reasons and evidence"><TextArea value={note} onChange={(x) => setNote(x.target.value)} /></Field>
                                    {decide === "SEPARATE" && !isAdmin && <p className="text-xs text-amber-700">Ending employment at probation needs HQ. Record your recommendation as a check-in note and HQ decides.</p>}
                                    {decisionIssues.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{decisionIssues.map((x) => <li key={x}>{x}</li>)}</ul>}
                                    <Btn onClick={saveDecision} disabled={busy || decisionIssues.length > 0 || (decide === "SEPARATE" && !isAdmin)}>Record decision</Btn>
                                </>
                            )}
                        </>
                    )}
                </div>
            </Card>
            {checkKey && (
                <Modal title={`Check-in: ${PROBATION_CHECKPOINTS.find((c) => c.key === checkKey)?.label}`} subtitle="Rate each area; anything marked a concern needs the coaching or action agreed." onClose={() => setCheckKey(null)}
                    footer={<><Btn kind="outline" onClick={() => setCheckKey(null)}>Cancel</Btn><Btn onClick={saveCheck} disabled={busy || PROBATION_RATINGS.some((r) => !ratings[r])}>Save</Btn></>}>
                    <div className="space-y-2">
                        {PROBATION_RATINGS.map((r) => (
                            <div key={r} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                <span>{r}</span>
                                <div className="flex gap-1">
                                    {(["MEETS", "DEVELOPING", "CONCERN"] as CheckInRating[]).map((v) => (
                                        <button key={v} type="button" onClick={() => setRatings({ ...ratings, [r]: v })}
                                            className={`rounded-md px-2 py-1 text-xs ${ratings[r] === v ? RATING_TONE[v] : "bg-gray-100 text-gray-700"}`}>{v === "MEETS" ? "Meets" : v === "DEVELOPING" ? "Developing" : "Concern"}</button>
                                    ))}
                                </div>
                            </div>
                        ))}
                        <Field label="What you observed and agreed" error={errors.notes}><TextArea value={notes} onChange={(x) => setNotes(x.target.value)} /></Field>
                    </div>
                </Modal>
            )}
        </div>
    );
};

/** HR-011 steps 1, 2 and 5: targets written down at the start, so check-ins and the decision measure against them. */
const ProbationTargets = ({ d, reload }: P) => {
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const p = d.probation!;
    const [edit, setEdit] = useState(!p.phase1Targets && !p.phase2Targets && !p.decision);
    const [t1, setT1] = useState(p.phase1Targets ?? "");
    const [t2, setT2] = useState(p.phase2Targets ?? "");
    const save = async () => {
        const ok = await run(() => peopleService.setProbationTargets(d.employee.id, { phase1Targets: t1, phase2Targets: t2 }), showToast, "Targets saved; the employee sees them in My HR");
        if (ok) { setEdit(false); reload(); }
    };
    const missing = !p.phase1Targets || !p.phase2Targets;
    return (
        <Card title="Probation targets" actions={!edit && !(p.decision && p.decision !== "EXTEND") && <Btn small kind="ghost" onClick={() => setEdit(true)}>{missing ? "Set targets" : "Change"}</Btn>}>
            {edit ? (
                <div className="space-y-3 px-4 py-3">
                    <p className="text-xs text-[#6b7280]">Agree these with the employee in week 1. They see them in My HR, and every check-in and the final decision are judged against them.</p>
                    <Field label="Phase 1: weeks 1–4 (learning, supervised work)" error={errors.phase1Targets}><TextArea value={t1} onChange={(x) => setT1(x.target.value)} placeholder="E.g. signed off for parcel custody and POD by week 4; on time every day; knows the station routes" /></Field>
                    <Field label="Phase 2: months 2–3 (independent work)" error={errors.phase2Targets}><TextArea value={t2} onChange={(x) => setT2(x.target.value)} placeholder="E.g. 20+ deliveries a day alone; 90% first-attempt success; no cash shortages" /></Field>
                    <div className="flex gap-2"><Btn onClick={save} disabled={busy}>Save targets</Btn>{!missing && <Btn kind="outline" onClick={() => setEdit(false)}>Cancel</Btn>}</div>
                </div>
            ) : missing ? (
                <p className="px-4 py-3 text-sm text-amber-800">No targets yet. Check-ins can't be recorded until they're set (HR-011: probation is an evidence period, not passive waiting).</p>
            ) : (
                <div className="grid gap-3 px-4 py-3 text-sm md:grid-cols-2">
                    <div><div className="text-xs font-semibold text-[#6b7280]">Phase 1 · weeks 1–4</div><p className="whitespace-pre-line">{p.phase1Targets}</p></div>
                    <div><div className="text-xs font-semibold text-[#6b7280]">Phase 2 · months 2–3</div><p className="whitespace-pre-line">{p.phase2Targets}</p></div>
                    {p.targetsUpdatedAt && <p className="text-xs text-[#6b7280] md:col-span-2">Set {day(p.targetsUpdatedAt)} by {p.targetsByName}</p>}
                </div>
            )}
        </Card>
    );
};

/** HR-023: objectives for temporary, intern and national service staff, and the end-of-assignment assessment. */
const AssignmentCard = ({ d, reload }: P) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const e = d.employee;
    const [open, setOpen] = useState(false);
    const [objectives, setObjectives] = useState(e.objectives ?? "");
    const [editObj, setEditObj] = useState(!e.objectives);
    const [a, setA] = useState<{ outcome?: EndAssessmentOutcome; objectivesMet?: EndAssessment["objectivesMet"]; note: string }>({ note: "" });
    const issues = endAssessmentProblems(a, e.objectives);
    const saveObj = async () => { const ok = await run(() => peopleService.updateEmployee(e.id, { objectives }), showToast, "Objectives saved"); if (ok) { setEditObj(false); reload(); } };
    const save = async () => { const ok = await run(() => peopleService.endAssessment(e.id, { outcome: a.outcome!, objectivesMet: a.objectivesMet!, note: a.note }), showToast, "Assessment recorded"); if (ok) { setOpen(false); reload(); } };
    const endingSoon = e.endDate && e.endDate < Date.now() + 30 * 864e5;
    return (
        <Card title="Assignment (HR-023)" actions={!e.endAssessment && <Btn small kind={endingSoon ? "primary" : "ghost"} onClick={() => setOpen(true)}>End-of-assignment assessment</Btn>}>
            <div className="space-y-2 px-4 py-3 text-sm">
                <div className="text-xs font-semibold text-[#6b7280]">Learning and performance objectives</div>
                {editObj ? (
                    <><TextArea value={objectives} onChange={(x) => setObjectives(x.target.value)} placeholder="What they'll learn and be able to do, and by when" /><Btn small onClick={saveObj} disabled={busy || !objectives.trim()}>Save</Btn></>
                ) : <p className="whitespace-pre-line">{e.objectives} <button className="text-xs text-[#ea690c] underline" onClick={() => setEditObj(true)}>Edit</button></p>}
                <p className="text-xs text-[#6b7280]">Same safety, confidentiality, parcel and cash rules as everyone; no unsupervised critical work before sign-off.</p>
                {e.endAssessment ? (
                    <div className="rounded-lg bg-gray-50 px-3 py-2"><b>{END_ASSESSMENT_LABEL[e.endAssessment.outcome]}</b> · objectives {e.endAssessment.objectivesMet === "MET" ? "met" : e.endAssessment.objectivesMet === "PARTLY" ? "partly met" : "not met"}<div className="text-xs">{e.endAssessment.note}</div><div className="text-xs text-[#6b7280]">{day(e.endAssessment.at)} · {e.endAssessment.byName}</div></div>
                ) : endingSoon && <p className="text-xs text-amber-800">The assignment ends {day(e.endDate)}. Record the assessment before the exit can close.</p>}
            </div>
            {open && (
                <Modal title="End-of-assignment assessment" subtitle={e.name} onClose={() => setOpen(false)} footer={<><Btn kind="outline" onClick={() => setOpen(false)}>Cancel</Btn><Btn onClick={save} disabled={busy || issues.length > 0}>Record</Btn></>}>
                    <div className="space-y-3">
                        <Field label="Objectives">
                            <Select value={a.objectivesMet ?? ""} onChange={(x) => setA({ ...a, objectivesMet: x.target.value as EndAssessment["objectivesMet"] })}><option value="">Choose…</option><option value="MET">Met</option><option value="PARTLY">Partly met</option><option value="NOT_MET">Not met</option></Select>
                        </Field>
                        <Field label="Recommendation">
                            <Select value={a.outcome ?? ""} onChange={(x) => setA({ ...a, outcome: x.target.value as EndAssessmentOutcome })}><option value="">Choose…</option>{(Object.keys(END_ASSESSMENT_LABEL) as EndAssessmentOutcome[]).map((k) => <option key={k} value={k}>{END_ASSESSMENT_LABEL[k]}</option>)}</Select>
                        </Field>
                        <Field label="Evidence and feedback"><TextArea rows={4} value={a.note} onChange={(x) => setA({ ...a, note: x.target.value })} placeholder="What they did well, where they fell short, attendance, conduct" /></Field>
                        {issues.length > 0 && a.note && <ul className="list-disc pl-5 text-xs text-amber-800">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                    </div>
                </Modal>
            )}
        </Card>
    );
};

const AttendanceLeave = ({ d, reload }: P) => {
    const [leave, setLeave] = useState(false);
    const s = attendanceSummary(d.attendance);
    const b = d.leaveBalance;
    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Card title="Last 30 days">
                <div className="grid grid-cols-3 gap-2 border-b px-4 py-3 text-center text-sm">
                    <div><div className="text-lg font-semibold">{pct(s.attendanceRate)}</div><div className="text-xs text-[#6b7280]">present</div></div>
                    <div><div className="text-lg font-semibold">{s.late}</div><div className="text-xs text-[#6b7280]">late</div></div>
                    <div><div className="text-lg font-semibold">{s.absent}</div><div className="text-xs text-[#6b7280]">absent</div></div>
                </div>
                <div className="max-h-72 overflow-y-auto">
                    <Table head={["Day", "In", "Out", "Status"]}>
                        {d.attendance.map((r) => (
                            <tr key={r.date}>
                                <td className="px-3 py-1.5">{fmtIso(r.date)}</td>
                                <td className="px-3 py-1.5">{time(r.clockInAt)}</td>
                                <td className="px-3 py-1.5">{time(r.clockOutAt)}</td>
                                <td className="px-3 py-1.5"><Pill tone={r.status === "PRESENT" ? "green" : r.status === "LATE" ? "amber" : r.status === "ABSENT" ? "red" : "gray"}>{ATTENDANCE_LABEL[r.status]}</Pill>{r.reason && <div className="text-[11px] text-[#6b7280]">{r.reason}</div>}{r.reported && <div className="text-[11px] text-sky-800">Told in advance: {r.reported.kind === "LATE" ? `late, in by ${r.reported.expectedAt}` : "absent"} ({r.reported.reason})</div>}</td>
                            </tr>
                        ))}
                    </Table>
                </div>
            </Card>
            <Card title="Leave" actions={<Btn small kind="outline" onClick={() => setLeave(true)}>Record leave</Btn>}>
                <div className="grid grid-cols-3 gap-2 border-b px-4 py-3 text-center text-sm">
                    <div><div className="text-lg font-semibold">{b.left}</div><div className="text-xs text-[#6b7280]">annual days left</div></div>
                    <div><div className="text-lg font-semibold">{b.used}</div><div className="text-xs text-[#6b7280]">taken / approved</div></div>
                    <div><div className="text-lg font-semibold">{b.entitlement + b.carriedOver}</div><div className="text-xs text-[#6b7280]">entitled{b.carriedOver ? ` (incl. ${b.carriedOver} carried)` : ""}</div></div>
                </div>
                {d.leave.length === 0 ? <Empty>No leave recorded.</Empty> : (
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {d.leave.slice().sort((a, b2) => (a.from < b2.from ? 1 : -1)).map((l) => (
                            <li key={l.id} className="px-4 py-2">
                                <div className="flex justify-between gap-2"><span className="font-medium">{LEAVE_TYPE_LABEL[l.type]} · {l.days} day{l.days === 1 ? "" : "s"}</span><Pill tone={l.status === "APPROVED" || l.status === "TAKEN" ? "green" : l.status === "PENDING" ? "amber" : "gray"}>{l.status.charAt(0) + l.status.slice(1).toLowerCase()}</Pill></div>
                                <div className="text-xs text-[#6b7280]">{fmtIso(l.from)} to {fmtIso(l.to)}{l.reason && ` · ${l.reason}`}{l.decisionNote && ` · ${l.decisionNote}`}</div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
            {leave && <LeaveForm employeeId={d.employee.id} onClose={() => setLeave(false)} onSaved={() => { setLeave(false); reload(); }} />}
        </div>
    );
};

const Reviews = ({ d, reload }: P) => {
    const { settings } = usePeople();
    const [open, setOpen] = useState<string | null>(null);
    const [start, setStart] = useState(false);
    const card = scorecardFor(d.employee.role, settings.scorecards);
    const [kpi, setKpi] = useState<string | null>(null);
    const finals = card ? d.reviews.filter((r) => r.status === "FINAL").sort((a, b) => (a.period < b.period ? -1 : 1)).map((r) => ({ period: r.period, total: reviewTotal(card, r.scores).total })) : [];
    return (
        <div className="space-y-4">
        {finals.length > 1 && (
            <Card title="Score over time">
                <div className="flex items-end gap-3 px-4 py-3" role="img" aria-label={finals.map((f) => `${f.period} ${f.total}`).join(", ")}>
                    {finals.map((f) => (
                        <div key={f.period} className="flex flex-1 flex-col items-center gap-1 text-xs">
                            <span className="font-semibold">{f.total}</span>
                            <span className={`w-full max-w-[48px] rounded-t ${f.total >= 85 ? "bg-emerald-500" : f.total >= 70 ? "bg-[#257de0]" : f.total >= 55 ? "bg-amber-400" : "bg-red-500"}`} style={{ height: `${Math.max(6, f.total)}px` }} />
                            <span className="text-[#6b7280]">{f.period}</span>
                        </div>
                    ))}
                </div>
                <p className="border-t px-4 py-2 text-xs text-[#6b7280]">Use the trend, not one review, for major decisions (HR-015).</p>
            </Card>
        )}
        <Card title="KPIs agreed" actions={card && <Btn small kind="outline" onClick={() => setKpi(currentQuarter())}>Agree KPIs</Btn>}>
            {!d.kpiPlans?.length ? <Empty>No KPIs agreed yet. Agree them at the start of each quarter so the review measures against them.</Empty> : (
                <ul className="divide-y divide-[#f1f2f4] text-sm">
                    {d.kpiPlans.map((k) => (
                        <li key={k.id} className="px-4 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2"><b>{k.period}</b><span className="text-xs text-[#6b7280]">agreed {day(k.agreedAt)} by {k.agreedByName} · {k.acknowledgedAt ? `acknowledged ${day(k.acknowledgedAt)}` : "not yet acknowledged"}</span></div>
                            <ul className="mt-1 grid gap-x-4 text-xs md:grid-cols-2">{k.targets.map((t) => <li key={t.key}><span className="text-[#6b7280]">{card?.dimensions.find((x) => x.key === t.key)?.label ?? t.key}:</span> {t.target}</li>)}</ul>
                            {k.employeeNote && <p className="mt-1 text-xs">Employee: {k.employeeNote}</p>}
                        </li>
                    ))}
                </ul>
            )}
            {kpi && <KpiPlanModal employeeId={d.employee.id} period={kpi} existing={d.kpiPlans?.find((k) => k.period === kpi)} onClose={() => setKpi(null)} onSaved={() => { setKpi(null); reload(); }} />}
        </Card>
        <Card title="Performance reviews" actions={<Btn small kind="outline" onClick={() => setStart(true)}>Start a review</Btn>}>
            {d.reviews.length === 0 ? <Empty>No reviews yet.</Empty> : (
                <Table head={["Period", "Score", "Status", "Reviewer"]}>
                    {d.reviews.map((r) => {
                        const t = card ? reviewTotal(card, r.scores) : null;
                        return (
                            <tr key={r.id} className="cursor-pointer hover:bg-gray-50" onClick={() => setOpen(r.id)}>
                                <td className="px-3 py-2">{r.period}</td>
                                <td className="px-3 py-2">{t ? <>{t.total}/100 <span className="text-xs text-[#6b7280]">{t.band}</span></> : "—"}</td>
                                <td className="px-3 py-2"><Pill tone={r.status === "FINAL" ? "green" : r.status === "DISCUSSED" ? "blue" : "gray"}>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</Pill></td>
                                <td className="px-3 py-2">{r.reviewerName}</td>
                            </tr>
                        );
                    })}
                </Table>
            )}
            {open && <ReviewModal review={d.reviews.find((r) => r.id === open)!} onClose={() => setOpen(null)} onSaved={reload} />}
            {start && <StartReview employeeId={d.employee.id} onClose={() => setStart(false)} onStarted={() => { setStart(false); reload(); }} />}
        </Card>
        </div>
    );
};

const Cases = ({ d, reload }: P) => {
    const [open, setOpen] = useState<string | null>(null);
    const [newCase, setNewCase] = useState(false);
    return (
        <Card title="Cases" actions={<Btn small kind="outline" onClick={() => setNewCase(true)}>Open a case</Btn>}>
            {d.cases.length === 0 ? <Empty>No performance plans, disciplinary cases or concerns.</Empty> : (
                <Table head={["Ref", "Kind", "Summary", "Opened", "Status"]}>
                    {d.cases.map((c) => (
                        <tr key={c.id} className="cursor-pointer hover:bg-gray-50" onClick={() => setOpen(c.id)}>
                            <td className="px-3 py-2">{c.ref}</td>
                            <td className="px-3 py-2">{CASE_KIND_LABEL[c.kind]}</td>
                            <td className="max-w-xs truncate px-3 py-2">{c.summary}</td>
                            <td className="px-3 py-2">{day(c.openedAt)}</td>
                            <td className="px-3 py-2"><Pill tone={c.status === "CLOSED" ? "gray" : c.status === "DECIDED" ? "green" : "amber"}>{CASE_STATUS_LABEL[c.status]}</Pill></td>
                        </tr>
                    ))}
                </Table>
            )}
            {open && <CaseModal initial={d.cases.find((c) => c.id === open)!} onClose={() => { setOpen(null); reload(); }} />}
            {newCase && <OpenCase employeeId={d.employee.id} onClose={() => setNewCase(false)} onSaved={() => { setNewCase(false); reload(); }} />}
        </Card>
    );
};

const Moves = ({ d, reload }: P) => {
    const { go, isAdmin, settings } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [move, setMove] = useState(false);
    const [exit, setExit] = useState(false);
    const [orient, setOrient] = useState<string | null>(null);
    const e = d.employee;
    const left = e.status === "SEPARATED" || e.status === "ARCHIVED";
    const keepUntil = d.exit ? addMonths(d.exit.finalDay, 12 * (settings.recordRetentionYears ?? 6)) : null;
    const archive = async () => {
        if (!window.confirm(`Archive ${e.name}'s file? It leaves the staff lists but is kept, read-only, until ${day(keepUntil)}.`)) return;
        if (await run(() => peopleService.archiveEmployee(e.id), showToast, "File archived")) reload();
    };
    return (
        <div className="space-y-4">
            <Card title="Transfers, promotions and acting" actions={!left && <Btn small kind="outline" onClick={() => setMove(true)}>Propose a move</Btn>}>
                {d.movements.length === 0 ? <Empty>No moves.</Empty> : (
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {d.movements.map((m) => (
                            <li key={m.id} className="px-4 py-2">
                                <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{MOVEMENT_LABEL[m.kind]}: {m.fromOfficeName} {ROLE_LABEL[m.fromRole].toLowerCase()} → {m.toOfficeName} {(m.newJobTitle ?? ROLE_LABEL[m.toRole]).toLowerCase()}</span><Pill tone={m.status === "COMPLETED" ? "green" : m.status === "CANCELLED" ? "gray" : "amber"}>{m.status.charAt(0) + m.status.slice(1).toLowerCase()}</Pill></div>
                                <div className="text-xs text-[#6b7280]">From {day(m.effectiveOn)}{m.endsOn && ` to ${day(m.endsOn)}`} · {m.reason}</div>
                                {m.status === "COMPLETED" && (m.orientation
                                    ? <div className="text-xs text-green-700">Orientation done {day(m.orientation.at)}{m.orientation.byName && ` by ${m.orientation.byName}`}: {m.orientation.note}</div>
                                    : <div className="text-xs text-amber-700">Orientation not recorded · <button className="text-[#ea690c] underline" onClick={() => setOrient(m.id)}>Record it</button></div>)}
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
            <Card title="Exit" actions={!d.exit && !left ? <Btn small kind="outline" onClick={() => setExit(true)}>Start exit</Btn> : isAdmin && e.status === "SEPARATED" && d.exit?.status === "CLOSED" ? <Btn small kind="outline" onClick={archive} disabled={busy}>Archive file</Btn> : undefined}>
                {d.exit ? (
                    <div className="px-4 py-3 text-sm">
                        <p><b>{SEPARATION_LABEL[d.exit.type]}</b>: notice {day(d.exit.noticeOn)}, final day {day(d.exit.finalDay)}. {d.exit.reason}</p>
                        <p className="mt-1 text-xs text-[#6b7280]">{d.exit.status === "CLOSED" ? `Closed ${day(d.exit.closedAt)} by ${d.exit.closedByName}` : "Clearance in progress."} <button className="text-[#ea690c] underline" onClick={() => go("moves")}>Open in Moves &amp; exits</button></p>
                        {d.exit.status === "CLOSED" && keepUntil && <p className="mt-1 text-xs text-[#6b7280]">{e.status === "ARCHIVED" ? "Archived. " : ""}Keep this file until {day(keepUntil)} ({settings.recordRetentionYears ?? 6} years after the final day), then dispose of it securely.</p>}
                    </div>
                ) : <Empty>No exit in progress.</Empty>}
            </Card>
            {orient && <Orientation movementId={orient} onClose={() => setOrient(null)} onSaved={() => { setOrient(null); reload(); }} />}
            {move && <MovementForm employeeId={e.id} onClose={() => setMove(false)} onSaved={() => { setMove(false); reload(); }} />}
            {exit && <StartExit employeeId={e.id} onClose={() => setExit(false)} onSaved={() => { setExit(false); reload(); }} />}
        </div>
    );
};
