import peopleService from "../../services/peopleService";
import { EMPLOYEE_STATUS_LABEL, ROLE_LABEL, type EmployeeStatus, type StaffRole } from "../../utils/peopleRules";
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
    const trainedPct = d.training.required ? d.training.authorised / d.training.required : null;
    const passRate = d.training.assessed ? d.training.passed / d.training.assessed : null;
    const items = [
        ...a.untrainedWorking.map((x) => ({ key: `u-${x.employeeId}`, tone: "red" as const, text: <><b>{x.name}</b> isn't signed off for {x.competencies.map(compLabel).join(", ").toLowerCase()}: no independent work on these yet</>, onClick: () => openFile(x.employeeId, "training") })),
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
                <Stat label="Today" value={`${a.lateToday} late · ${a.absentToday} absent`} hint={<button className="text-[#ea690c] underline" onClick={() => go("attendance")}>Attendance register</button>} tone={a.absentToday ? "amber" : undefined} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
                <Card title="Needs attention" className="lg:col-span-2">
                    {items.length === 0 ? <Empty>Nothing waiting. Everyone working is signed off and up to date.</Empty> : (
                        <ul className="divide-y divide-[#eef0f2]">{items.map((i) => <AttentionRow key={i.key} tone={i.tone} onClick={i.onClick}>{i.text}</AttentionRow>)}</ul>
                    )}
                </Card>
                <div className="space-y-4">
                    <Card title="Waiting for a decision">
                        <ul className="divide-y divide-[#eef0f2]">
                            <AttentionRow tone={a.leavePending ? "amber" : "green"} onClick={() => go("leave")}>{a.leavePending} leave request{a.leavePending === 1 ? "" : "s"} to decide</AttentionRow>
                            <AttentionRow tone={a.openCases ? "amber" : "green"} onClick={() => go("cases")}>{a.openCases} open case{a.openCases === 1 ? "" : "s"} (plans, discipline, concerns)</AttentionRow>
                            <AttentionRow tone={a.filesIncomplete ? "amber" : "green"} onClick={() => go("staff", { filter: "incomplete" })}>{a.filesIncomplete} personnel file{a.filesIncomplete === 1 ? "" : "s"} incomplete</AttentionRow>
                            <AttentionRow tone={a.backupsMissing ? "red" : "green"} onClick={() => go("staff", { filter: "backups" })}>{a.backupsMissing} critical role{a.backupsMissing === 1 ? "" : "s"} with no backup</AttentionRow>
                        </ul>
                    </Card>
                    <Card title="Staff by status">
                        <ul className="space-y-1 px-4 py-3 text-sm">
                            {Object.entries(d.byStatus).map(([s, n]) => (
                                <li key={s} className="flex justify-between"><span>{EMPLOYEE_STATUS_LABEL[s as EmployeeStatus]}</span><span className="font-medium">{n}</span></li>
                            ))}
                            <li className="flex justify-between border-t pt-1 text-xs text-[#6b7280]"><span>Exits in the last 12 months</span><span>{d.exitsLast12Months}</span></li>
                        </ul>
                    </Card>
                </div>
            </div>
        </div>
    );
};
