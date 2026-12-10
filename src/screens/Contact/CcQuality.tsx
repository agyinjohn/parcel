/**
 * Call quality reviews on the call-centre scorecard. Supervisors review a fair sample of each agent's calls every
 * week; agents acknowledge or dispute, and a different supervisor decides a dispute.
 */
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService from "../../services/contactService";
import type { Interaction } from "../../utils/ccRules";
import { QA_FORM, QA_PASS, QA_STATUS_LABEL, dispositionDef, qaProblems, qaTotal, type QaReview, type QaStatus } from "../../utils/ccRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, dayTime, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";
import { KindPill, secs } from "./ccUi";

const STATUS_TONE: Record<QaStatus, "amber" | "green" | "red" | "blue" | "gray"> = { SUBMITTED: "amber", ACKNOWLEDGED: "green", DISPUTED: "red", UPHELD: "gray", REVISED: "blue" };
type Scores = { key: string; score: number; note?: string }[];

export const CcQuality = () => {
    const { isSupervisor, officeId, settings } = useCc();
    const [status, setStatus] = useState<QaStatus | "">("");
    const reviews = useLoad(() => contactService.qaReviews({ officeId, status: status || undefined }), [officeId, status]);
    const sample = useLoad(() => (isSupervisor ? contactService.qaSample({ officeId }) : Promise.resolve({ success: true as const, data: [] as Interaction[] })), [officeId, isSupervisor]);
    const [scoring, setScoring] = useState<Interaction | null>(null);
    const [open, setOpen] = useState<QaReview | null>(null);
    const reload = () => { reviews.reload(); sample.reload(); };
    const list = reviews.data ?? [];
    const avg = list.length ? Math.round(list.reduce((t, r) => t + r.total, 0) / list.length) : null;

    return (
        <div className="space-y-4">
            <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                Pass mark {QA_PASS}/100. A critical failure (e.g. discussing a parcel without checking who's on the line, or giving wrong charges) scores 0.
                Until calls are recorded, review by sitting with the agent or calling the customer back.
            </p>
            {isSupervisor && (
                <Card title={<>To review this week <span className="font-normal text-[#6b7280]">· target {settings.qaPerAgentWeekly} per agent</span></>}>
                    {sample.loading && !sample.data ? <Loading /> : sample.error ? <ErrorNote message={sample.error} onRetry={sample.reload} /> : !(sample.data ?? []).length ? <Empty>Everyone has had their reviews this week.</Empty> : (
                        <Table head={["Agent", "Call", "Outcome", "Length", ""]}>
                            {(sample.data ?? []).map((i) => (
                                <tr key={i.id}>
                                    <td className="px-3 py-2 font-medium">{i.agentName}</td>
                                    <td className="px-3 py-2"><div className="flex items-center gap-1.5">{i.taskKind && <KindPill kind={i.taskKind} />}<span>{i.customerName}</span></div><div className="text-xs text-[#6b7280]">{dayTime(i.startedAt)} · {i.phone}</div></td>
                                    <td className="px-3 py-2 text-xs">{i.disposition ? dispositionDef(i.disposition).label : "—"}</td>
                                    <td className="px-3 py-2 text-xs">{i.endedAt ? secs(Math.round((i.endedAt - i.startedAt) / 1000)) : "—"}</td>
                                    <td className="px-3 py-2 text-right"><Btn small onClick={() => setScoring(i)}>Review</Btn></td>
                                </tr>
                            ))}
                        </Table>
                    )}
                </Card>
            )}
            <Card title={<>{isSupervisor ? "Reviews" : "My reviews"}{avg != null && <span className="font-normal text-[#6b7280]"> · average {avg}</span>}</>}
                actions={<Select aria-label="Review status" value={status} onChange={(e) => setStatus(e.target.value as QaStatus | "")} className="!mt-0 w-auto"><option value="">All</option>{(Object.keys(QA_STATUS_LABEL) as QaStatus[]).map((s) => <option key={s} value={s}>{QA_STATUS_LABEL[s]}</option>)}</Select>}>
                {reviews.loading && !reviews.data ? <Loading /> : reviews.error ? <ErrorNote message={reviews.error} onRetry={reviews.reload} /> : !list.length ? <Empty>No reviews yet.</Empty> : (
                    <Table head={["Agent", "Reviewed", "Score", "Status", "By"]}>
                        {list.map((r) => (
                            <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-gray-50">
                                <td className="px-3 py-2 font-medium">{r.agentName}</td>
                                <td className="px-3 py-2 text-xs text-[#6b7280]">{dayTime(r.at)}</td>
                                <td className="px-3 py-2"><Pill tone={r.total >= QA_PASS ? "green" : "red"}>{r.total}{r.criticalFail && " · critical"}</Pill></td>
                                <td className="px-3 py-2"><Pill tone={STATUS_TONE[r.status]}>{QA_STATUS_LABEL[r.status]}</Pill></td>
                                <td className="px-3 py-2 text-xs">{r.reviewerName}</td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            {scoring && <ScoreModal call={scoring} onClose={() => setScoring(null)} onDone={() => { setScoring(null); reload(); }} />}
            {open && <ReviewModal r={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
        </div>
    );
};

const ScoreForm = ({ scores, setScores, critical, setCritical }: { scores: Scores; setScores: (s: Scores) => void; critical: boolean; setCritical: (v: boolean) => void }) => {
    const set = (key: string, p: Partial<Scores[number]>) => setScores(scores.map((s) => (s.key === key ? { ...s, ...p } : s)));
    return (
        <div className="space-y-3">
            {QA_FORM.map((i) => {
                const s = scores.find((x) => x.key === i.key)!;
                return (
                    <div key={i.key} className="rounded-lg border p-3">
                        <div className="flex items-start gap-3">
                            <div className="min-w-0 flex-1"><div className="text-sm font-medium">{i.label}{i.critical && <span className="ml-1 text-xs text-red-600">critical</span>}</div><div className="text-xs text-[#6b7280]">{i.guide}</div></div>
                            <div className="flex items-center gap-1"><Input type="number" min={0} max={i.weight} value={s.score} onChange={(e) => set(i.key, { score: Number(e.target.value) })} className="!mt-0 w-16" aria-label={`Score for ${i.label}`} /><span className="text-xs text-[#6b7280]">/ {i.weight}</span></div>
                        </div>
                        {s.score < i.weight && <Input placeholder="What should change?" value={s.note ?? ""} onChange={(e) => set(i.key, { note: e.target.value })} className="text-xs" aria-label={`Note for ${i.label}`} />}
                    </div>
                );
            })}
            <Check checked={critical} onChange={setCritical}>Critical failure (scores 0): e.g. no identity check before giving parcel details, wrong charges or a false promise</Check>
        </div>
    );
};

const full = (): Scores => QA_FORM.map((i) => ({ key: i.key, score: i.weight }));

const ScoreModal = ({ call, onClose, onDone }: { call: Interaction; onClose: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [scores, setScores] = useState<Scores>(full);
    const [critical, setCritical] = useState(false);
    const [comments, setComments] = useState("");
    const problems = qaProblems({ scores, criticalFail: critical, comments });
    const total = qaTotal(scores, critical);
    return (
        <Modal wide title={`Review ${call.agentName}'s call`} subtitle={`${call.customerName} · ${dayTime(call.startedAt)} · ${call.disposition ? dispositionDef(call.disposition).label : ""}${call.notes ? ` · “${call.notes}”` : ""}`} onClose={onClose}
            footer={<><span className={`mr-auto text-lg font-semibold ${total >= QA_PASS ? "text-emerald-700" : "text-red-600"}`}>{total}/100</span><Btn kind="outline" onClick={onClose}>Cancel</Btn>
                <Btn disabled={busy || problems.length > 0} onClick={async () => { if (await run(() => contactService.submitQa({ interactionId: call.id, scores, criticalFail: critical, comments: comments.trim() }), showToast, "Review sent to the agent")) onDone(); }}>Send review</Btn></>}>
            <div className="space-y-3">
                <ScoreForm scores={scores} setScores={setScores} critical={critical} setCritical={setCritical} />
                <Field label="Coaching comments" hint="What to keep doing and what to change."><TextArea value={comments} onChange={(e) => setComments(e.target.value)} /></Field>
                {problems.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{problems.slice(0, 4).map((p) => <li key={p}>{p}</li>)}</ul>}
            </div>
        </Modal>
    );
};

const ReviewModal = ({ r, onClose, onDone }: { r: QaReview; onClose: () => void; onDone: () => void }) => {
    const { isSupervisor, isAgent, myName } = useCc();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [text, setText] = useState("");
    const [revise, setRevise] = useState(false);
    const [scores, setScores] = useState<Scores>(r.scores);
    const [critical, setCritical] = useState(r.criticalFail);
    const mine = isAgent && r.agentName === myName;
    const canDecide = isSupervisor && r.status === "DISPUTED" && r.reviewerName !== myName;
    const done = (x: unknown) => { if (x) onDone(); };
    return (
        <Modal wide title={`${r.agentName}: ${r.total}/100`} subtitle={`Reviewed by ${r.reviewerName} · ${dayTime(r.at)} · ${QA_STATUS_LABEL[r.status]}`} onClose={onClose}
            footer={mine && r.status === "SUBMITTED" ? (
                <><Btn kind="outline" disabled={busy || !text.trim()} onClick={async () => done(await run(() => contactService.disputeQa(r.id, text.trim()), showToast, "Dispute sent"))}>Dispute</Btn>
                    <Btn disabled={busy} onClick={async () => done(await run(() => contactService.acknowledgeQa(r.id, text.trim() || undefined), showToast, "Acknowledged"))}>Acknowledge</Btn></>
            ) : canDecide ? (
                <><Btn kind="outline" disabled={busy || !text.trim() || revise} onClick={async () => done(await run(() => contactService.decideQa(r.id, { outcome: "UPHELD", note: text.trim() }), showToast, "Score upheld"))}>Uphold score</Btn>
                    <Btn disabled={busy || !text.trim() || !revise} onClick={async () => done(await run(() => contactService.decideQa(r.id, { outcome: "REVISED", note: text.trim(), scores, criticalFail: critical }), showToast, "Score revised"))}>Revise score</Btn></>
            ) : undefined}>
            <div className="space-y-4">
                {revise ? <ScoreForm scores={scores} setScores={setScores} critical={critical} setCritical={setCritical} /> : (
                    <table className="w-full text-sm"><tbody className="divide-y">
                        {QA_FORM.map((i) => { const s = r.scores.find((x) => x.key === i.key); return (
                            <tr key={i.key}><td className="py-1.5">{i.label}{s?.note && <div className="text-xs text-[#6b7280]">{s.note}</div>}</td><td className={`w-16 text-right font-medium ${(s?.score ?? 0) < i.weight * 0.6 ? "text-red-600" : ""}`}>{s?.score ?? 0}/{i.weight}</td></tr>
                        ); })}
                    </tbody></table>
                )}
                {r.criticalFail && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">Critical failure: total set to 0.</p>}
                <div><h4 className="text-xs font-semibold uppercase text-[#6b7280]">Coaching</h4><p className="text-sm">{r.comments}</p></div>
                {r.agentComment && <div><h4 className="text-xs font-semibold uppercase text-[#6b7280]">Agent's comment</h4><p className="text-sm">{r.agentComment}</p></div>}
                {r.disputeNote && <div><h4 className="text-xs font-semibold uppercase text-[#6b7280]">Dispute</h4><p className="text-sm">{r.disputeNote}</p></div>}
                {r.decisionNote && <div><h4 className="text-xs font-semibold uppercase text-[#6b7280]">Decision ({r.decidedByName})</h4><p className="text-sm">{r.decisionNote}</p></div>}
                {mine && r.status === "SUBMITTED" && <Field label="Your comment" hint="Required to dispute: say which part you disagree with and why." error={errors.note}><TextArea value={text} onChange={(e) => setText(e.target.value)} /></Field>}
                {isSupervisor && r.status === "DISPUTED" && (canDecide ? (
                    <div className="space-y-2">
                        <Check checked={revise} onChange={setRevise}>Change the scores</Check>
                        <Field label="Decision" error={errors.note}><TextArea value={text} onChange={(e) => setText(e.target.value)} placeholder="Explain the decision to the agent" /></Field>
                    </div>
                ) : <p className="text-sm text-[#6b7280]">You did this review, so another supervisor must decide the dispute.</p>)}
            </div>
        </Modal>
    );
};
