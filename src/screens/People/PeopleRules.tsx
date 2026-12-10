/**
 * The HR rules the client decides (HQ edits; managers see them): training policy, pass mark, leave, lateness,
 * and the role scorecards (weights must total 100; a change makes a new version).
 */
import { useEffect, useState } from "react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import { ROLE_LABEL, scorecardProblems, type PeopleSettings, type Scorecard } from "../../utils/peopleRules";
import { Btn, Card, Check, Field, Input, Select, TextArea, day, useSubmit } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";

export const PeopleRules = () => {
    const { settings, reloadSettings, isAdmin } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [s, setS] = useState<PeopleSettings>(settings);
    useEffect(() => setS(settings), [settings]);
    const set = (p: Partial<PeopleSettings>) => setS((x) => ({ ...x, ...p }));
    const issues = s.scorecards.flatMap((c) => scorecardProblems(c).map((p) => `${ROLE_LABEL[c.role]}: ${p}`));
    const dirty = JSON.stringify(s) !== JSON.stringify(settings);
    const save = async () => {
        const ok = await run(() => peopleService.saveSettings(s), showToast, "Rules saved");
        if (ok) reloadSettings();
    };
    const ro = !isAdmin;
    const setCard = (role: string, f: (c: Scorecard) => Scorecard) => set({ scorecards: s.scorecards.map((c) => (c.role === role ? f(c) : c)) });

    return (
        <div className="space-y-4">
            {ro && <p className="rounded-lg bg-gray-50 px-4 py-2 text-sm text-[#6b7280]">These are set by HQ. Ask HQ if something doesn't fit your station.</p>}
            <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Training">
                    <div className="space-y-3 px-4 py-3">
                        <Field label="Untrained staff and controlled work" hint="Controlled work: taking parcels, collecting cash, riding, cash-up, dispatch.">
                            <Select disabled={ro} value={s.trainingPolicy} onChange={(e) => set({ trainingPolicy: e.target.value as PeopleSettings["trainingPolicy"] })}>
                                <option value="BLOCK">Block it until signed off (SOP: “no independent work”)</option>
                                <option value="WARN">Warn the manager and ask for a reason</option>
                            </Select>
                        </Field>
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Assessment pass mark (%)"><Input disabled={ro} type="number" min={50} max={100} value={s.trainingPassMark} onChange={(e) => set({ trainingPassMark: Number(e.target.value) })} /></Field>
                            <Field label="Refresher every (months)"><Input disabled={ro} type="number" min={1} max={36} value={s.refresherMonths} onChange={(e) => set({ refresherMonths: Number(e.target.value) })} /></Field>
                        </div>
                        <Field label="Probation (months)"><Input disabled={ro} type="number" min={1} max={6} value={s.probationMonths} onChange={(e) => set({ probationMonths: Number(e.target.value) })} /></Field>
                    </div>
                </Card>
                <Card title="Attendance and leave">
                    <div className="space-y-3 px-4 py-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Default shift start"><Input disabled={ro} type="time" value={s.defaultShiftStart} onChange={(e) => set({ defaultShiftStart: e.target.value })} /></Field>
                            <Field label="Late after (minutes)"><Input disabled={ro} type="number" min={0} max={60} value={s.lateGraceMinutes} onChange={(e) => set({ lateGraceMinutes: Number(e.target.value) })} /></Field>
                            <Field label="Annual leave (working days)"><Input disabled={ro} type="number" min={0} max={40} value={s.annualLeaveDays} onChange={(e) => set({ annualLeaveDays: Number(e.target.value) })} /></Field>
                            <Field label="Carry over up to (days)"><Input disabled={ro} type="number" min={0} max={20} value={s.maxCarryOverDays} onChange={(e) => set({ maxCarryOverDays: Number(e.target.value) })} /></Field>
                            <Field label="Annual leave notice (days)"><Input disabled={ro} type="number" min={0} max={60} value={s.leaveNoticeDays} onChange={(e) => set({ leaveNoticeDays: Number(e.target.value) })} /></Field>
                            <Field label="Recognition from score"><Input disabled={ro} type="number" min={50} max={100} value={s.recognitionMinScore} onChange={(e) => set({ recognitionMinScore: Number(e.target.value) })} /></Field>
                            <Field label="Flag after unexplained absences (30 days)"><Input disabled={ro} type="number" min={1} max={10} value={s.absenceAlertCount} onChange={(e) => set({ absenceAlertCount: Number(e.target.value) })} /></Field>
                            <Field label="Flag after late arrivals (30 days)"><Input disabled={ro} type="number" min={1} max={15} value={s.lateAlertCount} onChange={(e) => set({ lateAlertCount: Number(e.target.value) })} /></Field>
                            <Field label="Keep leavers' files (years)" hint="Counted from the final day; then the file is disposed of securely."><Input disabled={ro} type="number" min={1} max={20} value={s.recordRetentionYears} onChange={(e) => set({ recordRetentionYears: Number(e.target.value) })} /></Field>
                        </div>
                        {ro ? <p className="text-sm">{s.workSaturday ? "Saturdays are working days." : "Saturdays are days off."}</p> : <Check checked={s.workSaturday} onChange={(v) => set({ workSaturday: v })}>Saturdays are working days (counted in leave)</Check>}
                        <Field label="Public holidays" hint="One date per line (yyyy-mm-dd). Not counted as leave days.">
                            <TextArea disabled={ro} rows={4} value={s.publicHolidays.join("\n")} onChange={(e) => set({ publicHolidays: e.target.value.split(/\s+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) })} />
                        </Field>
                    </div>
                </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                {s.scorecards.map((c) => {
                    const total = c.dimensions.reduce((t, d) => t + (Number(d.weight) || 0), 0);
                    return (
                        <Card key={c.role} title={<span>{ROLE_LABEL[c.role]} scorecard <span className="text-xs font-normal text-[#6b7280]">v{c.version}{c.approvedAt && ` · ${day(c.approvedAt)}`}</span>{c.proposed && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800">Proposed: not in the SOP, confirm</span>}</span>}>
                            <table className="min-w-full text-sm">
                                <tbody className="divide-y divide-[#f1f2f4]">
                                    {c.dimensions.map((d, i) => (
                                        <tr key={d.key}>
                                            <td className="px-4 py-1.5">{ro ? d.label : <Input value={d.label} onChange={(e) => setCard(c.role, (x) => ({ ...x, dimensions: x.dimensions.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) }))} className="!mt-0" aria-label="Dimension" />}<div className="text-[11px] text-[#6b7280]">{d.source}</div></td>
                                            <td className="w-20 px-4 py-1.5">{ro ? d.weight : <Input type="number" min={0} max={100} value={d.weight} onChange={(e) => setCard(c.role, (x) => ({ ...x, dimensions: x.dimensions.map((y, j) => (j === i ? { ...y, weight: Number(e.target.value) } : y)) }))} className="!mt-0" aria-label={`Weight for ${d.label}`} />}</td>
                                        </tr>
                                    ))}
                                    <tr><td className="px-4 py-1.5 text-right font-medium">Total</td><td className={`px-4 py-1.5 font-semibold ${total === 100 ? "text-emerald-700" : "text-red-600"}`}>{total}</td></tr>
                                </tbody>
                            </table>
                        </Card>
                    );
                })}
            </div>
            {!ro && (
                <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t bg-white/95 px-4 py-3">
                    {issues.length > 0 && <span className="text-xs text-red-600">{issues[0]}{issues.length > 1 && ` (+${issues.length - 1} more)`}</span>}
                    <span className="text-xs text-[#6b7280]">Changing weights makes a new scorecard version; finished reviews keep theirs.</span>
                    <Btn kind="outline" onClick={() => setS(settings)} disabled={!dirty || busy}>Undo</Btn>
                    <Btn onClick={save} disabled={!dirty || busy || issues.length > 0}>Save rules</Btn>
                </div>
            )}
        </div>
    );
};
