/**
 * HR-014 Payroll input: what HR gives payroll each month (days, unpaid leave, changes, flags).
 * Pay is calculated in the payroll system, not here.
 */
import { useState } from "react";
import { Download } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type PayrollInputRow } from "../../services/peopleService";
import { EMPLOYEE_STATUS_LABEL, PAY_ADJUSTMENT_LABEL, payAdjustmentProblems, type PayAdjustmentKind } from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Select, Stat, Table, TextArea, money, useLoad, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { downloadCsv } from "./peopleUi";

const thisMonth = () => new Date().toISOString().slice(0, 7);

export const PeoplePayroll = () => {
    const { officeId, openFile } = usePeople();
    const [month, setMonth] = useState(thisMonth());
    const [adjusting, setAdjusting] = useState<string | null>(null);
    const list = useLoad(() => peopleService.payrollInput({ month, officeId }), [month, officeId]);
    const rows = list.data ?? [];
    const flagged = rows.filter((r) => r.flags.length).length;
    const adjRow = rows.find((r) => r.employeeId === adjusting);
    const exportCsv = () => downloadCsv(`payroll-input-${month}.csv`, [
        ["Staff no", "Name", "Station", "Status", "Monthly salary", "Allowances", "Days expected", "Days worked", "Unpaid leave days", "Absences", "Overtime", "Variable pay", "Deductions", "Adjustment details", "Changes", "Check"],
        ...rows.map((r) => [r.staffNo, r.name, r.officeName, EMPLOYEE_STATUS_LABEL[r.status], r.monthlySalary, r.allowances, r.daysExpected, r.daysWorked, r.unpaidLeaveDays, r.absences, r.overtime ?? 0, r.variablePay ?? 0, r.deductions ?? 0, (r.adjustments ?? []).map((a) => `${PAY_ADJUSTMENT_LABEL[a.kind]} ${a.amount}${a.hours ? ` (${a.hours} h)` : ""}: ${a.reason} [approved by ${a.approvedByName ?? "?"}]`).join("; "), r.changes.join("; "), r.flags.join("; ")]),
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
                    <Table head={["Name", "Station", "Salary", "Allowances", "Days worked", "Unpaid leave", "Absences", "Overtime / variable / deductions", "Changes / check"]}>
                        {rows.map((r) => (
                            <tr key={r.employeeId} className={r.flags.length ? "bg-amber-50/50" : ""}>
                                <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(r.employeeId)}>{r.name}</button><div className="text-xs text-[#6b7280]">{r.staffNo} · {EMPLOYEE_STATUS_LABEL[r.status]}</div></td>
                                <td className="px-3 py-2">{r.officeName}</td>
                                <td className="whitespace-nowrap px-3 py-2">{money(r.monthlySalary)}</td>
                                <td className="whitespace-nowrap px-3 py-2">{money(r.allowances)}</td>
                                <td className="px-3 py-2">{r.daysWorked}/{r.daysExpected}</td>
                                <td className="px-3 py-2">{r.unpaidLeaveDays || "—"}</td>
                                <td className="px-3 py-2">{r.absences || "—"}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-xs">
                                    {r.overtime ? <div>OT {money(r.overtime)}</div> : null}
                                    {r.variablePay ? <div>Var {money(r.variablePay)}</div> : null}
                                    {r.deductions ? <div className="text-red-700">−{money(r.deductions)}</div> : null}
                                    <button className="text-[#ea690c] hover:underline" onClick={() => setAdjusting(r.employeeId)}>{r.adjustments?.length ? `${r.adjustments.length} item${r.adjustments.length === 1 ? "" : "s"} · edit` : "Add"}</button>
                                </td>
                                <td className="px-3 py-2 text-xs">{r.changes.map((c) => <div key={c}>{c}</div>)}{r.flags.map((f) => <div key={f} className="text-amber-800">⚑ {f}</div>)}{!r.changes.length && !r.flags.length && "—"}</td>
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            {adjRow && <Adjustments row={adjRow} month={month} onClose={() => setAdjusting(null)} onChanged={list.reload} />}
        </div>
    );
};

/** HR-014 step 2: overtime, variable pay and deductions, each with its reason and approver. */
const Adjustments = ({ row, month, onClose, onChanged }: { row: PayrollInputRow; month: string; onClose: () => void; onChanged: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [kind, setKind] = useState<PayAdjustmentKind>("OVERTIME");
    const [amount, setAmount] = useState("");
    const [hours, setHours] = useState("");
    const [reason, setReason] = useState("");
    const [tried, setTried] = useState(false);
    const draft = { kind, amount: Number(amount), hours: Number(hours) || null, reason, month };
    const { errors, warnings } = payAdjustmentProblems(draft, row.monthlySalary);
    const add = async () => {
        setTried(true);
        if (Object.keys(errors).length) return;
        const ok = await run(() => peopleService.addPayAdjustment({ employeeId: row.employeeId, ...draft }), showToast, "Added");
        if (ok) { setAmount(""); setHours(""); setReason(""); setTried(false); onChanged(); }
    };
    const remove = async (id: string) => { if (await run(() => peopleService.removePayAdjustment(id), showToast, "Removed")) onChanged(); };
    return (
        <Modal title={`Pay adjustments: ${row.name}, ${month}`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Done</Btn><Btn onClick={add} disabled={busy}>Add</Btn></>}>
            <div className="space-y-3">
                {row.adjustments?.length ? (
                    <ul className="divide-y rounded-lg border text-sm">
                        {row.adjustments.map((a) => (
                            <li key={a.id} className="flex items-start justify-between gap-2 px-3 py-2">
                                <div><div className="font-medium">{PAY_ADJUSTMENT_LABEL[a.kind]} · {money(a.amount)}{a.hours ? ` · ${a.hours} h` : ""}</div><div className="text-xs text-[#6b7280]">{a.reason} · approved by {a.approvedByName ?? "—"}</div></div>
                                <Btn small kind="ghost" onClick={() => remove(a.id)} disabled={busy}>Remove</Btn>
                            </li>
                        ))}
                    </ul>
                ) : <p className="text-sm text-[#6b7280]">Nothing added for this month.</p>}
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Type" error={tried ? errors.kind : undefined}><Select value={kind} onChange={(e) => setKind(e.target.value as PayAdjustmentKind)}>{(Object.keys(PAY_ADJUSTMENT_LABEL) as PayAdjustmentKind[]).map((k) => <option key={k} value={k}>{PAY_ADJUSTMENT_LABEL[k]}</option>)}</Select></Field>
                    <Field label="Amount (GHS)" error={tried ? errors.amount : undefined}><Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
                    {kind === "OVERTIME" && <Field label="Hours" error={tried ? errors.hours : undefined}><Input type="number" min={0} step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} /></Field>}
                </div>
                <Field label="Reason and approval" error={tried ? errors.reason : undefined} hint={kind === "DEDUCTION" ? "Deductions need written authority: a signed agreement, policy or court order." : "What it's for, and who approved it."}><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                {warnings.map((w) => <p key={w} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{w}</p>)}
            </div>
        </Modal>
    );
};
