import peopleService from "../../services/peopleService";
import { ROLE_LABEL, type StaffRole } from "../../utils/peopleRules";
import { AttendanceChart, CountBars, ReviewBandsChart, TrainingChart, leaveRows, roleRows, statusRows } from "./HrCharts";
import { Card, Empty, ErrorNote, Loading, Stat, day, useLoad } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { AttentionRow, compLabel, pct } from "./peopleUi";

export const PeopleOverview = () => {
    const { officeId, go, openFile } = usePeople();
    const o = useLoad(() => peopleService.overview({ officeId }), [officeId]);
    if (o.loading && !o.data) return <Loading />;
    if (o.error || !o.data) return <ErrorNote message={o.error ?? "Couldn't load"} onRetry={o.reload} />;
    const d = o.data;
    const a = d.attention;
    const ch = d.charts;
    const trainedPct = d.training.required ? d.training.authorised / d.training.required : null;
    const passRate = d.training.assessed ? d.training.passed / d.training.assessed : null;
    const items = [
        ...a.untrainedWorking.map((x) => ({ key: `u-${x.employeeId}`, tone: "red" as const, text: <><b>{x.name}</b> isn't signed off for {x.competencies.map(compLabel).join(", ").toLowerCase()}: no independent work on these yet</>, onClick: () => openFile(x.employeeId, "training") })),
        ...(a.attendanceConcerns ?? []).map((x) => ({ key: `a-${x.employeeId}`, tone: "red" as const, text: <><b>{x.name}</b>: {[x.unexplained ? `${x.unexplained} unexplained absence${x.unexplained === 1 ? "" : "s"}` : "", x.lates ? `${x.lates} late arrival${x.lates === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} in 30 days. Talk to them and record what's agreed</>, onClick: () => openFile(x.employeeId, "attendance") })),
        ...a.exitsOpen.map((x) => ({ key: `x-${x.id}`, tone: x.outstanding ? "red" as const : "amber" as const, text: <><b>{x.name}</b> leaves {day(x.finalDay)}: {x.outstanding ? `${x.outstanding} clearance item${x.outstanding === 1 ? "" : "s"} open` : "cleared, ready to close"}</>, onClick: () => go("moves") })),
        ...a.checkInsDue.map((x) => ({ key: `c-${x.employeeId}-${x.label}`, tone: x.overdue ? "red" as const : "amber" as const, text: <><b>{x.name}</b>: probation check-in ({x.label.toLowerCase()}) {x.overdue ? "overdue since" : "due"} {day(x.dueOn)}</>, onClick: () => openFile(x.employeeId, "probation") })),
        ...a.readyToSignOff.map((x) => ({ key: `s-${x.employeeId}-${x.competency}`, tone: "orange" as const, text: <><b>{x.name}</b> passed the assessment for {compLabel(x.competency).toLowerCase()}: ready to sign off</>, onClick: () => openFile(x.employeeId, "training") })),
        ...a.refreshersDue.map((x) => ({ key: `r-${x.employeeId}-${x.competency}`, tone: x.dueOn < Date.now() ? "red" as const : "amber" as const, text: <><b>{x.name}</b>: refresher for {compLabel(x.competency).toLowerCase()} {x.dueOn < Date.now() ? "overdue since" : "due"} {day(x.dueOn)}</>, onClick: () => go("training") })),
        ...a.contractsEnding.map((x) => ({ key: `e-${x.employeeId}`, tone: "amber" as const, text: <><b>{x.name}</b>: contract / assignment ends {day(x.endDate)}. Renew, confirm or start the exit</>, onClick: () => openFile(x.employeeId) })),
    ];
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
                <Stat label="Staff" value={d.headcount} hint={Object.entries(d.byRole).map(([r, n]) => `${n} ${ROLE_LABEL[r as StaffRole].toLowerCase()}`).join(" · ")} />
                <Stat label="Attendance (30 days)" value={pct(d.attendance30.attendanceRate)} hint={`${d.attendance30.absences} absences`} tone={(d.attendance30.attendanceRate ?? 1) < 0.9 ? "amber" : "green"} />
                <Stat label="On time (30 days)" value={pct(d.attendance30.punctualityRate)} hint={`${d.attendance30.lates} late arrivals`} tone={(d.attendance30.punctualityRate ?? 1) < 0.85 ? "amber" : undefined} />
                <Stat label="Training signed off" value={pct(trainedPct)} hint={`${d.training.authorised} of ${d.training.required} required`} tone={(trainedPct ?? 1) < 0.95 ? "amber" : "green"} />
                <Stat label="Assessment pass rate" value={pct(passRate)} hint={`${d.training.assessed} assessments`} />
                <Stat label="Today" value={`${a.lateToday} late · ${a.absentToday} absent`} hint={<>{a.reportedToday ? `${a.reportedToday} told you in advance · ` : ""}<button className="text-[#ea690c] underline" onClick={() => go("attendance")}>Attendance register</button></>} tone={a.absentToday ? "amber" : undefined} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
                <Card title="Attendance, last 30 days" className="lg:col-span-2" actions={<button className="text-xs font-medium text-[#ea690c] hover:underline" onClick={() => go("attendance")}>Open register</button>}>
                    <AttendanceChart data={ch?.attendanceByDay ?? []} />
                </Card>
                <Card title="Waiting for a decision">
                    <ul className="divide-y divide-[#eef0f2]">
                        <AttentionRow tone={a.leavePending ? "amber" : "green"} onClick={() => go("leave")}>{a.leavePending} leave request{a.leavePending === 1 ? "" : "s"} to decide</AttentionRow>
                        <AttentionRow tone={a.openCases ? "amber" : "green"} onClick={() => go("cases")}>{a.openCases} open case{a.openCases === 1 ? "" : "s"} (plans, discipline, concerns)</AttentionRow>
                        <AttentionRow tone={a.filesIncomplete ? "amber" : "green"} onClick={() => go("staff", { filter: "incomplete" })}>{a.filesIncomplete} personnel file{a.filesIncomplete === 1 ? "" : "s"} incomplete</AttentionRow>
                        <AttentionRow tone={a.backupsMissing ? "red" : "green"} onClick={() => go("staff", { filter: "backups" })}>{a.backupsMissing} critical role{a.backupsMissing === 1 ? "" : "s"} with no backup</AttentionRow>
                        {a.watchOpen != null && <AttentionRow tone={a.watchOpen ? "red" : "green"} onClick={() => go("cases")}>{a.watchOpen} fairness check{a.watchOpen === 1 ? "" : "s"} after a concern (HQ)</AttentionRow>}
                        <AttentionRow tone={a.untrainedWorking.length ? "red" : "green"} onClick={() => go("staff", { filter: "untrained" })}>{a.untrainedWorking.length} working without a sign-off</AttentionRow>
                    </ul>
                </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
                <Card title="Training sign-off by skill" className="lg:col-span-2" actions={<button className="text-xs font-medium text-[#ea690c] hover:underline" onClick={() => go("training")}>Open matrix</button>}>
                    <TrainingChart data={ch?.trainingBySkill ?? []} />
                </Card>
                <div className="space-y-4">
                    <Card title="Staff by role"><CountBars rows={roleRows(d.byRole)} unit="staff" empty="No staff yet." onPick={(r) => go("staff", { role: r })} /></Card>
                    <Card title="Staff by status">
                        <CountBars rows={statusRows(d.byStatus)} unit="staff" empty="No staff yet." onPick={(st) => go("staff", { status: st })} />
                        <p className="border-t px-4 py-2 text-xs text-[#6b7280]">Exits in the last 12 months: <b className="text-neutral-800">{d.exitsLast12Months}</b></p>
                    </Card>
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <Card title="Leave taken by type, last 90 days" actions={<button className="text-xs font-medium text-[#ea690c] hover:underline" onClick={() => go("leave")}>Open leave</button>}>
                    <CountBars rows={leaveRows(ch?.leaveByType ?? [])} unit="days" empty="No leave taken in the last 90 days." />
                    <p className="border-t px-4 py-2 text-xs text-[#6b7280]">Working days, approved or taken.</p>
                </Card>
                <Card title="Latest review scores" actions={<button className="text-xs font-medium text-[#ea690c] hover:underline" onClick={() => go("performance")}>Open reviews</button>}>
                    <ReviewBandsChart data={ch?.reviewBands ?? []} />
                    <p className="border-t px-4 py-2 text-xs text-[#6b7280]">Each person's latest final review, by band.</p>
                </Card>
            </div>

            <Card title={`Needs attention (${items.length})`}>
                {items.length === 0 ? <Empty>Nothing waiting. Everyone working is signed off and up to date.</Empty> : (
                    <ul className="divide-y divide-[#eef0f2]">{items.map((i) => <AttentionRow key={i.key} tone={i.tone} onClick={i.onClick}>{i.text}</AttentionRow>)}</ul>
                )}
            </Card>
        </div>
    );
};
