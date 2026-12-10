/**
 * The HR charts as a section for other dashboards (the admin dashboard). Loads the people overview for
 * the chosen station and links through to the HR Dashboard.
 */
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import peopleService from "../../services/peopleService";
import { Card, ErrorNote, Loading, Stat, useLoad } from "../Fleet/fleetUi";
import { AttendanceChart, CountBars, ReviewBandsChart, TrainingChart, leaveRows, roleRows, statusRows } from "./HrCharts";
import { pct } from "./peopleUi";

const Link = ({ onClick, children }: { onClick: () => void; children: string }) => (
    <button className="text-xs font-medium text-[#ea690c] hover:underline" onClick={onClick}>{children}</button>
);

export const HrChartsSection = ({ officeId }: { officeId?: string }) => {
    const navigate = useNavigate();
    const o = useLoad(() => peopleService.overview({ officeId }), [officeId]);
    const go = (section: string, extra: Record<string, string> = {}) => {
        const q = new URLSearchParams({ ...(officeId ? { office: officeId } : {}), ...extra }).toString();
        navigate(`/hr/${section}${q ? `?${q}` : ""}`);
    };
    const d = o.data;
    const ch = d?.charts;
    const trainedPct = d?.training.required ? d.training.authorised / d.training.required : null;

    return (
        <section className="space-y-4" aria-labelledby="hr-charts-title">
            <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                    <h2 id="hr-charts-title" className="text-lg font-bold text-neutral-800">People &amp; training</h2>
                    <p className="text-sm text-gray-500">Attendance and training over the last 30 days, staff, leave and reviews</p>
                </div>
                <button onClick={() => go("dashboard")} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">
                    Open HR Dashboard <ArrowRight className="h-4 w-4" />
                </button>
            </div>
            {o.loading && !d ? <Loading /> : o.error || !d ? <ErrorNote message={o.error ?? "Couldn't load the HR figures"} onRetry={o.reload} /> : (
                <>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        <Stat label="Staff" value={d.headcount} hint={`${d.exitsLast12Months} exit${d.exitsLast12Months === 1 ? "" : "s"} in 12 months`} />
                        <Stat label="Attendance (30 days)" value={pct(d.attendance30.attendanceRate)} hint={`${d.attendance30.absences} absences`} tone={(d.attendance30.attendanceRate ?? 1) < 0.9 ? "amber" : "green"} />
                        <Stat label="On time (30 days)" value={pct(d.attendance30.punctualityRate)} hint={`${d.attendance30.lates} late arrivals`} tone={(d.attendance30.punctualityRate ?? 1) < 0.85 ? "amber" : undefined} />
                        <Stat label="Training signed off" value={pct(trainedPct)} hint={`${d.training.authorised} of ${d.training.required} required`} tone={(trainedPct ?? 1) < 0.95 ? "amber" : "green"} />
                    </div>
                    <div className="grid gap-4 lg:grid-cols-2">
                        <Card title="Attendance, last 30 days" actions={<Link onClick={() => go("attendance")}>Open register</Link>}>
                            <AttendanceChart data={ch?.attendanceByDay ?? []} />
                        </Card>
                        <Card title="Training sign-off by skill" actions={<Link onClick={() => go("training")}>Open matrix</Link>}>
                            <TrainingChart data={ch?.trainingBySkill ?? []} />
                        </Card>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                        <Card title="Staff by role"><CountBars rows={roleRows(d.byRole)} unit="staff" empty="No staff yet." onPick={(r) => go("staff", { role: r })} /></Card>
                        <Card title="Staff by status"><CountBars rows={statusRows(d.byStatus)} unit="staff" empty="No staff yet." onPick={(s) => go("staff", { status: s })} /></Card>
                        <Card title="Leave taken by type, last 90 days" actions={<Link onClick={() => go("leave")}>Open</Link>}>
                            <CountBars rows={leaveRows(ch?.leaveByType ?? [])} unit="days" empty="No leave taken in the last 90 days." />
                        </Card>
                        <Card title="Latest review scores" actions={<Link onClick={() => go("performance")}>Open</Link>}>
                            <ReviewBandsChart data={ch?.reviewBands ?? []} />
                        </Card>
                    </div>
                </>
            )}
        </section>
    );
};
