/**
 * HR-017 performance plans, HR-018 discipline ("an allegation is not proof"), HR-024 grievances.
 */
import { useState } from "react";
import { Lock } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import {
    ADMIN_ONLY_OUTCOMES, CASE_KIND_LABEL, CASE_STATUS_LABEL, GRIEVANCE_LABEL, HQ_GRIEVANCES, OUTCOME_LABEL, PIP_OUTCOME_LABEL, WATCHED_ACTION_LABEL, disciplinaryDecisionProblems, pipCloseProblems, pipProblems,
    type CaseKind, type DisciplinaryOutcome, type GrievanceCategory, type HrCase, type PipCheckpoint, type PipOutcome, type RetaliationWatch,
} from "../../utils/peopleRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, dayTime, fromDateInput, toDateInput, useLoad, useSubmit, type Tone } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";

const statusTone = (s: HrCase["status"]): Tone => (s === "CLOSED" ? "gray" : s === "DECIDED" ? "green" : s === "APPEAL" ? "red" : s === "AWAITING_RESPONSE" ? "amber" : "blue");

export const PeopleCases = () => {
    const { officeId, openFile, isAdmin } = usePeople();
    const [kind, setKind] = useState<CaseKind | "">("");
    const [showClosed, setShowClosed] = useState(false);
    const list = useLoad(() => peopleService.listCases({ officeId, kind: kind || undefined }), [officeId, kind]);
    const [open, setOpen] = useState<HrCase | null>(null);
    const [newCase, setNewCase] = useState(false);
    const rows = (list.data ?? []).filter((c) => showClosed || c.status !== "CLOSED");
    return (
        <div className="space-y-4">
            <Card title="Cases" actions={
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={kind} onChange={(e) => setKind(e.target.value as CaseKind | "")} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Kind"><option value="">All kinds</option>{(Object.keys(CASE_KIND_LABEL) as CaseKind[]).map((k) => <option key={k} value={k}>{CASE_KIND_LABEL[k]}</option>)}</Select>
                    <Check checked={showClosed} onChange={setShowClosed}>Show closed</Check>
                    <Btn small onClick={() => setNewCase(true)}>Open a case</Btn>
                </div>
            }>
                <p className="border-b px-4 py-2 text-xs text-[#6b7280]">
                    Coach first; use a performance plan when a gap persists; discipline is for misconduct and needs the employee's side before any decision. Suspension and dismissal are decided by HQ.
                    {!isAdmin && " Concerns about you, harassment and safety go straight to HQ and don't appear here."}
                </p>
                {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : rows.length === 0 ? <Empty>No open cases.</Empty> : (
                    <Table head={["Ref", "Employee", "Kind", "Summary", "Opened", "Status"]}>
                        {rows.map((c) => (
                            <tr key={c.id} className="cursor-pointer hover:bg-gray-50" onClick={() => setOpen(c)}>
                                <td className="px-3 py-2 font-medium">{c.ref}{c.confidential && <Lock className="ml-1 inline h-3 w-3" />}</td>
                                <td className="px-3 py-2"><button className="hover:underline" onClick={(e) => { e.stopPropagation(); openFile(c.employeeId, "cases"); }}>{c.employeeName}</button></td>
                                <td className="px-3 py-2">{CASE_KIND_LABEL[c.kind]}{c.category && <div className="text-xs text-[#6b7280]">{GRIEVANCE_LABEL[c.category]}{c.routedTo === "HQ" && " · HQ"}</div>}</td>
                                <td className="max-w-xs truncate px-3 py-2" title={c.summary}>{c.summary}</td>
                                <td className="px-3 py-2">{day(c.openedAt)}</td>
                                <td className="px-3 py-2"><Pill tone={statusTone(c.status)}>{CASE_STATUS_LABEL[c.status]}</Pill></td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            {isAdmin && <FairnessChecks />}
            {open && <CaseModal initial={open} onClose={() => { setOpen(null); list.reload(); }} />}
            {newCase && <OpenCase onClose={() => setNewCase(false)} onSaved={() => { setNewCase(false); list.reload(); }} />}
        </div>
    );
};

/** HR-024 step 7: actions taken against someone who raised a concern in the last 12 months, checked by HQ. */
const FairnessChecks = () => {
    const { officeId, openFile } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [all, setAll] = useState(false);
    const list = useLoad(() => peopleService.listWatch({ officeId, status: all ? undefined : "OPEN" }), [officeId, all]);
    const [review, setReview] = useState<{ w: RetaliationWatch; status: "CLEARED" | "CONCERN"; note: string } | null>(null);
    const rows = list.data ?? [];
    return (
        <Card title={`Fairness checks (${rows.filter((w) => w.status === "OPEN").length} to review)`} actions={<Check checked={all} onChange={setAll}>Show reviewed</Check>}>
            <p className="border-b px-4 py-2 text-xs text-[#6b7280]">When someone has raised a concern in the last 12 months, any discipline, performance plan, low review, transfer, probation extension or exit that follows comes here. Check it's based on evidence and not a response to the concern (HR-024: protect against retaliation).</p>
            {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : rows.length === 0 ? <Empty>Nothing to check.</Empty> : (
                <Table head={["Employee", "What happened", "After concern", "By", ""]}>
                    {rows.map((w) => (
                        <tr key={w.id}>
                            <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(w.employeeId, "cases")}>{w.employeeName}</button></td>
                            <td className="px-3 py-2"><b>{WATCHED_ACTION_LABEL[w.action]}</b> · {day(w.at)}<div className="max-w-sm text-xs text-[#6b7280]">{w.detail}</div></td>
                            <td className="whitespace-nowrap px-3 py-2">{w.grievanceRef}<div className="text-xs text-[#6b7280]">{Math.round((w.at - w.grievanceAt) / 864e5)} days before</div></td>
                            <td className="px-3 py-2">{w.byName}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right">{w.status === "OPEN" ? <><Btn small kind="outline" onClick={() => setReview({ w, status: "CLEARED", note: "" })}>Fair</Btn> <Btn small kind="danger" onClick={() => setReview({ w, status: "CONCERN", note: "" })}>Concern</Btn></> : <span className="text-xs"><Pill tone={w.status === "CLEARED" ? "green" : "red"}>{w.status === "CLEARED" ? "Fair" : "Concern"}</Pill><div className="text-[#6b7280]">{w.reviewNote}</div></span>}</td>
                        </tr>
                    ))}
                </Table>
            )}
            {review && (
                <Modal title={review.status === "CLEARED" ? "Fair: based on evidence" : "Concern: possible retaliation"} subtitle={`${review.w.employeeName} · ${WATCHED_ACTION_LABEL[review.w.action]}`} onClose={() => setReview(null)}
                    footer={<><Btn kind="outline" onClick={() => setReview(null)}>Cancel</Btn><Btn kind={review.status === "CONCERN" ? "danger" : "primary"} disabled={busy || !review.note.trim()} onClick={async () => { const r = await run(() => peopleService.reviewWatch(review.w.id, { status: review.status, note: review.note }), showToast, "Recorded"); if (r) { setReview(null); list.reload(); } }}>Record</Btn></>}>
                    <Field label="What you checked" hint={review.status === "CONCERN" ? "Say what you'll do: pause the action, speak to the manager, open a case." : "E.g. evidence predates the concern; employee asked for the transfer."}><TextArea value={review.note} onChange={(e) => setReview({ ...review, note: e.target.value })} /></Field>
                </Modal>
            )}
        </Card>
    );
};

export const OpenCase = ({ employeeId, onClose, onSaved }: { employeeId?: string; onClose: () => void; onSaved: () => void }) => {
    const { staff, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [who, setWho] = useState(employeeId ?? "");
    const [kind, setKind] = useState<CaseKind>("PIP");
    const [summary, setSummary] = useState("");
    const [standard, setStandard] = useState("");
    const [support, setSupport] = useState("");
    const [checkpoints, setCheckpoints] = useState<PipCheckpoint[]>([{ dueOn: Date.now() + 14 * 864e5, target: "" }, { dueOn: Date.now() + 30 * 864e5, target: "" }]);
    const [allegation, setAllegation] = useState("");
    const [interim, setInterim] = useState<NonNullable<HrCase["interimAction"]>>("NONE");
    const [category, setCategory] = useState<GrievanceCategory>("OPERATIONAL");
    const [confidential, setConfidential] = useState(false);
    const pipIssues = kind === "PIP" ? pipProblems({ summary, standard, support, checkpoints }) : [];
    const save = async () => {
        const ok = await run(() => peopleService.openCase({ kind, employeeId: who, summary, standard, support, checkpoints, allegation, interimAction: interim, category, confidential }), showToast, "Case opened");
        if (ok) onSaved();
    };
    return (
        <Modal wide title="Open a case" onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !who || pipIssues.length > 0 || !summary.trim()}>Open case</Btn></>}>
            <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                    {!employeeId && <Field label="Employee"><Select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>{staff.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle}</option>)}</Select></Field>}
                    <Field label="Kind"><Select value={kind} onChange={(e) => setKind(e.target.value as CaseKind)}>{(Object.keys(CASE_KIND_LABEL) as CaseKind[]).map((k) => <option key={k} value={k}>{CASE_KIND_LABEL[k]}</option>)}</Select></Field>
                </div>
                {kind === "PIP" && (
                    <>
                        <Field label="The specific gap, with examples"><TextArea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="e.g. Late 9 times in October; 3 cash-ups short" /></Field>
                        <Field label="Standard required"><TextArea value={standard} onChange={(e) => setStandard(e.target.value)} placeholder="e.g. At work by 07:40 every day; no shortages" /></Field>
                        <Field label="Support and training given"><TextArea value={support} onChange={(e) => setSupport(e.target.value)} /></Field>
                        <div>
                            <div className="mb-1 text-sm font-medium">Checkpoints</div>
                            <div className="space-y-2">
                                {checkpoints.map((k, i) => (
                                    <div key={i} className="flex gap-2">
                                        <Input type="date" value={toDateInput(k.dueOn)} onChange={(e) => setCheckpoints((c) => c.map((x, j) => (j === i ? { ...x, dueOn: fromDateInput(e.target.value) ?? x.dueOn } : x)))} className="!mt-0 w-40" aria-label="Checkpoint date" />
                                        <Input value={k.target} onChange={(e) => setCheckpoints((c) => c.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))} placeholder="Measurable target" className="!mt-0" aria-label="Target" />
                                        <Btn small kind="ghost" onClick={() => setCheckpoints((c) => c.filter((_, j) => j !== i))}>Remove</Btn>
                                    </div>
                                ))}
                                <Btn small kind="outline" onClick={() => setCheckpoints((c) => [...c, { dueOn: Date.now() + 45 * 864e5, target: "" }])}>Add checkpoint</Btn>
                            </div>
                        </div>
                        {pipIssues.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{pipIssues.map((p) => <li key={p}>{p}</li>)}</ul>}
                    </>
                )}
                {kind === "DISCIPLINARY" && (
                    <>
                        <Field label="What is alleged" hint="Stick to facts: what, when, where, who saw it. It isn't proven yet."><TextArea value={allegation} onChange={(e) => setAllegation(e.target.value)} /></Field>
                        <Field label="Facts known so far"><TextArea value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
                        <Field label="While it's investigated">
                            <Select value={interim} onChange={(e) => setInterim(e.target.value as typeof interim)}>
                                <option value="NONE">No interim action</option>
                                <option value="REMOVED_FROM_CASH">Removed from cash handling</option>
                                <option value="REMOVED_FROM_DISPATCH">No parcels assigned</option>
                                {isAdmin && <option value="SUSPENDED_WITH_PAY">Suspended with pay (HQ)</option>}
                            </Select>
                        </Field>
                        <p className="text-xs text-[#6b7280]">The case waits for the employee's written response. They can give it in My HR, or you record what they said.</p>
                    </>
                )}
                {kind === "GRIEVANCE" && (
                    <>
                        <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value as GrievanceCategory)}>{(Object.keys(GRIEVANCE_LABEL) as GrievanceCategory[]).map((g) => <option key={g} value={g}>{GRIEVANCE_LABEL[g]}</option>)}</Select></Field>
                        <Field label="The concern"><TextArea value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
                        <Check checked={confidential} onChange={setConfidential}>Confidential (handled by HQ)</Check>
                        {(HQ_GRIEVANCES.includes(category) || confidential) && <p className="text-xs text-amber-700">This goes to HQ, not the branch manager.</p>}
                    </>
                )}
            </div>
        </Modal>
    );
};

export const CaseModal = ({ initial, onClose }: { initial: HrCase; onClose: () => void }) => {
    const { isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [c, setC] = useState<HrCase>(initial);
    const [note, setNote] = useState("");
    const [noteKind, setNoteKind] = useState<"NOTE" | "EVIDENCE">("NOTE");
    const [response, setResponse] = useState("");
    const [decision, setDecision] = useState("");
    const [outcome, setOutcome] = useState<DisciplinaryOutcome>("COUNSELLING");
    const [waived, setWaived] = useState("");
    const [cp, setCp] = useState<{ i: number; result: PipCheckpoint["result"]; note: string } | null>(null);
    const [closeNote, setCloseNote] = useState("");
    const [pipOutcome, setPipOutcome] = useState<PipOutcome | "">("");
    const [newCp, setNewCp] = useState({ date: "", target: "" });
    const apply = (r: HrCase | null) => { if (r) setC(r); };
    const decIssues = c.kind === "DISCIPLINARY" ? disciplinaryDecisionProblems(c, outcome, decision, isAdmin, waived)
        : c.kind === "PIP" ? pipCloseProblems(c, pipOutcome || undefined, decision, { newCheckpoint: { dueOn: fromDateInput(newCp.date), target: newCp.target }, now: Date.now() }) : [];
    const open = c.status !== "CLOSED";
    const canDecide = open && c.status !== "DECIDED" && !(c.kind === "GRIEVANCE" && c.routedTo === "HQ" && !isAdmin);

    return (
        <Modal wide title={`${c.ref} · ${CASE_KIND_LABEL[c.kind]}`} subtitle={<>{c.employeeName} · opened {day(c.openedAt)} by {c.openedByName} · <Pill tone={statusTone(c.status)}>{CASE_STATUS_LABEL[c.status]}</Pill></>} onClose={onClose}
            footer={<Btn kind="outline" onClick={onClose}>Close</Btn>}>
            <div className="grid gap-4 md:grid-cols-5">
                <div className="space-y-3 text-sm md:col-span-3">
                    {c.allegation && <p><b>Allegation:</b> {c.allegation}</p>}
                    <p><b>{c.kind === "PIP" ? "Gap" : c.kind === "GRIEVANCE" ? "Concern" : "Facts"}:</b> {c.summary}</p>
                    {c.category && <p><b>Category:</b> {GRIEVANCE_LABEL[c.category]}{c.routedTo === "HQ" && " · handled by HQ"}{c.confidential && " · confidential"}</p>}
                    {c.standard && <p><b>Standard:</b> {c.standard}</p>}
                    {c.support && <p><b>Support:</b> {c.support}</p>}
                    {c.interimAction && c.interimAction !== "NONE" && <p><b>Interim:</b> {c.interimAction.toLowerCase().replace(/_/g, " ")}</p>}
                    {c.kind === "PIP" && !!c.checkpoints?.length && (
                        <div>
                            <div className="font-semibold">Checkpoints</div>
                            <ul className="mt-1 space-y-1">
                                {c.checkpoints.map((k, i) => (
                                    <li key={i} className="flex flex-wrap items-center gap-2">
                                        <span className="w-24 text-xs text-[#6b7280]">{day(k.dueOn)}</span>
                                        <span className="flex-1">{k.target}</span>
                                        {k.result ? <Pill tone={k.result === "MET" ? "green" : k.result === "PARTLY" ? "amber" : "red"}>{k.result === "MET" ? "Met" : k.result === "PARTLY" ? "Partly met" : "Not met"}</Pill> : open && <Btn small kind="ghost" onClick={() => setCp({ i, result: "MET", note: "" })}>Record</Btn>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {c.kind === "DISCIPLINARY" && (
                        <div className="rounded-lg border p-3">
                            <div className="font-semibold">Employee's response</div>
                            {c.employeeResponse ? <p className="mt-1">{c.employeeResponse} <span className="text-xs text-[#6b7280]">· {dayTime(c.respondedAt)}</span></p> : open && (
                                <>
                                    <p className="text-xs text-[#6b7280]">Waiting for their side. Record it here if they gave it verbally or on paper.</p>
                                    <TextArea value={response} onChange={(e) => setResponse(e.target.value)} />
                                    <Btn small className="mt-2" disabled={busy || !response.trim()} onClick={async () => apply(await run(() => peopleService.recordResponse(c.id, response), showToast, "Response recorded"))}>Record response</Btn>
                                </>
                            )}
                        </div>
                    )}
                    {c.decision && (
                        <div className="rounded-lg bg-gray-50 p-3">
                            <div className="font-semibold">Decision{c.outcome && `: ${OUTCOME_LABEL[c.outcome]}`}{c.pipOutcome && `: ${PIP_OUTCOME_LABEL[c.pipOutcome]}`}</div>
                            <p>{c.decision}</p>
                            <p className="text-xs text-[#6b7280]">{c.decidedByName} · {dayTime(c.decidedAt)}{c.appealBy && ` · appeal by ${day(c.appealBy)}`}</p>
                        </div>
                    )}
                    {canDecide && (
                        <div className="space-y-2 rounded-lg border p-3">
                            <div className="font-semibold">{c.kind === "PIP" ? "Close the plan" : "Decide"}</div>
                            {c.kind === "DISCIPLINARY" && (
                                <>
                                    <Select value={outcome} onChange={(e) => setOutcome(e.target.value as DisciplinaryOutcome)} aria-label="Outcome">
                                        {(Object.keys(OUTCOME_LABEL) as DisciplinaryOutcome[]).map((o) => <option key={o} value={o} disabled={ADMIN_ONLY_OUTCOMES.includes(o) && !isAdmin}>{OUTCOME_LABEL[o]}{ADMIN_ONLY_OUTCOMES.includes(o) && !isAdmin ? " (HQ)" : ""}</option>)}
                                    </Select>
                                    {!c.employeeResponse && <Input value={waived} onChange={(e) => setWaived(e.target.value)} placeholder="If they refused to respond, say so and when they were asked" />}
                                </>
                            )}
                            {c.kind === "PIP" && (
                                <>
                                    <div className="flex flex-wrap gap-2">{(Object.keys(PIP_OUTCOME_LABEL) as PipOutcome[]).map((o) => <Btn key={o} small kind={pipOutcome === o ? "primary" : "outline"} onClick={() => setPipOutcome(o)}>{PIP_OUTCOME_LABEL[o]}</Btn>)}</div>
                                    {pipOutcome === "EXTENDED" && (
                                        <div className="grid gap-2 sm:grid-cols-3">
                                            <Input type="date" value={newCp.date} onChange={(e) => setNewCp({ ...newCp, date: e.target.value })} aria-label="New checkpoint date" />
                                            <Input className="sm:col-span-2" value={newCp.target} onChange={(e) => setNewCp({ ...newCp, target: e.target.value })} placeholder="Measurable target for the new checkpoint" />
                                        </div>
                                    )}
                                    {pipOutcome === "ESCALATED" && <p className="text-xs text-[#6b7280]">A plan isn't a route to dismissal by itself: open a disciplinary case if there's misconduct, or record the next step (redeployment, HQ review).</p>}
                                </>
                            )}
                            <TextArea value={decision} onChange={(e) => setDecision(e.target.value)} placeholder={c.kind === "PIP" ? "The evidence for this outcome" : "Decision and the reasons, referring to the evidence"} />
                            {decIssues.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{decIssues.map((x) => <li key={x}>{x}</li>)}</ul>}
                            <Btn small disabled={busy || decIssues.length > 0 || !decision.trim()} onClick={async () => apply(await run(() => peopleService.decideCase(c.id, { decision, outcome: c.kind === "DISCIPLINARY" ? outcome : undefined, responseWaived: waived || undefined, pipOutcome: c.kind === "PIP" ? (pipOutcome || undefined) : undefined, newCheckpoint: pipOutcome === "EXTENDED" ? { dueOn: fromDateInput(newCp.date) ?? 0, target: newCp.target } : null }), showToast, "Decision recorded"))}>{c.kind === "PIP" ? (pipOutcome === "EXTENDED" ? "Extend the plan" : "Close the plan") : "Record decision"}</Btn>
                        </div>
                    )}
                    {open && (c.status === "DECIDED" || c.status === "APPEAL" || c.kind === "GRIEVANCE") && (
                        <div className="space-y-2 rounded-lg border p-3">
                            <div className="font-semibold">{c.status === "DECIDED" ? "Appeal or close" : "Close"}</div>
                            <Input value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder={c.status === "DECIDED" ? "E.g. “No appeal; employee confirmed”, or the grounds of appeal" : "How it was resolved"} />
                            <div className="flex gap-2">
                                {c.status === "DECIDED" && <Btn small kind="outline" disabled={busy || !closeNote.trim()} onClick={async () => apply(await run(() => peopleService.setCaseStatus(c.id, "APPEAL", closeNote), showToast, "Appeal recorded"))}>Record appeal</Btn>}
                                <Btn small disabled={busy || !closeNote.trim()} onClick={async () => apply(await run(() => peopleService.setCaseStatus(c.id, "CLOSED", closeNote), showToast, "Case closed"))}>Close case</Btn>
                            </div>
                        </div>
                    )}
                </div>
                <div className="space-y-2 md:col-span-2">
                    <div className="text-sm font-semibold">Record</div>
                    <ul className="max-h-80 space-y-2 overflow-y-auto text-sm">
                        {c.notes.length === 0 && <li className="text-xs text-[#6b7280]">Nothing yet.</li>}
                        {c.notes.slice().reverse().map((n, i) => (
                            <li key={i} className="rounded-lg bg-gray-50 px-3 py-2"><div className="text-[11px] uppercase tracking-wide text-[#6b7280]">{n.kind.toLowerCase()} · {dayTime(n.at)} · {n.byName}</div>{n.text}</li>
                        ))}
                    </ul>
                    {open && (
                        <div className="space-y-2">
                            <Select value={noteKind} onChange={(e) => setNoteKind(e.target.value as "NOTE" | "EVIDENCE")} aria-label="Note type"><option value="NOTE">Note / meeting</option><option value="EVIDENCE">Evidence</option></Select>
                            <TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder={noteKind === "EVIDENCE" ? "E.g. cash-up sheet 12 Nov shows GHS 120 short; CCTV reviewed" : "What was discussed"} />
                            <Btn small disabled={busy || !note.trim()} onClick={async () => { const r = await run(() => peopleService.addCaseNote(c.id, { kind: noteKind, text: note }), showToast, "Added"); if (r) { setC(r); setNote(""); } }}>Add</Btn>
                        </div>
                    )}
                </div>
            </div>
            {cp && (
                <Modal title="Checkpoint result" onClose={() => setCp(null)} footer={<><Btn kind="outline" onClick={() => setCp(null)}>Cancel</Btn><Btn disabled={busy || !cp.note.trim()} onClick={async () => { const r = await run(() => peopleService.updateCheckpoint(c.id, cp.i, { result: cp.result, note: cp.note }), showToast, "Recorded"); if (r) { setC(r); setCp(null); } }}>Save</Btn></>}>
                    <div className="space-y-3">
                        <Field label="Result"><Select value={cp.result ?? "MET"} onChange={(e) => setCp({ ...cp, result: e.target.value as PipCheckpoint["result"] })}><option value="MET">Met</option><option value="PARTLY">Partly met</option><option value="NOT_MET">Not met</option></Select></Field>
                        <Field label="What you saw"><TextArea value={cp.note} onChange={(e) => setCp({ ...cp, note: e.target.value })} /></Field>
                    </div>
                </Modal>
            )}
        </Modal>
    );
};

