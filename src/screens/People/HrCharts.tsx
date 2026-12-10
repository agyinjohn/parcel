/**
 * Charts for the HR dashboard. Colours: status colours for attendance and training (with a legend,
 * so meaning is never colour alone), one blue for single-series counts.
 */
import type { ComponentType, ReactNode } from "react";
import * as Recharts from "recharts";
import { LEAVE_TYPE_LABEL, ROLE_LABEL, EMPLOYEE_STATUS_LABEL, type EmployeeStatus, type StaffRole } from "../../utils/peopleRules";
import type { PeopleOverview } from "../../services/peopleService";

// recharts ships its own React 19 type package, which clashes with the app's React 18 types; the runtime is fine.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } = Recharts as unknown as Record<string, ComponentType<any>>;

type Charts = NonNullable<PeopleOverview["charts"]>;

const C = {
    good: "#0aac23", warning: "#fbb315", critical: "#dc3c3d", blue: "#257de0", grey: "#cbd0d6",
    grid: "#eef0f2", axis: "#6b7280", ink: "#1f2937",
};
const AXIS = { fontSize: 11, fill: C.axis };
const BAR_END: [number, number, number, number] = [4, 4, 0, 0];
const BAR_END_H: [number, number, number, number] = [0, 4, 4, 0];

const SKILL_SHORT: Record<string, string> = {
    parcel_custody: "Parcel custody", pod: "POD", cash_collection: "Cash collection", safe_riding: "Safe riding", rider_app: "Rider app",
    intake: "Intake", counter_cash: "Counter cash", customer_service: "Customer service", data_privacy: "Data & privacy", call_handling: "Call handling",
    dispatch: "Dispatch", reconciliation: "Reconciliation", fleet_control: "Fleet control", people_mgmt: "Managing people",
};
const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const longDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** A legend entry: swatch + text in ink (never coloured text). */
export const Legend = ({ items }: { items: { label: string; color: string }[] }) => (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#4b5563]">
        {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />{i.label}</li>)}
    </ul>
);

type TipRow = { label: string; value: ReactNode; color?: string };
const TipBox = ({ title, rows }: { title: ReactNode; rows: TipRow[] }) => (
    <div className="min-w-[150px] rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs shadow-lg">
        <div className="mb-1 font-semibold text-neutral-800">{title}</div>
        {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-4 py-0.5 text-[#4b5563]">
                <span className="flex items-center gap-1.5">{r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} />}{r.label}</span>
                <span className="font-medium tabular-nums text-neutral-900">{r.value}</span>
            </div>
        ))}
    </div>
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TipProps = { active?: boolean; payload?: any[] };

const Empty = ({ children }: { children: ReactNode }) => <div className="flex h-full items-center justify-center px-4 text-center text-sm text-[#6b7280]">{children}</div>;

// ── Attendance by day (stacked) ──────────────────────────────────
const ATT = [
    { key: "onTime", label: "On time", color: C.good },
    { key: "late", label: "Late", color: C.warning },
    { key: "absent", label: "Absent", color: C.critical },
    { key: "onLeave", label: "On leave", color: C.blue },
] as const;

export const AttendanceChart = ({ data }: { data: Charts["attendanceByDay"] }) => (
    <div className="space-y-2 px-4 py-3">
        <Legend items={ATT.map((a) => ({ label: a.label, color: a.color }))} />
        <div className="h-64">
            {data.length === 0 ? <Empty>No attendance recorded in the last 30 days.</Empty> : (
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barCategoryGap="18%">
                        <CartesianGrid vertical={false} stroke={C.grid} />
                        <XAxis dataKey="date" tickFormatter={shortDay} tick={AXIS} tickLine={false} axisLine={{ stroke: C.grid }} interval="preserveStartEnd" minTickGap={18} />
                        <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} width={44} />
                        <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }: TipProps) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload as Charts["attendanceByDay"][number];
                            const total = d.onTime + d.late + d.absent + d.onLeave;
                            const due = d.onTime + d.late + d.absent;
                            return <TipBox title={longDay(d.date)} rows={[
                                ...ATT.map((a) => ({ label: a.label, value: d[a.key], color: a.color })),
                                { label: "Attendance", value: due ? `${Math.round(((d.onTime + d.late) / due) * 100)}%` : "—" },
                                { label: "Rostered", value: total },
                            ]} />;
                        }} />
                        {ATT.map((a, i) => (
                            <Bar key={a.key} dataKey={a.key} name={a.label} stackId="a" fill={a.color} stroke="#fff" strokeWidth={1} maxBarSize={22}
                                radius={i === ATT.length - 1 ? BAR_END : 0} isAnimationActive={false} />
                        ))}
                    </BarChart>
                </ResponsiveContainer>
            )}
        </div>
    </div>
);

// ── Training by skill (horizontal stacked) ───────────────────────
const TRN = [
    { key: "signedOff", label: "Signed off", color: C.good },
    { key: "refresherDue", label: "Refresher due", color: C.warning },
    { key: "inProgress", label: "In training", color: C.blue },
    { key: "notStarted", label: "Not started", color: C.grey },
] as const;

export const TrainingChart = ({ data }: { data: Charts["trainingBySkill"] }) => {
    const rows = data.map((d) => ({ ...d, name: SKILL_SHORT[d.competency] ?? d.competency })).sort((a, b) => {
        const ra = a.signedOff / Math.max(1, a.signedOff + a.inProgress + a.refresherDue + a.notStarted);
        const rb = b.signedOff / Math.max(1, b.signedOff + b.inProgress + b.refresherDue + b.notStarted);
        return ra - rb;
    });
    return (
        <div className="space-y-2 px-4 py-3">
            <Legend items={TRN.map((a) => ({ label: a.label, color: a.color }))} />
            <div style={{ height: Math.max(120, rows.length * 30 + 30) }}>
                {rows.length === 0 ? <Empty>No one working needs a skill yet.</Empty> : (
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
                            <CartesianGrid horizontal={false} stroke={C.grid} />
                            <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                            <YAxis type="category" dataKey="name" tick={{ ...AXIS, fill: C.ink }} tickLine={false} axisLine={false} width={128} />
                            <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }: TipProps) => {
                                if (!active || !payload?.length) return null;
                                const d = payload[0].payload as (typeof rows)[number];
                                const n = d.signedOff + d.inProgress + d.refresherDue + d.notStarted;
                                return <TipBox title={d.name} rows={[
                                    ...TRN.map((a) => ({ label: a.label, value: d[a.key], color: a.color })),
                                    { label: "Signed off", value: n ? `${Math.round((d.signedOff / n) * 100)}% of ${n}` : "—" },
                                ]} />;
                            }} />
                            {TRN.map((a, i) => (
                                <Bar key={a.key} dataKey={a.key} name={a.label} stackId="t" fill={a.color} stroke="#fff" strokeWidth={1} maxBarSize={18}
                                    radius={i === TRN.length - 1 ? BAR_END_H : 0} isAnimationActive={false} />
                            ))}
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>
        </div>
    );
};

// ── Single-series horizontal bars (counts) ───────────────────────
export const CountBars = ({ rows, unit = "", empty, onPick }: { rows: { name: string; value: number; key?: string }[]; unit?: string; empty: string; onPick?: (key: string) => void }) => {
    const shown = rows.filter((r) => r.value > 0);
    return (
        <div className="px-4 py-3" style={{ height: Math.max(110, shown.length * 32 + 16) }}>
            {shown.length === 0 ? <Empty>{empty}</Empty> : (
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={shown} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }} barCategoryGap="24%">
                        <XAxis type="number" hide allowDecimals={false} domain={[0, "dataMax"]} />
                        <YAxis type="category" dataKey="name" tick={{ ...AXIS, fill: C.ink }} tickLine={false} axisLine={false} width={128} />
                        <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }: TipProps) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload as (typeof shown)[number];
                            return <TipBox title={d.name} rows={[{ label: unit ? unit[0].toUpperCase() + unit.slice(1) : "Count", value: d.value, color: C.blue }]} />;
                        }} />
                        <Bar dataKey="value" fill={C.blue} radius={BAR_END_H} maxBarSize={18} isAnimationActive={false}
                            cursor={onPick ? "pointer" : undefined} onClick={onPick ? (d: { payload?: { key?: string } }) => d.payload?.key && onPick(d.payload.key) : undefined}>
                            <LabelList dataKey="value" position="right" style={{ fontSize: 11, fill: C.ink, fontWeight: 600 }} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            )}
        </div>
    );
};

export const roleRows = (byRole: PeopleOverview["byRole"]) =>
    (Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => ({ key: r, name: ROLE_LABEL[r], value: byRole[r] ?? 0 }));
export const statusRows = (byStatus: PeopleOverview["byStatus"]) =>
    (Object.keys(EMPLOYEE_STATUS_LABEL) as EmployeeStatus[]).filter((s) => s !== "SEPARATED").map((s) => ({ key: s, name: EMPLOYEE_STATUS_LABEL[s], value: byStatus[s] ?? 0 }));
export const leaveRows = (leave: Charts["leaveByType"]) => leave.map((l) => ({ key: l.type, name: LEAVE_TYPE_LABEL[l.type], value: l.days }));

// ── Review bands (ordinal, vertical) ─────────────────────────────
export const ReviewBandsChart = ({ data }: { data: Charts["reviewBands"] }) => {
    const total = data.reduce((t, d) => t + d.count, 0);
    return (
        <div className="h-52 px-4 py-3">
            {total === 0 ? <Empty>No final reviews yet.</Empty> : (
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 18, right: 4, left: -24, bottom: 0 }} barCategoryGap="28%">
                        <CartesianGrid vertical={false} stroke={C.grid} />
                        <XAxis dataKey="band" tick={AXIS} tickLine={false} axisLine={{ stroke: C.grid }} interval={0}
                            tickFormatter={(b: string) => (b === "Needs improvement" ? "Needs impr." : b === "Unsatisfactory" ? "Unsatisf." : b)} />
                        <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                        <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }: TipProps) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload as Charts["reviewBands"][number];
                            const range = { Unsatisfactory: "below 55", "Needs improvement": "55–69", Good: "70–84", Excellent: "85 and above" }[d.band];
                            return <TipBox title={`${d.band} (${range})`} rows={[{ label: "People", value: d.count, color: C.blue }, { label: "Share", value: `${Math.round((d.count / total) * 100)}%` }]} />;
                        }} />
                        <Bar dataKey="count" fill={C.blue} radius={BAR_END} maxBarSize={40} isAnimationActive={false}>
                            <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: C.ink, fontWeight: 600 }} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            )}
        </div>
    );
};
