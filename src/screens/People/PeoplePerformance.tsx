/**
 * HR-015/016 reviews on the role scorecard (suggested from ParcelFlow data where reliable), HR-019 recognition.
 */
import { useMemo, useState } from "react";
import { Award } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import { RISK_DIMENSIONS, ROLE_LABEL, calibration, kpiPlanProblems, recognitionProblems, reviewProblems, reviewStartProblems, reviewTotal, scorecardFor, type KpiPlan, type Review, type ReviewScore, type StaffRole } from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, money, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { currentQuarter, quarters } from "./peopleUi";

export const PeoplePerformance = () => {
    const { officeId, staff, settings, openFile, isAdmin, stations } = usePeople();
    const [period, setPeriod] = useState(quarters(2)[1]);
    const [role, setRole] = useState<StaffRole | "">("");
    const all = useLoad(() => peopleService.listReviews({ officeId }), [officeId]);
    const plans = useLoad(() => peopleService.listKpiPlans({ officeId }), [officeId]);
    const reviews = { ...all, data: all.data?.filter((r) => r.period === period) };
    const [agree, setAgree] = useState<{ employeeId: string; period: string } | null>(null);
    const recs = useLoad(() => peopleService.listRecognitions({ officeId }), [officeId]);
    const [open, setOpen] = useState<Review | null>(null);
    const [start, setStart] = useState<string | null>(null);
    const [recognise, setRecognise] = useState<Review | null>(null);
    const people = staff.filter((e) => e.role !== "ADMIN" && (!role || e.role === role) && !["PRE_START", "SEPARATED"].includes(e.status));
    const byEmp = useMemo(() => new Map((reviews.data ?? []).map((r) => [r.employeeId, r])), [reviews.data]);
    const done = people.filter((e) => byEmp.get(e.id)?.status === "FINAL").length;
    const planOf = (eid: string, p: string) => plans.data?.find((k) => k.employeeId === eid && k.period === p);
    const history = (eid: string, roleOf: StaffRole) => {
        const card = scorecardFor(roleOf, settings.scorecards);
        return (all.data ?? []).filter((r) => r.employeeId === eid && r.status === "FINAL" && r.period <= period && card).sort((a, b) => (a.period < b.period ? -1 : 1)).slice(-4).map((r) => ({ period: r.period, total: reviewTotal(card!, r.scores).total }));
    };
    const next = quarters(6).filter((q) => q > period).pop() ?? currentQuarter();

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
                    <Table head={["Name", "Role", "KPIs agreed", "Score", "Trend", "Status", ""]}>
                        {people.map((e) => {
                            const r = byEmp.get(e.id);
                            const card = scorecardFor(e.role, settings.scorecards);
                            const t = r && card ? reviewTotal(card, r.scores) : null;
                            return (
                                <tr key={e.id}>
                                    <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(e.id, "reviews")}>{e.name}</button></td>
                                    <td className="px-3 py-2">{ROLE_LABEL[e.role]}{card?.proposed && <span className="ml-1 text-xs text-amber-700">(proposed scorecard)</span>}</td>
                                    <td className="px-3 py-2">{planOf(e.id, period) ? <Pill tone={planOf(e.id, period)!.acknowledgedAt ? "green" : "blue"}>{planOf(e.id, period)!.acknowledgedAt ? "Agreed" : "Sent"}</Pill> : r?.noPlanReason ? <span className="text-xs text-[#6b7280]" title={r.noPlanReason}>None (reason given)</span> : card ? <Btn small kind="ghost" onClick={() => setAgree({ employeeId: e.id, period })}>Agree KPIs</Btn> : "—"}</td>
                                    <td className="px-3 py-2">{t ? <><b>{t.total}</b>/100 <span className="text-xs text-[#6b7280]">{t.band}{t.missing ? ` · ${t.missing} unscored` : ""}</span></> : "—"}{r?.integrityFlag && <div className="text-xs text-red-700">{r.integrityFlag}</div>}</td>
                                    <td className="px-3 py-2"><Trend points={history(e.id, e.role)} /></td>
                                    <td className="px-3 py-2">{r ? <Pill tone={r.status === "FINAL" ? "green" : r.status === "DISCUSSED" ? "blue" : "gray"}>{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</Pill> : <Pill tone="amber">Not started</Pill>}</td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right">
                                        {r ? <Btn small kind="ghost" onClick={() => setOpen(r)}>{r.status === "FINAL" ? "View" : "Continue"}</Btn> : card ? <Btn small kind="outline" onClick={() => setStart(e.id)}>Start review</Btn> : <span className="text-xs text-[#6b7280]">No scorecard</span>}
                                        {card && !planOf(e.id, next) && <Btn small kind="ghost" onClick={() => setAgree({ employeeId: e.id, period: next })}>KPIs for {next}</Btn>}
                                        {r?.status === "FINAL" && t && t.total >= settings.recognitionMinScore && <Btn small kind="ghost" onClick={() => setRecognise(r)}><Award className="mr-1 inline h-4 w-4" />Recognise</Btn>}
                                    </td>
                                </tr>
                            );
                        })}
                    </Table>
                )}
            </Card>
            {isAdmin && !officeId && <Calibration reviews={reviews.data ?? []} period={period} stationName={(id) => stations.find((x) => x.id === id)?.name ?? id} />}
            <Card title="Recognition">
                {recs.loading && !recs.data ? <Loading /> : !recs.data?.length ? <Empty>No recognition yet. Final reviews scoring {settings.recognitionMinScore}+ with no integrity or safety issues qualify.</Empty> : (
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {recs.data.map((x) => <li key={x.id} className="flex flex-wrap justify-between gap-2 px-4 py-2"><span><Award className="mr-1 inline h-4 w-4 text-[#ea690c]" /><b>{x.employeeName}</b> · {x.title}: {x.reason}{!!x.laterIssues?.length && <span className="block text-xs text-red-700">Since the reward: {x.laterIssues.join("; ")}. Check the incentive isn't encouraging shortcuts (HR-019).</span>}</span><span className="text-xs text-[#6b7280]">{x.amount ? `${money(x.amount)} · ` : ""}{day(x.at)} · {x.byName}</span></li>)}
                    </ul>
                )}
            </Card>
            {open && <ReviewModal review={open} onClose={() => setOpen(null)} onSaved={all.reload} />}
            {agree && <KpiPlanModal employeeId={agree.employeeId} period={agree.period} existing={planOf(agree.employeeId, agree.period)} onClose={() => setAgree(null)} onSaved={() => { setAgree(null); plans.reload(); }} />}
            {start && <StartReview employeeId={start} defaultPeriod={period} onClose={() => setStart(null)} onStarted={(r) => { setStart(null); all.reload(); setOpen(r); }} />}
            {recognise && <Recognise review={recognise} onClose={() => setRecognise(null)} onSaved={() => { setRecognise(null); recs.reload(); }} />}
        </div>
    );
};

export const StartReview = ({ employeeId, defaultPeriod, onClose, onStarted }: { employeeId: string; defaultPeriod?: string; onClose: () => void; onStarted: (r: Review) => void }) => {
    const { staff } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [period, setPeriod] = useState(defaultPeriod ?? quarters(2)[1]);
    const [why, setWhy] = useState("");
    const e = staff.find((x) => x.id === employeeId);
    const plan = useLoad(() => peopleService.listKpiPlans({ employeeId, period }), [employeeId, period]);
    const has = !!plan.data?.length;
    const issues = plan.data ? reviewStartProblems(has, why) : [];
    const save = async () => {
        const r = await run(() => peopleService.startReview({ employeeId, period, noPlanReason: has ? null : why }), showToast, "Review started with suggested scores");
        if (r) onStarted(r);
    };
    return (
        <Modal title={`Start a review${e ? ` for ${e.name}` : ""}`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !plan.data || issues.length > 0}>Start</Btn></>}>
            <div className="space-y-3">
                <Field label="Period" hint="Quarterly for most staff. ParcelFlow fills in what it can measure for this period."><Select value={period} onChange={(x) => setPeriod(x.target.value)}>{quarters(6).map((q) => <option key={q} value={q}>{q}</option>)}</Select></Field>
                {plan.data && (has ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">KPIs were agreed for {period} on {day(plan.data[0].agreedAt)}{plan.data[0].acknowledgedAt ? " and acknowledged by the employee" : ""}. The review measures against them.</p> : (
                    <Field label="No KPIs were agreed for this period. Why?" hint="HR-015: confirm KPIs at the start of the period. Agree next quarter's when you finish this review."><Input value={why} onChange={(x) => setWhy(x.target.value)} placeholder="E.g. joined mid-quarter" /></Field>
                ))}
            </div>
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
    const issues = recognitionProblems({ total, minScore: settings.recognitionMinScore, integrityFlag: review.integrityFlag, openCases: [], card, scores: review.scores });
    const risk = card.dimensions.filter((d) => RISK_DIMENSIONS.includes(d.key)).map((d) => ({ d, s: review.scores.find((x) => x.key === d.key) }));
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
                <div className="rounded-lg border px-3 py-2 text-xs">
                    <div className="mb-1 font-semibold">Risk check (HR-019): no reward for volume won through shortcuts</div>
                    {risk.map(({ d, s }) => <div key={d.key} className="flex justify-between gap-3"><span>{d.label}</span><span className={s?.score != null && s.score < d.weight * 0.8 ? "font-semibold text-red-700" : "text-emerald-700"}>{s?.score ?? "—"}/{d.weight}{s?.evidence ? ` · ${s.evidence}` : ""}</span></div>)}
                    <div className="flex justify-between gap-3"><span>Integrity issue in the period</span><span className={review.integrityFlag ? "font-semibold text-red-700" : "text-emerald-700"}>{review.integrityFlag ?? "None"}</span></div>
                </div>
                {issues.length > 0 && <ul className="list-disc pl-5 text-xs text-red-700">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="What result or behaviour" hint="Be specific, so others know what good looks like."><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                {isAdmin ? <Field label="Cash reward (GHS, optional)"><Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field> : <p className="text-xs text-[#6b7280]">Cash rewards are approved by HQ.</p>}
            </div>
        </Modal>
    );
};

/** Last few final scores, oldest first, with the change from the one before. */
const Trend = ({ points }: { points: { period: string; total: number }[] }) => {
    if (points.length < 2) return <span className="text-xs text-[#6b7280]">{points.length ? "First review" : "—"}</span>;
    const last = points[points.length - 1].total, prev = points[points.length - 2].total, diff = Math.round((last - prev) * 10) / 10;
    const max = 100, w = 64, h = 20;
    const xy = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - (p.total / max) * h}`).join(" ");
    return (
        <span className="inline-flex items-center gap-1.5" title={points.map((p) => `${p.period}: ${p.total}`).join(" · ")}>
            <svg width={w} height={h} aria-hidden="true"><polyline points={xy} fill="none" stroke="#6b7280" strokeWidth="2" strokeLinejoin="round" /></svg>
            <span className={`text-xs font-medium ${diff >= 0 ? "text-emerald-700" : "text-red-700"}`}>{diff >= 0 ? "▲" : "▼"} {Math.abs(diff)}</span>
        </span>
    );
};

/** HR-015 step 8: are similar roles scored consistently across stations? */
const Calibration = ({ reviews, period, stationName }: { reviews: Review[]; period: string; stationName: (id: string) => string }) => {
    const { settings } = usePeople();
    const rows = reviews.filter((r) => r.status === "FINAL" && r.officeId).map((r) => {
        const card = scorecardFor(r.role, settings.scorecards);
        return card ? { role: r.role, officeId: r.officeId!, officeName: stationName(r.officeId!), total: reviewTotal(card, r.scores).total } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const cal = calibration(rows).filter((c) => c.stations.length > 1);
    return (
        <Card title={`Scores across stations · ${period}`}>
            <p className="border-b px-4 py-2 text-xs text-[#6b7280]">Similar roles should be scored the same way everywhere. A station {10} or more points from the company average is flagged: check the evidence before using the scores for rewards or decisions.</p>
            {cal.length === 0 ? <Empty>Not enough final reviews in more than one station to compare yet.</Empty> : (
                <div className="grid gap-4 px-4 py-3 md:grid-cols-2">
                    {cal.map((c) => (
                        <div key={c.role}>
                            <div className="mb-1 text-sm font-semibold">{ROLE_LABEL[c.role]} <span className="font-normal text-[#6b7280]">· company average {c.avg} ({c.count} reviews)</span></div>
                            <ul className="space-y-1.5">
                                {c.stations.map((st) => (
                                    <li key={st.officeId} className="grid grid-cols-[110px_1fr_auto] items-center gap-2 text-xs">
                                        <span className="truncate" title={st.officeName}>{st.officeName}</span>
                                        <span className="relative h-3 rounded bg-gray-100">
                                            <span className={`absolute inset-y-0 left-0 rounded ${st.outlier ? "bg-amber-400" : "bg-[#257de0]"}`} style={{ width: `${st.avg}%` }} />
                                            <span className="absolute inset-y-[-2px] w-0.5 bg-neutral-700" style={{ left: `${c.avg}%` }} title={`Company average ${c.avg}`} />
                                        </span>
                                        <span className="whitespace-nowrap font-medium">{st.avg} <span className="font-normal text-[#6b7280]">({st.count}, {st.min}–{st.max})</span>{st.outlier && <span className="ml-1 text-amber-800">⚑ {st.diff > 0 ? "+" : ""}{st.diff}</span>}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            )}
        </Card>
    );
};

/** HR-015 step 1: agree the KPIs for each scorecard dimension at the start of the period. */
export const KpiPlanModal = ({ employeeId, period, existing, onClose, onSaved }: { employeeId: string; period: string; existing?: KpiPlan; onClose: () => void; onSaved: () => void }) => {
    const { staff, settings } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const e = staff.find((x) => x.id === employeeId);
    const card = e ? scorecardFor(e.role, settings.scorecards) : null;
    const [targets, setTargets] = useState<Record<string, string>>(Object.fromEntries((existing?.targets ?? []).map((t) => [t.key, t.target])));
    const [note, setNote] = useState(existing?.note ?? "");
    if (!e || !card) return null;
    const plan = { period, targets: card.dimensions.map((d) => ({ key: d.key, target: targets[d.key] ?? "" })) };
    const issues = kpiPlanProblems(card, plan);
    const save = async () => { const ok = await run(() => peopleService.saveKpiPlan({ employeeId, ...plan, note: note || null }), showToast, "KPIs agreed; the employee sees them in My HR"); if (ok) onSaved(); };
    return (
        <Modal wide title={`KPIs for ${e.name} · ${period}`} subtitle={`${ROLE_LABEL[e.role]} scorecard v${card.version}: agree a target for each part, so the review measures against what was agreed.`} onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || issues.length > 0}>Agree KPIs</Btn></>}>
            <div className="space-y-2">
                {card.dimensions.map((d) => (
                    <div key={d.key} className="grid items-start gap-2 sm:grid-cols-[220px_1fr]">
                        <div className="text-sm"><div className="font-medium">{d.label} <span className="text-xs text-[#6b7280]">({d.weight})</span></div><div className="text-xs text-[#6b7280]">{d.source}</div></div>
                        <Input value={targets[d.key] ?? ""} onChange={(x) => setTargets({ ...targets, [d.key]: x.target.value })} placeholder="Measurable target" aria-label={`Target for ${d.label}`} className="!mt-0" />
                    </div>
                ))}
                <Field label="Notes (optional)"><TextArea value={note} onChange={(x) => setNote(x.target.value)} placeholder="Support agreed, context" /></Field>
            </div>
        </Modal>
    );
};
