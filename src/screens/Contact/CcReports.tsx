/** Contact centre reports over a period: reach, handle time, first-contact resolution, recovered deliveries, deadlines, satisfaction, QA. */
import { useState } from "react";
import { Download } from "lucide-react";
import contactService from "../../services/contactService";
import { DAY_MS, TICKET_CATEGORY_LABEL, dispositionDef } from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Input, Loading, Stat, Table, fromDateInput, toDateInput, useLoad } from "../Fleet/fleetUi";
import { downloadCsv, pct } from "../People/peopleUi";
import { useCc } from "./CcHub";
import { Bar, secs } from "./ccUi";

const startOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export const CcReports = () => {
    const { officeId, isAgent } = useCc();
    const [from, setFrom] = useState(startOf(Date.now() - 6 * DAY_MS));
    const [to, setTo] = useState(startOf(Date.now()) + DAY_MS - 1);
    const r = useLoad(() => contactService.reports({ from, to, officeId }), [from, to, officeId]);
    const preset = (days: number) => { setFrom(startOf(Date.now() - (days - 1) * DAY_MS)); setTo(startOf(Date.now()) + DAY_MS - 1); };
    const d = r.data;
    const exportCsv = () => d && downloadCsv(`contact-centre-${toDateInput(from)}-${toDateInput(to)}.csv`, [
        ["Agent", "Calls", "Reached", "Reach rate", "Avg call (s)", "First-contact resolution", "Failed deliveries recovered", "Satisfaction", "QA average", "QA reviews"],
        ...d.agents.map((a) => [a.name, a.calls, a.reached, pct(a.reachRate), a.avgHandleSec, pct(a.firstContactResolution), `${a.failedRecovered}/${a.failedTotal}`, a.csatAvg?.toFixed(1) ?? "", a.qaAvg?.toFixed(0) ?? "", a.qaCount]),
    ]);
    const maxDay = Math.max(1, ...(d?.days.map((x) => x.calls) ?? [1]));
    const maxDisp = Math.max(1, ...(d?.dispositions.map((x) => x.count) ?? [1]));

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
                {[[1, "Today"], [7, "7 days"], [30, "30 days"]].map(([n, l]) => <Btn key={n} small kind="outline" onClick={() => preset(n as number)}>{l}</Btn>)}
                <Input type="date" aria-label="From" value={toDateInput(from)} onChange={(e) => { const v = fromDateInput(e.target.value); if (v) setFrom(v); }} className="!mt-0 w-auto" />
                <Input type="date" aria-label="To" value={toDateInput(to)} onChange={(e) => { const v = fromDateInput(e.target.value); if (v) setTo(v + DAY_MS - 1); }} className="!mt-0 w-auto" />
                {!isAgent && <Btn small kind="outline" className="ml-auto" onClick={exportCsv} disabled={!d}><Download className="h-4 w-4" />CSV</Btn>}
            </div>
            {r.loading && !d ? <Loading /> : r.error ? <ErrorNote message={r.error} onRetry={r.reload} /> : d && (
                <>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        <Stat label="Calls" value={d.total.calls} hint={`${d.total.contacts - d.total.calls} messages`} />
                        <Stat label="Reach rate" value={pct(d.total.reachRate)} hint={`${d.total.reached} reached`} />
                        <Stat label="Average call" value={secs(d.total.avgHandleSec)} />
                        <Stat label="Sorted on first contact" value={pct(d.total.firstContactResolution)} hint="Reached work finished on the first call" />
                        <Stat label="Failed deliveries recovered" value={d.total.failedTotal ? `${d.total.failedRecovered}/${d.total.failedTotal}` : "—"} hint="New date, pickup or address agreed" tone={d.total.failedTotal && d.total.failedRecovered / d.total.failedTotal >= 0.6 ? "green" : undefined} />
                        <Stat label="Complaints on time" value={d.sla.resolved ? pct(d.sla.met / d.sla.resolved) : "—"} hint={`${d.sla.met}/${d.sla.resolved} resolved in time`} />
                        <Stat label="Responded in time" value={d.sla.firstResponseTotal ? pct(d.sla.firstResponseMet / d.sla.firstResponseTotal) : "—"} />
                        <Stat label="Satisfaction" value={d.total.csatAvg != null ? `${d.total.csatAvg.toFixed(1)}/5` : "—"} hint={`${d.total.csatCount} replies · QA ${d.total.qaAvg != null ? Math.round(d.total.qaAvg) : "—"}`} />
                    </div>
                    <Card title={isAgent ? "My numbers" : "Agents"}>
                        {!d.agents.length ? <Empty>No agents in this period.</Empty> : (
                            <Table head={["Agent", "Calls", "Reach", "Avg call", "First contact", "Recovered", "Satisfaction", "QA"]}>
                                {d.agents.map((a) => (
                                    <tr key={a.agentId}>
                                        <td className="px-3 py-2 font-medium">{a.name}</td>
                                        <td className="px-3 py-2">{a.calls}</td>
                                        <td className="px-3 py-2">{pct(a.reachRate)}</td>
                                        <td className="px-3 py-2">{secs(a.avgHandleSec)}</td>
                                        <td className="px-3 py-2">{pct(a.firstContactResolution)}</td>
                                        <td className="px-3 py-2">{a.failedTotal ? `${a.failedRecovered}/${a.failedTotal}` : "—"}</td>
                                        <td className="px-3 py-2">{a.csatAvg != null ? `${a.csatAvg.toFixed(1)} (${a.csatCount})` : "—"}</td>
                                        <td className="px-3 py-2">{a.qaAvg != null ? `${Math.round(a.qaAvg)} (${a.qaCount})` : "—"}</td>
                                    </tr>
                                ))}
                            </Table>
                        )}
                    </Card>
                    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                        <Card title="Calls by day">
                            <ul className="space-y-1.5 px-4 py-3">
                                {d.days.map((x) => (
                                    <li key={x.date} className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-2 text-xs">
                                        <span className="text-[#6b7280]">{new Date(`${x.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" })}</span>
                                        <Bar value={x.calls} max={maxDay} />
                                        <span className="text-right">{x.calls} · {x.reached} reached</span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                        <Card title="Outcomes">
                            {!d.dispositions.length ? <Empty>No calls.</Empty> : (
                                <ul className="space-y-1.5 px-4 py-3">
                                    {d.dispositions.map((x) => (
                                        <li key={x.code} className="grid grid-cols-[12rem_1fr_2.5rem] items-center gap-2 text-xs">
                                            <span className="truncate">{dispositionDef(x.code).label}</span>
                                            <Bar value={x.count} max={maxDisp} tone={dispositionDef(x.code).reached ? "green" : "gray"} />
                                            <span className="text-right font-medium">{x.count}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </Card>
                    </div>
                    <Card title="Complaints by type">
                        {!d.ticketCategories.length ? <Empty>No complaints in this period.</Empty> : (
                            <Table head={["Type", "Opened", "Resolved", "Resolved on time"]}>
                                {d.ticketCategories.map((c) => (
                                    <tr key={c.category}><td className="px-3 py-2">{TICKET_CATEGORY_LABEL[c.category]}</td><td className="px-3 py-2">{c.opened}</td><td className="px-3 py-2">{c.resolved}</td><td className="px-3 py-2">{c.resolved ? pct(c.slaMet / c.resolved) : "—"}</td></tr>
                                ))}
                            </Table>
                        )}
                    </Card>
                </>
            )}
        </div>
    );
};
