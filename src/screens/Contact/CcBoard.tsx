/** Live board: queue by kind, complaint deadlines, agents and today's numbers. Refreshes every 30 seconds. */
import { useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import contactService from "../../services/contactService";
import { AGENT_STATUS_LABEL, TASK_KIND_LABEL, TICKET_CATEGORY_LABEL, fmtDuration, type AgentStatus } from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Loading, Pill, Stat, Table, time, useLoad, type Tone } from "../Fleet/fleetUi";
import { pct } from "../People/peopleUi";
import { useCc } from "./CcHub";
import { Bar, KIND_TONE, secs } from "./ccUi";

const AGENT_TONE: Record<AgentStatus, Tone> = { AVAILABLE: "green", ON_CALL: "blue", WRAP_UP: "amber", BREAK: "orange", OFFLINE: "gray" };

export const CcBoard = () => {
    const { officeId, go } = useCc();
    const b = useLoad(() => contactService.board({ officeId }), [officeId]);
    useEffect(() => { const t = setInterval(() => b.reload(), 30_000); return () => clearInterval(t); }, [b.reload]);
    if (b.loading && !b.data) return <Loading />;
    if (b.error && !b.data) return <ErrorNote message={b.error} onRetry={b.reload} />;
    const d = b.data!;
    const now = Date.now();
    const maxHour = Math.max(1, ...d.hourly.map((h) => h.calls));
    const ready = d.queue.reduce((t, q) => t + q.workable, 0);
    const open = d.queue.reduce((t, q) => t + q.open, 0);
    const avail = d.agents.filter((a) => a.status === "AVAILABLE").length;

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-[#6b7280]">Updated {time(d.at)}<button onClick={b.reload} className="rounded p-1 hover:bg-gray-100" aria-label="Refresh"><RefreshCw className={`h-3.5 w-3.5 ${b.loading ? "animate-spin" : ""}`} /></button></div>
            {d.alerts.length > 0 && (
                <div className="space-y-1">{d.alerts.map((a) => <p key={a} className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"><AlertTriangle className="h-4 w-4 shrink-0" />{a}</p>)}</div>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                <Stat label="Ready to call" value={ready} hint={`${open} open in the queue`} />
                <Stat label="Agents available" value={`${avail} / ${d.agents.length}`} tone={avail ? undefined : "red"} />
                <Stat label="Calls today" value={d.today.calls} hint={`${d.today.reached} reached (${pct(d.today.reachRate)})`} />
                <Stat label="Average call" value={secs(d.today.avgHandleSec)} />
                <Stat label="Open complaints" value={d.tickets.open} hint={`${d.tickets.unassigned} unassigned`} />
                <Stat label="Past deadline" value={d.tickets.breached + d.tickets.responseOverdue} tone={d.tickets.breached + d.tickets.responseOverdue ? "red" : "green"} hint={`${d.tickets.atRisk} at risk`} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <Card title="Queue" actions={<Btn small kind="ghost" onClick={() => go("workspace")}>Open workspace</Btn>}>
                    <Table head={["Work", "Open", "Ready", "Late", "Oldest"]}>
                        {d.queue.filter((q) => q.open).map((q) => (
                            <tr key={q.kind}>
                                <td className="px-3 py-2"><Pill tone={KIND_TONE[q.kind]}>{TASK_KIND_LABEL[q.kind]}</Pill></td>
                                <td className="px-3 py-2 font-medium">{q.open}</td>
                                <td className="px-3 py-2">{q.workable}</td>
                                <td className={`px-3 py-2 ${q.overdue ? "font-semibold text-red-600" : ""}`}>{q.overdue}</td>
                                <td className="px-3 py-2 text-xs text-[#6b7280]">{q.oldestAt ? fmtDuration(now - q.oldestAt) : "—"}</td>
                            </tr>
                        ))}
                    </Table>
                    {!open && <Empty>Nothing in the queue.</Empty>}
                </Card>
                <Card title="Agents">
                    {!d.agents.length ? <Empty>No agents.</Empty> : (
                        <Table head={["Agent", "Status", "For", "Calls", "Reached", "Avg call"]}>
                            {d.agents.map((a) => (
                                <tr key={a.agentId}>
                                    <td className="px-3 py-2"><div className="font-medium">{a.name}</div>{a.currentCustomer && <div className="text-xs text-[#6b7280]">with {a.currentCustomer}</div>}</td>
                                    <td className="px-3 py-2"><Pill tone={AGENT_TONE[a.status]}>{AGENT_STATUS_LABEL[a.status]}</Pill></td>
                                    <td className={`px-3 py-2 text-xs ${a.status === "BREAK" && now - a.since > 30 * 60_000 ? "font-semibold text-red-600" : "text-[#6b7280]"}`}>{fmtDuration(now - a.since)}</td>
                                    <td className="px-3 py-2">{a.today.calls}</td>
                                    <td className="px-3 py-2">{a.today.reached}</td>
                                    <td className="px-3 py-2">{secs(a.today.avgHandleSec)}</td>
                                </tr>
                            ))}
                        </Table>
                    )}
                </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                <Card title="Calls by hour today">
                    <div className="flex h-40 gap-1.5 px-4 pb-2 pt-4" role="img" aria-label="Calls by hour">
                        {d.hourly.map((h) => (
                            <div key={h.hour} className="flex flex-1 flex-col items-center gap-1" title={`${h.hour}:00 · ${h.calls} calls, ${h.reached} reached`}>
                                <div className="relative w-full flex-1">
                                    <div className="absolute bottom-0 w-full rounded-t bg-orange-200" style={{ height: `${(h.calls / maxHour) * 100}%` }} />
                                    <div className="absolute bottom-0 w-full rounded-t bg-[#ea690c]" style={{ height: `${(h.reached / maxHour) * 100}%` }} />
                                </div>
                                <span className="text-[10px] text-[#6b7280]">{h.hour}</span>
                            </div>
                        ))}
                    </div>
                    <p className="px-4 pb-3 text-xs text-[#6b7280]"><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#ea690c]" />reached <span className="ml-3 mr-1 inline-block h-2 w-2 rounded-sm bg-orange-200" />not reached</p>
                </Card>
                <Card title="Open complaints by type" actions={<Btn small kind="ghost" onClick={() => go("tickets")}>Open complaints</Btn>}>
                    {!d.tickets.byCategory.length ? <Empty>No open complaints.</Empty> : (
                        <ul className="space-y-2 px-4 py-3">
                            {d.tickets.byCategory.map((c) => (
                                <li key={c.category} className="grid grid-cols-[10rem_1fr_2rem] items-center gap-2 text-sm">
                                    <span className="truncate">{TICKET_CATEGORY_LABEL[c.category]}</span>
                                    <Bar value={c.count} max={d.tickets.byCategory[0].count} />
                                    <span className="text-right font-medium">{c.count}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>
        </div>
    );
};
