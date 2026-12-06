/**
 * Staff self-service (every role): clock in/out, leave, my training, attendance, reviews, responding to a case,
 * and raising a concern (harassment, safety and concerns about the manager go to HQ).
 */
import { useState } from "react";
import { CalendarDays, Clock, GraduationCap, LogIn, LogOut, MessageSquareWarning, Star } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type Me } from "../../services/peopleService";
import {
    ATTENDANCE_LABEL, CASE_KIND_LABEL, CASE_STATUS_LABEL, GRIEVANCE_LABEL, HQ_GRIEVANCES, LEAVE_TYPE_LABEL, competenciesFor, probationSchedule, trainingState,
    workingDays, type GrievanceCategory, type LeaveType,
} from "../../utils/peopleRules";
import { Btn, Check, ErrorNote, Field, Input, Loading, Modal, Pill, Select, TextArea, day, time, useLoad, useSubmit } from "../Fleet/fleetUi";
import { FileUpload, TrainingPill, fmtIso, isoDay } from "./peopleUi";

const Section = ({ icon, title, action, children }: { icon: React.ReactNode; title: string; action?: React.ReactNode; children: React.ReactNode }) => (
    <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
        <header className="flex items-center gap-2 border-b border-[#f1f2f4] px-4 py-3">
            <span className="text-[#ea690c]">{icon}</span>
            <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
            {action}
        </header>
        {children}
    </section>
);

export const MyHR = () => {
    const me = useLoad(() => peopleService.me(), []);
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [leave, setLeave] = useState(false);
    const [concern, setConcern] = useState(false);
    const [respond, setRespond] = useState<string | null>(null);
    const [comment, setComment] = useState<string | null>(null);
    if (me.loading && !me.data) return <Loading />;
    if (me.error || !me.data) return <div className="p-4"><ErrorNote message={me.error ?? "Couldn't load"} onRetry={me.reload} /></div>;
    const d: Me = me.data;
    const e = d.employee;
    const today = d.attendance.find((a) => a.date === isoDay());
    const isRider = e.role === "RIDER";
    const now = Date.now();
    const skills = competenciesFor(e.role);
    const waiting = d.concerns.filter((c) => c.kind === "DISCIPLINARY" && c.status === "AWAITING_RESPONSE");
    const clock = async (dir: "in" | "out") => { const r = await run(() => peopleService.clock(dir), showToast, dir === "in" ? "Clocked in" : "Clocked out"); if (r) me.reload(); };
    const prob = d.probation ? probationSchedule(d.probation, now) : null;

    return (
        <div className="mx-auto max-w-2xl space-y-4 px-4 py-5">
            <div className="rounded-2xl bg-gradient-to-br from-[#ea690c] to-[#c2560a] px-5 py-4 text-white shadow-sm">
                <div className="text-sm opacity-90">{e.jobTitle} · {e.officeName}</div>
                <div className="text-xl font-semibold">{e.name}</div>
                <div className="mt-1 text-xs opacity-90">Staff no. {e.staffNo} · started {day(e.startDate)}{prob && ` · probation to ${day(d.probation!.extendedTo ?? d.probation!.endOn)}`}</div>
            </div>

            {waiting.map((c) => (
                <div key={c.id} className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    <b>{c.ref}: your response is needed.</b> {c.allegation ?? c.summary}
                    <div className="mt-2"><Btn small onClick={() => setRespond(c.id)}>Give your side</Btn></div>
                </div>
            ))}

            <Section icon={<Clock className="h-5 w-5" />} title="Today">
                <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <div className="flex-1">
                        {today?.clockInAt ? <>In at <b>{time(today.clockInAt)}</b>{today.clockOutAt && <> · out at <b>{time(today.clockOutAt)}</b></>} <Pill tone={today.status === "LATE" ? "amber" : "green"}>{ATTENDANCE_LABEL[today.status]}</Pill></> : <span className="text-[#6b7280]">Not clocked in yet. Shift starts {e.shiftStart}.</span>}
                        {isRider && !today?.clockInAt && <div className="text-xs text-[#6b7280]">Going Online on the Home screen clocks you in.</div>}
                    </div>
                    {!isRider && !today?.clockInAt && <Btn onClick={() => clock("in")} disabled={busy}><LogIn className="mr-1 inline h-4 w-4" />Clock in</Btn>}
                    {today?.clockInAt && !today.clockOutAt && <Btn kind="outline" onClick={() => clock("out")} disabled={busy}><LogOut className="mr-1 inline h-4 w-4" />Clock out</Btn>}
                </div>
                <div className="flex gap-1 overflow-x-auto border-t border-[#f1f2f4] px-4 py-3">
                    {d.attendance.slice(0, 14).reverse().map((a) => (
                        <div key={a.date} title={`${fmtIso(a.date)}: ${ATTENDANCE_LABEL[a.status]}`} className="flex w-7 shrink-0 flex-col items-center gap-1 text-[10px] text-[#6b7280]">
                            <span className={`h-6 w-6 rounded-md ${a.status === "PRESENT" ? "bg-emerald-500" : a.status === "LATE" ? "bg-amber-400" : a.status === "ABSENT" ? "bg-red-500" : a.status === "ON_LEAVE" ? "bg-sky-400" : "bg-gray-200"}`} />
                            {new Date(`${a.date}T00:00:00`).getDate()}
                        </div>
                    ))}
                </div>
            </Section>

            <Section icon={<CalendarDays className="h-5 w-5" />} title="Leave" action={<Btn small onClick={() => setLeave(true)}>Request leave</Btn>}>
                <div className="grid grid-cols-3 gap-2 px-4 py-3 text-center">
                    <div><div className="text-2xl font-semibold">{d.leaveBalance.left}</div><div className="text-xs text-[#6b7280]">days left</div></div>
                    <div><div className="text-2xl font-semibold">{d.leaveBalance.used}</div><div className="text-xs text-[#6b7280]">taken</div></div>
                    <div><div className="text-2xl font-semibold">{d.leaveBalance.pending}</div><div className="text-xs text-[#6b7280]">waiting</div></div>
                </div>
                {d.leave.length > 0 && (
                    <ul className="divide-y divide-[#f1f2f4] border-t text-sm">
                        {d.leave.slice().sort((a, b) => (a.from < b.from ? 1 : -1)).slice(0, 5).map((l) => (
                            <li key={l.id} className="flex items-center gap-2 px-4 py-2">
                                <div className="flex-1"><b>{LEAVE_TYPE_LABEL[l.type]}</b> · {fmtIso(l.from)} – {fmtIso(l.to)} <span className="text-xs text-[#6b7280]">({l.days} day{l.days === 1 ? "" : "s"}){l.decisionNote && ` · ${l.decisionNote}`}</span></div>
                                <Pill tone={l.status === "APPROVED" || l.status === "TAKEN" ? "green" : l.status === "PENDING" ? "amber" : "gray"}>{l.status.charAt(0) + l.status.slice(1).toLowerCase()}</Pill>
                                {["PENDING", "APPROVED"].includes(l.status) && l.from > isoDay() && <button className="text-xs text-[#6b7280] underline" onClick={async () => { const r = await run(() => peopleService.cancelMyLeave(l.id), showToast, "Cancelled"); if (r) me.reload(); }}>Cancel</button>}
                            </li>
                        ))}
                    </ul>
                )}
            </Section>

            <Section icon={<GraduationCap className="h-5 w-5" />} title="My training">
                <ul className="divide-y divide-[#f1f2f4] text-sm">
                    {skills.map((c) => {
                        const r = d.training.find((x) => x.competency === c.key);
                        const st = trainingState(r, now);
                        return (
                            <li key={c.key} className="flex items-center gap-2 px-4 py-2.5">
                                <div className="flex-1">{c.label}{st !== "AUTHORISED" && c.controlled && st !== "REFRESHER_DUE" && <div className="text-xs text-red-700">You can't do this on your own until you're signed off.</div>}{r?.refresherDueOn && <div className="text-xs text-[#6b7280]">Refresher by {day(r.refresherDueOn)}</div>}</div>
                                <TrainingPill state={st} />
                            </li>
                        );
                    })}
                </ul>
            </Section>

            {d.reviews.length > 0 && (
                <Section icon={<Star className="h-5 w-5" />} title="My reviews">
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {d.reviews.map((r) => {
                            const total = r.scores.reduce((t, s) => t + (s.score ?? 0), 0);
                            return (
                                <li key={r.id} className="px-4 py-2.5">
                                    <div className="flex items-center justify-between"><b>{r.period}</b><span>{Math.round(total * 10) / 10}/100 <Pill tone={r.status === "FINAL" ? "green" : "blue"}>{r.status === "FINAL" ? "Final" : "Discussed"}</Pill></span></div>
                                    {r.strengths && <div className="text-xs"><b>Strengths:</b> {r.strengths}</div>}
                                    {r.actions && <div className="text-xs"><b>Actions agreed:</b> {r.actions}</div>}
                                    {r.employeeComment ? <div className="mt-1 text-xs text-[#6b7280]">Your comment: {r.employeeComment}</div> : <button className="mt-1 text-xs text-[#ea690c] underline" onClick={() => setComment(r.id)}>Add your comment</button>}
                                </li>
                            );
                        })}
                    </ul>
                </Section>
            )}

            <Section icon={<MessageSquareWarning className="h-5 w-5" />} title="Concerns and cases" action={<Btn small kind="outline" onClick={() => setConcern(true)}>Raise a concern</Btn>}>
                {d.concerns.length === 0 ? <p className="px-4 py-3 text-sm text-[#6b7280]">If something isn't right (pay, safety, how you're treated) raise it here. Concerns about your manager, harassment and safety go straight to HQ. You won't be punished for raising a genuine concern.</p> : (
                    <ul className="divide-y divide-[#f1f2f4] text-sm">
                        {d.concerns.map((c) => (
                            <li key={c.id} className="px-4 py-2.5">
                                <div className="flex items-center justify-between gap-2"><span><b>{c.ref}</b> · {CASE_KIND_LABEL[c.kind]}{c.category && ` · ${GRIEVANCE_LABEL[c.category]}`}</span><Pill tone={c.status === "CLOSED" ? "gray" : "amber"}>{CASE_STATUS_LABEL[c.status]}</Pill></div>
                                <div className="text-xs text-[#6b7280]">{c.summary}</div>
                                {c.decision && <div className="text-xs"><b>Outcome:</b> {c.decision}{c.appealBy && c.appealBy > now && ` · you can appeal by ${day(c.appealBy)} (speak to HQ)`}</div>}
                            </li>
                        ))}
                    </ul>
                )}
            </Section>

            {leave && <RequestLeave d={d} onClose={() => setLeave(false)} onSaved={() => { setLeave(false); me.reload(); }} />}
            {concern && <RaiseConcern onClose={() => setConcern(false)} onSaved={() => { setConcern(false); me.reload(); }} />}
            {respond && <TextPrompt title="Your side" hint="Say what happened in your own words. This is recorded on the case before anything is decided." onClose={() => setRespond(null)} onSubmit={async (t) => { const r = await run(() => peopleService.respondToCase(respond, t), showToast, "Response sent"); if (r) { setRespond(null); me.reload(); } }} busy={busy} />}
            {comment && <TextPrompt title="Comment on your review" hint="Agree, disagree, or add context. Your manager and HQ see it." onClose={() => setComment(null)} onSubmit={async (t) => { const r = await run(() => peopleService.commentOnReview(comment, t), showToast, "Comment saved"); if (r) { setComment(null); me.reload(); } }} busy={busy} />}
        </div>
    );
};

const TextPrompt = ({ title, hint, onClose, onSubmit, busy }: { title: string; hint: string; onClose: () => void; onSubmit: (t: string) => void; busy: boolean }) => {
    const [t, setT] = useState("");
    return (
        <Modal title={title} subtitle={hint} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={() => onSubmit(t)} disabled={busy || !t.trim()}>Send</Btn></>}>
            <TextArea rows={6} value={t} onChange={(e) => setT(e.target.value)} />
        </Modal>
    );
};

const RequestLeave = ({ d, onClose, onSaved }: { d: Me; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [type, setType] = useState<LeaveType>("ANNUAL");
    const [from, setFrom] = useState(isoDay(Date.now() + 14 * 864e5));
    const [to, setTo] = useState(isoDay(Date.now() + 14 * 864e5));
    const [reason, setReason] = useState("");
    const [cover, setCover] = useState("");
    const [handover, setHandover] = useState("");
    const [url, setUrl] = useState<string | null>(null);
    const days = workingDays(from, to, { workSaturday: true });
    const save = async () => {
        const ok = await run(() => peopleService.requestLeave({ type, from, to, reason: reason || null, coverEmployeeId: cover || null, handoverNote: handover || null, attachmentUrl: url }), showToast, "Request sent to your manager");
        if (ok) onSaved();
    };
    return (
        <Modal title="Request leave" subtitle={`${d.leaveBalance.left} annual days left`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || days <= 0}>Send request</Btn></>}>
            <div className="space-y-3">
                <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value as LeaveType)}>{(Object.keys(LEAVE_TYPE_LABEL) as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>)}</Select></Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="From"><Input type="date" value={from} min={isoDay()} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} /></Field>
                    <Field label="To"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
                </div>
                <p className="text-xs text-[#6b7280]">About {days} working day{days === 1 ? "" : "s"}. Annual leave needs a week's notice; sick leave can be recorded by your manager after the fact.</p>
                <Field label="Reason (optional)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Field label="Who could cover"><Select value={cover} onChange={(e) => setCover(e.target.value)}><option value="">—</option>{d.colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <Field label="Handover"><TextArea value={handover} onChange={(e) => setHandover(e.target.value)} placeholder="Anything the cover needs to know" /></Field>
                {(type === "SICK" || type === "MATERNITY") && <Field label="Medical note"><FileUpload me url={url} onChange={setUrl} /></Field>}
            </div>
        </Modal>
    );
};

const RaiseConcern = ({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [category, setCategory] = useState<GrievanceCategory>("OPERATIONAL");
    const [summary, setSummary] = useState("");
    const [confidential, setConfidential] = useState(false);
    const toHq = HQ_GRIEVANCES.includes(category) || confidential;
    const save = async () => {
        const ok = await run(() => peopleService.raiseConcern({ category, summary, confidential }), showToast, toHq ? "Sent to HQ" : "Sent to your manager");
        if (ok) onSaved();
    };
    return (
        <Modal title="Raise a concern" onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !summary.trim()}>Send</Btn></>}>
            <div className="space-y-3">
                <Field label="About"><Select value={category} onChange={(e) => setCategory(e.target.value as GrievanceCategory)}>{(Object.keys(GRIEVANCE_LABEL) as GrievanceCategory[]).map((g) => <option key={g} value={g}>{GRIEVANCE_LABEL[g]}</option>)}</Select></Field>
                <Field label="What happened" error={errors.summary} hint="When, where, who was involved, and what you'd like to happen."><TextArea rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
                <Check checked={confidential} onChange={setConfidential}>Keep it confidential (only HQ sees it)</Check>
                <p className={`rounded-lg px-3 py-2 text-xs ${toHq ? "bg-sky-50 text-sky-800" : "bg-gray-50 text-[#6b7280]"}`}>{toHq ? "This goes to HQ, not your branch manager." : "This goes to your branch manager. Tick confidential to send it to HQ instead."}</p>
            </div>
        </Modal>
    );
};

export default MyHR;
