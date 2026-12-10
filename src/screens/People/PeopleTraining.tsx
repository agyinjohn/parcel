/**
 * HR-010 / HR-020 Training first: explain → demonstrate → supervised practice → assess → sign off.
 * Controlled work (parcels, cash, riding, dispatch) stays blocked until the manager signs off.
 */
import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type Employee, type TrainingSession } from "../../services/peopleService";
import {
    COMPETENCIES, ROLE_LABEL, TRAINING_STEPS, competenciesFor, competency, needPriority, signOffProblems, trainingState, type NeedPriority, type StaffRole, type TrainingNeed, type TrainingRecord,
} from "../../utils/peopleRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, fromDateInput, toDateInput, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { TrainingPill, compLabel } from "./peopleUi";

export const PeopleTraining = () => {
    const { officeId, settings, openFile } = usePeople();
    const [role, setRole] = useState<StaffRole>("RIDER");
    const data = useLoad(() => peopleService.listTraining({ officeId }), [officeId]);
    const sessions = useLoad(() => peopleService.listSessions({ officeId }), [officeId]);
    const [open, setOpen] = useState<{ employee: Employee; competency: string } | null>(null);
    const [newSession, setNewSession] = useState<{ competency?: string; officeId?: string } | null>(null);
    const needs = useLoad(() => peopleService.trainingNeeds({ officeId }), [officeId]);
    const [showAll, setShowAll] = useState(false);
    const [recordSession, setRecordSession] = useState<TrainingSession | null>(null);
    const now = Date.now();
    const comps = competenciesFor(role);
    const people = (data.data?.employees ?? []).filter((e) => e.role === role && e.status !== "SEPARATED");
    const rec = (eid: string, c: string) => data.data?.records.find((r) => r.employeeId === eid && r.competency === c);

    return (
        <div className="space-y-4">
            <div className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
                <b>Training first.</b> Attendance at training isn't proof of competence. Each skill is explained, demonstrated, practised under supervision and assessed (pass mark {settings.trainingPassMark}%) before you sign it off.
                {" "}Skills marked <Lock className="inline h-3.5 w-3.5" /> are controlled: {settings.trainingPolicy === "BLOCK" ? "ParcelFlow won't let untrained staff take parcels, collect cash or ride until they're signed off." : "ParcelFlow warns and asks for a reason before untrained staff take parcels, cash or a vehicle."}
            </div>
            <Card title="Who can do what" actions={
                <Select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Role">
                    {(["RIDER", "FRONTDESK", "MANAGER", "CALLER"] as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}s</option>)}
                </Select>
            }>
                {data.loading && !data.data ? <Loading /> : data.error ? <ErrorNote message={data.error} onRetry={data.reload} /> : people.length === 0 ? <Empty>No {ROLE_LABEL[role].toLowerCase()}s here.</Empty> : (
                    <div className="overflow-x-auto">
                        <table className="min-w-full text-sm">
                            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-[#6b7280]">
                                <tr>
                                    <th className="sticky left-0 bg-gray-50 px-3 py-2">Name</th>
                                    {comps.map((c) => <th key={c.key} className="min-w-[130px] px-3 py-2 font-medium normal-case" title={`${c.label} (${c.sop})`}>{c.controlled && <Lock className="mr-1 inline h-3 w-3" />}{c.label}</th>)}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#eef0f2]">
                                {people.map((e) => (
                                    <tr key={e.id}>
                                        <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(e.id, "training")}>{e.name}</button></td>
                                        {comps.map((c) => (
                                            <td key={c.key} className="px-3 py-2">
                                                <button onClick={() => setOpen({ employee: e, competency: c.key })} className="rounded hover:opacity-80" aria-label={`${e.name}: ${c.label}`}>
                                                    <TrainingPill state={trainingState(rec(e.id, c.key), now)} />
                                                </button>
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            <TrainingNeeds needs={needs.data} loading={needs.loading} error={needs.error} reload={needs.reload} showAll={showAll} setShowAll={setShowAll} onPlan={(n) => setNewSession({ competency: n.competency, officeId: n.officeId })} />

            <Card title="Training calendar" actions={<Btn small onClick={() => setNewSession({})}>Plan a session</Btn>}>
                {sessions.loading && !sessions.data ? <Loading /> : sessions.error ? <ErrorNote message={sessions.error} onRetry={sessions.reload} /> : !sessions.data?.length ? <Empty>No sessions yet. Plan them from the needs above, starting with the high-priority skills.</Empty> : (
                    <div className="divide-y divide-[#eef0f2]">
                        {calendarMonths(sessions.data).map(({ month, items, past }) => (
                            <div key={month} className={past ? "opacity-80" : ""}>
                                <div className="bg-gray-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#6b7280]">{month}{past ? " · done" : ""}</div>
                                <ul className="divide-y divide-[#f1f2f4]">
                                    {items.map((s) => {
                                        const marked = s.attendees.some((a) => a.attended != null);
                                        return (
                                            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                                                <span className="w-24 text-xs text-[#6b7280]">{day(s.date)}</span>
                                                <span className="min-w-[180px] flex-1"><b>{s.title}</b><span className="block text-xs text-[#6b7280]">{compLabel(s.competency)} · {s.trainerName}{s.officeName ? ` · ${s.officeName}` : ""}</span></span>
                                                <span className="text-xs">{marked ? `${s.attendees.filter((a) => a.attended).length} of ${s.attendees.length} attended` : `${s.attendees.length} invited`}</span>
                                                {!marked && s.date <= Date.now() + 864e5 && <Btn small kind="ghost" onClick={() => setRecordSession(s)}>Mark attendance</Btn>}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                    </div>
                )}
            </Card>

            {open && <TrainingRecordModal employee={open.employee} competency={open.competency} record={rec(open.employee.id, open.competency)} onClose={() => setOpen(null)} onSaved={data.reload} />}
            {newSession && <NewSession employees={data.data?.employees ?? []} initial={newSession} onClose={() => setNewSession(null)} onSaved={() => { setNewSession(null); sessions.reload(); needs.reload(); }} />}
            {recordSession && <RecordSession session={recordSession} onClose={() => setRecordSession(null)} onSaved={() => { setRecordSession(null); sessions.reload(); data.reload(); }} />}
        </div>
    );
};

const STEP_API: Record<string, "explained" | "demonstrated" | "supervised" | "assessed"> = { explainedAt: "explained", demonstratedAt: "demonstrated", supervisedPracticeAt: "supervised", assessedAt: "assessed" };

/** One person's record for one skill (Appendix G). Shared with the personnel file. */
export const TrainingRecordModal = ({ employee, competency: key, record, onClose, onSaved }: { employee: Pick<Employee, "id" | "name">; competency: string; record?: TrainingRecord; onClose: () => void; onSaved: () => void }) => {
    const { settings, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [r, setR] = useState<TrainingRecord | undefined>(record);
    const [stepDate, setStepDate] = useState(toDateInput(Date.now()));
    const [score, setScore] = useState("");
    const [gaps, setGaps] = useState("");
    const [trainer, setTrainer] = useState(record?.trainerName ?? "");
    const [revoke, setRevoke] = useState("");
    const comp = COMPETENCIES.find((c) => c.key === key);
    const state = trainingState(r, Date.now());
    const nextStep = TRAINING_STEPS.find((s) => s.key !== "authorizedAt" && (!r?.[s.key] || (s.key === "assessedAt" && r?.assessmentPassed === false)));
    const problems = r ? signOffProblems(r, settings.trainingPassMark) : ["Start the training first"];

    const record1 = async () => {
        if (!nextStep) return;
        const step = STEP_API[nextStep.key as string];
        const out = await run(() => peopleService.trainingStep(employee.id, key, { step, at: fromDateInput(stepDate) ?? Date.now(), score: step === "assessed" ? Number(score) : undefined, gaps: gaps || undefined, trainerName: trainer || undefined }), showToast, `${nextStep.label} recorded`);
        if (out) { setR(out); setScore(""); setGaps(""); onSaved(); }
    };
    const signOff = async () => {
        const out = await run(() => peopleService.signOff(employee.id, key), showToast, "Signed off: they can now do this on their own");
        if (out) { setR(out); onSaved(); }
    };
    const doRevoke = async () => {
        const out = await run(() => peopleService.revokeTraining(employee.id, key, revoke), showToast, "Sign-off withdrawn");
        if (out) { setR(out); setRevoke(""); onSaved(); }
    };

    return (
        <Modal title={`${employee.name}: ${comp?.label ?? key}`} subtitle={<>{comp?.controlled ? "Controlled skill: no independent work until signed off" : "Skill"} · SOP {comp?.sop} · <TrainingPill state={state} /></>} onClose={onClose}
            footer={<Btn kind="outline" onClick={onClose}>Close</Btn>}>
            <div className="space-y-4">
                <ol className="space-y-2">
                    {TRAINING_STEPS.map((s, i) => {
                        const at = r?.[s.key] as number | null | undefined;
                        return (
                            <li key={s.key as string} className="flex items-start gap-3 text-sm">
                                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${at ? "bg-emerald-500 text-white" : "bg-gray-200 text-gray-600"}`}>{i + 1}</span>
                                <div className="min-w-0 flex-1">
                                    <div className="font-medium">{s.label}</div>
                                    <div className="text-xs text-[#6b7280]">
                                        {at ? day(at) : "Not yet"}
                                        {s.key === "assessedAt" && r?.assessmentScore != null && <> · scored {r.assessmentScore}% {r.assessmentPassed ? <Pill tone="green">Pass</Pill> : <Pill tone="red">Below {settings.trainingPassMark}%: retrain</Pill>}</>}
                                        {s.key === "assessedAt" && r?.gaps && <div>Gaps: {r.gaps}</div>}
                                        {s.key === "authorizedAt" && r?.authorizedByName && <> · by {r.authorizedByName}{r.refresherDueOn && <> · refresher due {day(r.refresherDueOn)}</>}</>}
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ol>

                {!r?.authorizedAt && nextStep && (
                    <div className="space-y-3 rounded-lg border border-[#e5e7eb] p-3">
                        <div className="text-sm font-semibold">Record: {nextStep.label.toLowerCase()}</div>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Date"><Input type="date" value={stepDate} max={toDateInput(Date.now())} onChange={(e) => setStepDate(e.target.value)} /></Field>
                            <Field label="Trainer"><Input value={trainer} onChange={(e) => setTrainer(e.target.value)} placeholder="Who trained them" /></Field>
                        </div>
                        {nextStep.key === "assessedAt" && (
                            <>
                                <Field label="Practical assessment score (%)" hint={`Pass mark ${settings.trainingPassMark}%. Use the checklist for this skill; a below-pass score sends them back to training.`}>
                                    <Input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} />
                                </Field>
                                <Field label="Gaps seen (optional)"><TextArea value={gaps} onChange={(e) => setGaps(e.target.value)} /></Field>
                            </>
                        )}
                        <Btn onClick={record1} disabled={busy || (nextStep.key === "assessedAt" && score === "")}>Record {nextStep.label.toLowerCase()}</Btn>
                    </div>
                )}

                {!r?.authorizedAt && (
                    <div className="rounded-lg border border-[#e5e7eb] p-3">
                        <div className="mb-2 text-sm font-semibold">Sign off for independent work</div>
                        {problems.length > 0 ? (
                            <ul className="mb-2 list-disc space-y-0.5 pl-5 text-xs text-[#6b7280]">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                        ) : <p className="mb-2 text-xs text-[#6b7280]">All steps done and the assessment passed. Signing off records your name; the refresher is set for {settings.refresherMonths} months from today.</p>}
                        <Btn onClick={signOff} disabled={busy || problems.length > 0}>Sign off</Btn>
                    </div>
                )}

                {r?.authorizedAt && (
                    <div className="rounded-lg border border-[#e5e7eb] p-3">
                        <div className="mb-1 text-sm font-semibold">Withdraw the sign-off</div>
                        <p className="mb-2 text-xs text-[#6b7280]">If they're no longer safe or accurate doing this (e.g. after a cash shortage or an accident), withdraw it; they go back to training and controlled work is {isAdmin || settings.trainingPolicy === "BLOCK" ? "blocked" : "flagged"} again.</p>
                        <Field label="Reason"><Input value={revoke} onChange={(e) => setRevoke(e.target.value)} /></Field>
                        <Btn kind="danger" small className="mt-2" onClick={doRevoke} disabled={busy || !revoke.trim()}>Withdraw sign-off</Btn>
                    </div>
                )}
            </div>
        </Modal>
    );
};

const NewSession = ({ employees, initial, onClose, onSaved }: { employees: Employee[]; initial?: { competency?: string; officeId?: string }; onClose: () => void; onSaved: () => void }) => {
    const { officeId, isAdmin, stations } = usePeople();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [title, setTitle] = useState("");
    const [comp, setComp] = useState(initial?.competency ?? COMPETENCIES[0].key);
    const [date, setDate] = useState(toDateInput(Date.now() + 2 * 864e5));
    const [trainer, setTrainer] = useState("");
    const [office, setOffice] = useState(initial?.officeId ?? officeId ?? "");
    const [picked, setPicked] = useState<string[]>([]);
    const c = COMPETENCIES.find((x) => x.key === comp)!;
    const eligible = useMemo(() => employees.filter((e) => c.roles.includes(e.role) && e.status !== "SEPARATED" && (!office || e.officeId === office)), [employees, c, office]);
    const save = async () => {
        const ok = await run(() => peopleService.createSession({ title: title || c.label, competency: comp, date: fromDateInput(date) ?? Date.now(), trainerName: trainer, officeId: office || undefined, notes: null, employeeIds: picked }), showToast, "Session planned");
        if (ok) onSaved();
    };
    return (
        <Modal title="Plan a training session" onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !picked.length || !trainer.trim()}>Plan session</Btn></>}>
            <div className="space-y-3">
                <Field label="Skill"><Select value={comp} onChange={(e) => { setComp(e.target.value); setPicked([]); }}>{COMPETENCIES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select></Field>
                <Field label="Title (optional)" error={errors.title}><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={c.label} /></Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
                    <Field label="Trainer" error={errors.trainerName}><Input value={trainer} onChange={(e) => setTrainer(e.target.value)} /></Field>
                </div>
                {isAdmin && !officeId && (
                    <Field label="Station"><Select value={office} onChange={(e) => { setOffice(e.target.value); setPicked([]); }}><option value="">All stations</option>{stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                )}
                <div>
                    <div className="mb-1 text-sm font-medium">Who attends</div>
                    {eligible.length === 0 ? <p className="text-xs text-[#6b7280]">Nobody in a role that needs this skill.</p> : (
                        <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border p-2">
                            {eligible.map((e) => <Check key={e.id} checked={picked.includes(e.id)} onChange={(v) => setPicked((p) => (v ? [...p, e.id] : p.filter((x) => x !== e.id)))}>{e.name} <span className="text-xs text-[#6b7280]">· {ROLE_LABEL[e.role]} · {e.officeName}</span></Check>)}
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    );
};

const RecordSession = ({ session, onClose, onSaved }: { session: TrainingSession; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [attended, setAttended] = useState<string[]>(session.attendees.map((a) => a.employeeId));
    const [demonstrated, setDemonstrated] = useState(true);
    const save = async () => {
        const ok = await run(() => peopleService.recordSession(session.id, { attended, demonstrated }), showToast, "Attendance recorded");
        if (ok) onSaved();
    };
    return (
        <Modal title={`${session.title} · ${day(session.date)}`} subtitle="Tick who came" onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy}>Save</Btn></>}>
            <div className="space-y-3">
                <div className="space-y-1">
                    {session.attendees.map((a) => <Check key={a.employeeId} checked={attended.includes(a.employeeId)} onChange={(v) => setAttended((p) => (v ? [...p, a.employeeId] : p.filter((x) => x !== a.employeeId)))}>{a.name}</Check>)}
                </div>
                <Check checked={demonstrated} onChange={setDemonstrated}>The trainer also demonstrated the task</Check>
                <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-[#6b7280]">This records “explained”{demonstrated ? " and “demonstrated”" : ""} on each attendee's record. It isn't a sign-off: they still need supervised practice and an assessment.</p>
            </div>
        </Modal>
    );
};

/** Sessions grouped by month: coming months first (the plan), then what's been done. */
const calendarMonths = (list: TrainingSession[]) => {
    const now = Date.now();
    const label = (t: number) => new Date(t).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const up = list.filter((s) => s.date >= now - 864e5).sort((a, b) => a.date - b.date);
    const done = list.filter((s) => s.date < now - 864e5).sort((a, b) => b.date - a.date);
    const group = (xs: TrainingSession[], past: boolean) => {
        const m = new Map<string, TrainingSession[]>();
        xs.forEach((s) => m.set(label(s.date), [...(m.get(label(s.date)) ?? []), s]));
        return [...m.entries()].map(([month, items]) => ({ month, items, past }));
    };
    return [...group(up, false), ...group(done, true)];
};

const PRIORITY_TONE: Record<NeedPriority, "red" | "amber" | "gray"> = { HIGH: "red", MEDIUM: "amber", LOW: "gray" };

/** HR-020: where training is needed, why (gaps and field problems), and whether past training worked. */
const TrainingNeeds = ({ needs, loading, error, reload, showAll, setShowAll, onPlan }: { needs: TrainingNeed[] | null | undefined; loading: boolean; error: string | null; reload: () => void; showAll: boolean; setShowAll: (v: boolean) => void; onPlan: (n: TrainingNeed) => void }) => {
    const { isAdmin, officeId } = usePeople();
    const order: NeedPriority[] = ["HIGH", "MEDIUM", "LOW"];
    const rows = (needs ?? []).map((n) => ({ n, p: needPriority(n) })).filter((x) => showAll || x.p !== "LOW").sort((a, b) => order.indexOf(a.p) - order.indexOf(b.p) || b.n.notSignedOff - a.n.notSignedOff);
    return (
        <Card title="Training needs" actions={<Check checked={showAll} onChange={setShowAll}>Show all skills</Check>}>
            <p className="border-b px-4 py-2 text-xs text-[#6b7280]">HR-020: built from who still needs sign-off, refreshers due, failed assessments and problems seen in the work (incidents, low review scores, cash shortages). Controlled skills come first. Plan sessions from here; first-time pass rate and problems after sign-off show whether the training is working.</p>
            {loading && !needs ? <Loading /> : error ? <ErrorNote message={error} onRetry={reload} /> : rows.length === 0 ? <Empty>No training gaps or problems right now.</Empty> : (
                <Table head={["Skill", ...(isAdmin && !officeId ? ["Station"] : []), "Gaps", "Seen in the work", "Training working?", "Priority", ""]}>
                    {rows.map(({ n, p }) => (
                        <tr key={`${n.officeId}-${n.competency}`}>
                            <td className="px-3 py-2">{competency(n.competency)?.controlled && <Lock className="mr-1 inline h-3 w-3" />}<span className="font-medium">{compLabel(n.competency)}</span><div className="text-xs text-[#6b7280]">{n.needed} need it</div></td>
                            {isAdmin && !officeId && <td className="px-3 py-2">{n.officeName}</td>}
                            <td className="px-3 py-2 text-xs">{[n.notSignedOff ? `${n.notSignedOff} not signed off` : "", n.refresherDue ? `${n.refresherDue} refresher${n.refresherDue === 1 ? "" : "s"} due` : "", n.failedAssessments ? `${n.failedAssessments} failed assessment${n.failedAssessments === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || "—"}</td>
                            <td className="px-3 py-2 text-xs">{n.signals.length ? n.signals.map((x) => <div key={x.text}>{x.text}</div>) : "—"}</td>
                            <td className="px-3 py-2 text-xs">{n.firstTimePassRate == null ? "—" : `${Math.round(n.firstTimePassRate * 100)}% pass first time`}{n.issuesAfterSignOff > 0 && <div className="text-red-700">{n.issuesAfterSignOff} problem{n.issuesAfterSignOff === 1 ? "" : "s"} after sign-off: review the course</div>}</td>
                            <td className="px-3 py-2"><Pill tone={PRIORITY_TONE[p]}>{p === "HIGH" ? "High" : p === "MEDIUM" ? "Medium" : "Low"}</Pill></td>
                            <td className="whitespace-nowrap px-3 py-2 text-right">{n.plannedSessions ? <span className="text-xs text-emerald-700">{n.plannedSessions} planned</span> : p !== "LOW" && <Btn small kind="outline" onClick={() => onPlan(n)}>Plan session</Btn>}</td>
                        </tr>
                    ))}
                </Table>
            )}
        </Card>
    );
};
