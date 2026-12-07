/** Contact centre rules: calling hours, retries, claims, reminders, complaint deadlines, satisfaction and QA. HQ edits; managers see them. */
import { useEffect, useState } from "react";
import { useToast } from "../../components/ui/toast";
import contactService from "../../services/contactService";
import { TICKET_PRIORITY_LABEL, settingsProblems, type CcSettings, type TicketPriority } from "../../utils/ccRules";
import { Btn, Card, Check, Field, Input, TextArea, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";

export const CcRules = () => {
    const { settings, reloadSettings, isAdmin } = useCc();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [s, setS] = useState<CcSettings>(settings);
    const [retries, setRetries] = useState(settings.retryMinutes.join(", "));
    useEffect(() => { setS(settings); setRetries(settings.retryMinutes.join(", ")); }, [settings]);
    const set = (p: Partial<CcSettings>) => setS((x) => ({ ...x, ...p }));
    const e = settingsProblems(s);
    const dirty = JSON.stringify(s) !== JSON.stringify(settings);
    const ro = !isAdmin;
    const num = (v: string) => Number(v);

    return (
        <div className="space-y-4">
            {ro && <p className="rounded-lg bg-gray-50 px-4 py-2 text-sm text-[#6b7280]">These are set by HQ.</p>}
            <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Calling">
                    <div className="space-y-3 px-4 py-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Calls from" error={e.callingHours}><Input disabled={ro} type="time" value={s.callingHours.start} onChange={(x) => set({ callingHours: { ...s.callingHours, start: x.target.value } })} /></Field>
                            <Field label="Until"><Input disabled={ro} type="time" value={s.callingHours.end} onChange={(x) => set({ callingHours: { ...s.callingHours, end: x.target.value } })} /></Field>
                        </div>
                        <Field label="Retry after a missed call (minutes, in order)" error={e.retryMinutes} hint="e.g. 30, 120, 1080 = three more tries: after 30 minutes, 2 hours and the next morning.">
                            <Input disabled={ro} value={retries} onChange={(x) => { setRetries(x.target.value); set({ retryMinutes: x.target.value.split(/[,\s]+/).filter(Boolean).map(Number) }); }} />
                        </Field>
                        {ro ? <p className="text-sm">{s.smsOnFirstMiss ? "An SMS is sent after the first missed call." : "No SMS after a missed call."}</p> : <Check checked={s.smsOnFirstMiss} onChange={(v) => set({ smsOnFirstMiss: v })}>Send an SMS after the first missed call</Check>}
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Agent keeps a call for (minutes)" hint="Then others can take it."><Input disabled={ro} type="number" min={5} max={120} value={s.claimMinutes} onChange={(x) => set({ claimMinutes: num(x.target.value) })} /></Field>
                            <Field label="Uncollected reminder after (days)"><Input disabled={ro} type="number" min={1} max={30} value={s.storageReminderDays} onChange={(x) => set({ storageReminderDays: num(x.target.value) })} /></Field>
                            <Field label="After-delivery calls (% of deliveries)" error={e.followUpSharePct} hint="Cash-on-delivery parcels always get one."><Input disabled={ro} type="number" min={0} max={100} value={s.followUpSharePct} onChange={(x) => set({ followUpSharePct: num(x.target.value) })} /></Field>
                            <Field label="QA reviews per agent each week"><Input disabled={ro} type="number" min={0} max={20} value={s.qaPerAgentWeekly} onChange={(x) => set({ qaPerAgentWeekly: num(x.target.value) })} /></Field>
                        </div>
                        <Field label="Recording notice" hint="Read at the start of recorded calls once a phone provider records them. Get legal advice under the Data Protection Act, 2012 (Act 843)."><TextArea disabled={ro} rows={2} value={s.recordingNotice} onChange={(x) => set({ recordingNotice: x.target.value })} /></Field>
                    </div>
                </Card>
                <Card title="Complaint deadlines">
                    <table className="min-w-full text-sm">
                        <thead><tr className="border-b bg-gray-50 text-left text-xs uppercase text-[#6b7280]"><th className="px-4 py-2">Priority</th><th className="px-4 py-2">First response (minutes)</th><th className="px-4 py-2">Resolve within (hours)</th></tr></thead>
                        <tbody className="divide-y">
                            {(Object.keys(TICKET_PRIORITY_LABEL) as TicketPriority[]).map((p) => (
                                <tr key={p}>
                                    <td className="px-4 py-1.5 font-medium">{TICKET_PRIORITY_LABEL[p]}</td>
                                    <td className="px-4 py-1.5"><Input disabled={ro} type="number" min={1} value={s.sla[p].firstResponseMinutes} onChange={(x) => set({ sla: { ...s.sla, [p]: { ...s.sla[p], firstResponseMinutes: num(x.target.value) } } })} className="!mt-0 w-24" aria-label={`${p} first response`} /></td>
                                    <td className="px-4 py-1.5"><Input disabled={ro} type="number" min={1} value={s.sla[p].resolveHours} onChange={(x) => set({ sla: { ...s.sla, [p]: { ...s.sla[p], resolveHours: num(x.target.value) } } })} className="!mt-0 w-24" aria-label={`${p} resolve`} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {e.sla && <p className="px-4 py-2 text-xs text-red-600">{e.sla}</p>}
                    <div className="px-4 py-3">{ro ? <p className="text-sm">{s.csatEnabled ? "Customers get a 1–5 satisfaction SMS when a complaint is resolved." : "No satisfaction SMS."}</p> : <Check checked={s.csatEnabled} onChange={(v) => set({ csatEnabled: v })}>Send a 1–5 satisfaction SMS when a complaint is resolved</Check>}</div>
                </Card>
            </div>
            {!ro && (
                <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t bg-white/95 px-4 py-3">
                    {Object.values(e)[0] && <span className="text-xs text-red-600">{Object.values(e)[0]}</span>}
                    <Btn kind="outline" onClick={() => { setS(settings); setRetries(settings.retryMinutes.join(", ")); }} disabled={!dirty || busy}>Undo</Btn>
                    <Btn onClick={async () => { if (await run(() => contactService.saveSettings(s), showToast, "Rules saved")) reloadSettings(); }} disabled={!dirty || busy || Object.keys(e).length > 0}>Save rules</Btn>
                </div>
            )}
        </div>
    );
};
