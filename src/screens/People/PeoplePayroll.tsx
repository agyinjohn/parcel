/**
 * HR-014 Payroll input: what HR gives payroll each month (days, unpaid leave, changes, flags).
 * Pay is calculated in the payroll system, not here.
 */
import { useState } from "react";
import { Download } from "lucide-react";
import peopleService from "../../services/peopleService";
import { EMPLOYEE_STATUS_LABEL } from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Input, Loading, Stat, Table, money, useLoad } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { downloadCsv } from "./peopleUi";

const thisMonth = () => new Date().toISOString().slice(0, 7);

export const PeoplePayroll = () => {
    const { officeId, openFile } = usePeople();
    const [month, setMonth] = useState(thisMonth());
    const list = useLoad(() => peopleService.payrollInput({ month, officeId }), [month, officeId]);
    const rows = list.data ?? [];
    const flagged = rows.filter((r) => r.flags.length).length;
    const exportCsv = () => downloadCsv(`payroll-input-${month}.csv`, [
        ["Staff no", "Name", "Station", "Status", "Monthly salary", "Allowances", "Days expected", "Days worked", "Unpaid leave days", "Absences", "Changes", "Check"],
        ...rows.map((r) => [r.staffNo, r.name, r.officeName, EMPLOYEE_STATUS_LABEL[r.status], r.monthlySalary, r.allowances, r.daysExpected, r.daysWorked, r.unpaidLeaveDays, r.absences, r.changes.join("; "), r.flags.join("; ")]),
    ]);
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="On payroll" value={rows.length} />
                <Stat label="Salaries" value={money(rows.reduce((t, r) => t + (r.monthlySalary ?? 0) + (r.allowances ?? 0), 0))} hint="Salary + allowances, before deductions" />
                <Stat label="To check" value={flagged} tone={flagged ? "amber" : "green"} />
                <Stat label="Unpaid leave days" value={rows.reduce((t, r) => t + r.unpaidLeaveDays, 0)} />
            </div>
            <Card title="Payroll input" actions={<div className="flex gap-2"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Month" /><Btn small kind="outline" onClick={exportCsv} disabled={!rows.length}><Download className="mr-1 inline h-4 w-4" />Export CSV</Btn></div>}>
                <p className="border-b px-4 py-2 text-xs text-[#6b7280]">HR-014: send this to payroll by the cut-off. Pay changes appear only if approved and recorded in the personnel file. Resolve the flags before payroll runs; nobody is paid who isn't on the active staff list.</p>
                {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : rows.length === 0 ? <Empty>No one on payroll this month.</Empty> : (
                    <Table head={["Name", "Station", "Salary", "Allowances", "Days worked", "Unpaid leave", "Absences", "Changes / check"]}>
                        {rows.map((r) => (
                            <tr key={r.employeeId} className={r.flags.length ? "bg-amber-50/50" : ""}>
                                <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(r.employeeId)}>{r.name}</button><div className="text-xs text-[#6b7280]">{r.staffNo} · {EMPLOYEE_STATUS_LABEL[r.status]}</div></td>
                                <td className="px-3 py-2">{r.officeName}</td>
                                <td className="whitespace-nowrap px-3 py-2">{money(r.monthlySalary)}</td>
                                <td className="whitespace-nowrap px-3 py-2">{money(r.allowances)}</td>
                                <td className="px-3 py-2">{r.daysWorked}/{r.daysExpected}</td>
                                <td className="px-3 py-2">{r.unpaidLeaveDays || "—"}</td>
                                <td className="px-3 py-2">{r.absences || "—"}</td>
                                <td className="px-3 py-2 text-xs">{r.changes.map((c) => <div key={c}>{c}</div>)}{r.flags.map((f) => <div key={f} className="text-amber-800">⚑ {f}</div>)}{!r.changes.length && !r.flags.length && "—"}</td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
        </div>
    );
};
