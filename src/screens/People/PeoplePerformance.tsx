/**
 * HR-015/016 reviews on the role scorecard (suggested from ParcelFlow data where reliable), HR-019 recognition.
 */
import { useMemo, useState } from "react";
import { Award } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import { ROLE_LABEL, recognitionProblems, reviewProblems, reviewTotal, scorecardFor, type Review, type ReviewScore, type StaffRole } from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, money, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { currentQuarter, quarters } from "./peopleUi";

export const PeoplePerformance = () => {
    const { officeId, staff, settings, openFile } = usePeople();
    const [period, setPeriod] = useState(quarters(2)[1]);
    const [role, setRole] = useState<StaffRole | "">("");
    const reviews = useLoad(() => peopleService.listReviews({ officeId, period }), [officeId, period]);
    const recs = useLoad(() => peopleService.listRecognitions({ officeId }), [officeId]);
    const [open, setOpen] = useState<Review | null>(null);
    const [start, setStart] = useState<string | null>(null);
    const [recognise, setRecognise] = useState<Review | null>(null);
    const people = staff.filter((e) => e.role !== "ADMIN" && (!role || e.role === role) && !["PRE_START", "SEPARATED"].includes(e.status));
    const byEmp = useMemo(() => new Map((reviews.data ?? []).map((r) => [r.employeeId, r])), [reviews.data]);
    const done = people.filter((e) => byEmp.get(e.id)?.status === "FINAL").length;

    return (
        <div className="space-y-4">
            <Card title={`Reviews · ${period} · ${done} of ${people.length} final`} actions={
                <div className="flex gap-2">
                    <Select value={role} onChange={(e) => setRole(e.target.value as StaffRole | "")} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Role"><option value="">All roles</option>{(["RIDER", "FRONTDESK", "MANAGER", "CALLER"] as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>
                    <Select value={period} onChange={(e) => setPeriod(e.target.value)} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Period">{quarters(6).map((q) => <option key={q} value={q}>{q}{q === currentQuarter() ? " (this quarter)" : ""}</option>)}</Select>
                </div>
            }>
                <p className="border-b px-4 py-2 text-xs text-[#6b7280]">Scores start from ParcelFlow's figures where they're reliable (deliveries, attendance, cash, safety); the reviewer confirms or changes each one and gives evidence for any low score. Discuss it with the employee before making it final.</p>
                {reviews.loading && !reviews.data ? <Loading /> : reviews.error ? <ErrorNote message={reviews.error} onRetry={reviews.reload} /> : people.length === 0 ? <Empty>No staff.</Empty> : (
                    <Table head={["Name", "Role", "Score", "Status", ""]}>
                        {people.map((e) => {
                            const r = byEmp.get(e.id);
                            const card = scorecardFor(e.role, settings.scorecards);
                            const t = r && card ? reviewTotal(card, r.scores) : null;
                            return (
                                <tr key={e.id}>
                                    <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(e.id, "reviews")}>{e.name}</button></td>
                                    <td className="px-3 py-2">{ROLE_LABEL[e.role]}{card?.proposed && <span className="ml-1 text-xs text-amber-700">(proposed scorecard)</span>}</td>
                                    <td className="px-3 py-2">{t ? <><b>{t.total}</b>/100 <span className="text-xs text-[#6b7280]">{t.band}{t.missing ? ` · ${t.missing} unscored` : ""}</span></> : "—"}{r?.integrityFlag && <div className="text-xs text-red-700">{r.integrityFlag}</div>}</td>
                                    <td className="px-3 py-2">{r ? <Pill tone={r.status === "FINAL" ? "green" : r.status === "DISCUSSED" ? "blue" : "gray"}>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</Pill> : <Pill tone="amber">Not started</Pill>}</td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right">
                                        {r ? <Btn small kind="ghost" onClick={() => setOpen(r)}>{r.status === "FINAL" ? "View" : "Continue"}</Btn> : card ? <Btn small kind="outline" onClick={() => setStart(e.id)}>Start review</Btn> : <span className="text-xs text-[#6b7280]">No scorecard</span>}
                                        {r?.status === "FINAL" && t && t.total >= settings.recognitionMinScore && <Btn small kind="ghost" onClick={() => setRecognise(r)}><Award className="mr-1 inline h-4 w-4" />Recognise</Btn>}
                                    </td>
                                </tr>
                            );
                        })}
                    </Table>
                )}
            </Card>
            <Card title="Recognition">
                {recs.loading && !recs.data ? <Loading /> : !recs.data?.length ? <Empty>No recognition yet. Final reviews scoring {settings.recognitionMinScore}+ with no integrity or safety issues qualify.</Empty> : (
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {recs.data.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-2 px-4 py-2"><span><Award className="mr-1 inline h-4 w-4 text-[#ea690c]" /><b>{x.employeeName}</b> · {x.title}: {x.reason}</span><span className="text-xs text-[#6b7280]">{x.amount ? `${money(x.amount)} · ` : ""}{day(x.at)} · {x.byName}</span></li>)}
                    </ul>
                )}
            </Card>
            {open && <ReviewModal review={open} onClose={() => setOpen(null)} onSaved={reviews.reload} />}
            {start && <StartReview employeeId={start} defaultPeriod={period} onClose={() => setStart(null)} onStarted={(r) => { setStart(null); reviews.reload(); setOpen(r); }} />}
            {recognise && <Recognise review={recognise} onClose={() => setRecognise(null)} onSaved={() => { setRecognise(null); recs.reload(); }} />}
        </div>
    );
};

export const StartReview = ({ employeeId, defaultPeriod, onClose, onStarted }: { employeeId: string; defaultPeriod?: string; onClose: () => void; onStarted: (r: Review) => void }) => {
    const { staff } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [period, setPeriod] = useState(defaultPeriod ?? quarters(2)[1]);
    const e = staff.find((x) => x.id === employeeId);
    const save = async () => {
        const r = await run(() => peopleService.startReview({ employeeId, period }), showToast, "Review started with suggested scores");
        if (r) onStarted(r);
    };
    return (
        <Modal title={`Start a review${e ? ` for ${e.name}` : ""}`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy}>Start</Btn></>}>
            <Field label="Period" hint="Quarterly for most staff. ParcelFlow fills in what it can measure for this period."><Select value={period} onChange={(x) => setPeriod(x.target.value)}>{quarters(6).map((q) => <option key={q} value={q}>{q}</option>)}</Select></Field>
        </Modal>
    );
};

export const ReviewModal = ({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => void }) => {
    const { settings } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const card = scorecardFor(review.role, settings.scorecards);
    const [scores, setScores] = useState<ReviewScore[]>(review.scores);
    const [strengths, setStrengths] = useState(review.strengths ?? "");
    const [gaps, setGaps] = useState(review.gaps ?? "");
    const [actions, setActions] = useState(review.actions ?? "");
    const [status, setStatus] = useState(review.status);
    const locked = status === "FINAL";
    if (!card) return <Modal title="Review" onClose={onClose}><Empty>No scorecard for this role.</Empty></Modal>;
    const total = reviewTotal(card, scores);
    const issues = reviewProblems(card, { scores });
    const setScore = (key: string, p: Partial<ReviewScore>) => setScores((s) => s.some((x) => x.key === key) ? s.map((x) => (x.key === key ? { ...x, ...p } : x)) : [...s, { key, score: null, evidence: "", ...p }]);
    const save = async (next: Review["status"]) => {
        const r = await run(() => peopleService.saveReview(review.id, { scores, strengths, gaps, actions, status: next }), showToast, next === "FINAL" ? "Review is final" : next === "DISCUSSED" ? "Marked as discussed" : "Saved");
        if (r) { setStatus(r.status); onSaved(); if (next === "FINAL") onClose(); }
    };
    return (
        <Modal wide title={`${review.employeeName} · ${review.period}`} subtitle={<>{ROLE_LABEL[review.role]} scorecard v{review.scorecardVersion} · reviewer {review.reviewerName}</>} onClose={onClose}
            footer={locked ? <Btn kind="outline" onClick={onClose}>Close</Btn> : <>
                <Btn kind="outline" onClick={() => save(status)} disabled={busy}>Save</Btn>
                {status === "DRAFT" && <Btn kind="outline" onClick={() => save("DISCUSSED")} disabled={busy || issues.length > 0}>Discussed with employee</Btn>}
                {status === "DISCUSSED" && <Btn onClick={() => save("FINAL")} disabled={busy || issues.length > 0 || !actions.trim()}>Make final</Btn>}
            </>}>
            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 px-4 py-3">
                    <div className="text-3xl font-semibold">{total.total}<span className="text-base text-[#6b7280]">/100</span></div>
                    <Pill tone={total.total >= 85 ? "green" : total.total >= 70 ? "blue" : total.total >= 55 ? "amber" : "red"}>{total.band}</Pill>
                    {review.integrityFlag && <Pill tone="red">{review.integrityFlag}: can't be rewarded</Pill>}
                    <Pill tone={status === "FINAL" ? "green" : status === "DISCUSSED" ? "blue" : "gray"}>{status.charAt(0) + status.slice(1).toLowerCase()}</Pill>
                </div>
                <Table head={["Dimension", "Weight", "ParcelFlow suggests", "Score", "Evidence"]}>
                    {card.dimensions.map((d) => {
                        const s = scores.find((x) => x.key === d.key);
                        const low = s?.score != null && s.score < d.weight * 0.5;
                        return (
                            <tr key={d.key}>
                                <td className="px-3 py-2"><div className="font-medium">{d.label}</div><div className="text-xs text-[#6b7280]">{d.source}</div></td>
                                <td className="px-3 py-2">{d.weight}</td>
                                <td className="px-3 py-2">{s?.suggested != null ? s.suggested : <span className="text-xs text-[#6b7280]">Reviewer's judgement</span>}</td>
                                <td className="px-3 py-2"><Input type="number" min={0} max={d.weight} step={0.5} disabled={locked} value={s?.score ?? ""} onChange={(e) => setScore(d.key, { score: e.target.value === "" ? null : Number(e.target.value) })} className="!mt-0 w-20" aria-label={`Score for ${d.label}`} /></td>
                                <td className="px-3 py-2"><Input disabled={locked} value={s?.evidence ?? ""} onChange={(e) => setScore(d.key, { evidence: e.target.value })} className={`!mt-0 min-w-[200px] ${low && !s?.evidence.trim() ? "border-red-400" : ""}`} placeholder={low ? "Evidence needed for a low score" : ""} aria-label={`Evidence for ${d.label}`} /></td>
                            </tr>
                        );
                    })}
                </Table>
                <div className="grid gap-3 md:grid-cols-3">
                    <Field label="Strengths"><TextArea disabled={locked} value={strengths} onChange={(e) => setStrengths(e.target.value)} /></Field>
                    <Field label="Gaps"><TextArea disabled={locked} value={gaps} onChange={(e) => setGaps(e.target.value)} /></Field>
                    <Field label="Actions agreed" hint="Training, coaching or targets for next period. Required to finalise."><TextArea disabled={locked} value={actions} onChange={(e) => setActions(e.target.value)} /></Field>
                </div>
                {review.employeeComment && <p className="rounded-lg border px-3 py-2 text-sm"><b>Employee's comment:</b> {review.employeeComment}</p>}
                {!locked && issues.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                {total.total < 55 && !locked && <p className="text-xs text-red-700">Below 55: agree a performance improvement plan (Cases → Performance plan) as the action.</p>}
            </div>
        </Modal>
    );
};

const Recognise = ({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => void }) => {
    const { settings, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const card = scorecardFor(review.role, settings.scorecards)!;
    const total = reviewTotal(card, review.scores).total;
    const issues = recognitionProblems({ total, minScore: settings.recognitionMinScore, integrityFlag: review.integrityFlag, openCases: [] });
    const [title, setTitle] = useState(`${ROLE_LABEL[review.role]} of the quarter`);
    const [reason, setReason] = useState("");
    const [amount, setAmount] = useState("");
    const save = async () => {
        const ok = await run(() => peopleService.recognise({ employeeId: review.employeeId, reviewId: review.id, title, reason, amount: isAdmin && amount ? Number(amount) : null }), showToast, "Recognition recorded");
        if (ok) onSaved();
    };
    return (
        <Modal title={`Recognise ${review.employeeName}`} subtitle={`${review.period}: ${total}/100`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || issues.length > 0 || !reason.trim()}>Recognise</Btn></>}>
            <div className="space-y-3">
                {issues.length > 0 && <ul className="list-disc pl-5 text-xs text-red-700">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="What result or behaviour" hint="Be specific, so others know what good looks like."><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                {isAdmin ? <Field label="Cash reward (GHS, optional)"><Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field> : <p className="text-xs text-[#6b7280]">Cash rewards are approved by HQ.</p>}
            </div>
        </Modal>
    );
};
