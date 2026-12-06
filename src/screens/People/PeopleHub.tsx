/**
 * People, HR & training (SOP Volume 9) for branch managers (own station) and admins / HQ (all stations).
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeftRight, CalendarDays, ClipboardCheck, FileText, Gauge, GraduationCap, Scale, Settings2, Star, Users, Wallet } from "lucide-react";
import { useStation } from "../../contexts/StationContext";
import { useLocation as useLocations } from "../../contexts/LocationContext";
import peopleService, { peopleScopeOf, type Employee, type PeopleScope } from "../../services/peopleService";
import { DEFAULT_PEOPLE_SETTINGS, type PeopleSettings } from "../../utils/peopleRules";
import { useLoad } from "../Fleet/fleetUi";
import { PeopleOverview } from "./PeopleOverview";
import { PeopleToday } from "./PeopleToday";
import { PeopleStaff } from "./PeopleStaff";
import { PeopleTraining } from "./PeopleTraining";
import { PeopleLeave } from "./PeopleLeave";
import { PeoplePerformance } from "./PeoplePerformance";
import { PeopleCases } from "./PeopleCases";
import { PeopleMoves } from "./PeopleMoves";
import { PeoplePayroll } from "./PeoplePayroll";
import { PeopleRules } from "./PeopleRules";
import { EmployeeFile } from "./EmployeeFile";

interface PeopleCtx {
    scope: PeopleScope;
    isAdmin: boolean;
    officeId?: string;
    settings: PeopleSettings;
    reloadSettings: () => void;
    staff: Employee[];
    reloadStaff: () => void;
    stations: { id: string; name: string }[];
    go: (tab: string, extra?: Record<string, string>) => void;
    /** Opens someone's personnel file over the current tab. */
    openFile: (employeeId: string, section?: string) => void;
}
const Ctx = createContext<PeopleCtx | null>(null);
export const usePeople = () => {
    const c = useContext(Ctx);
    if (!c) throw new Error("usePeople outside PeopleHub");
    return c;
};

const TABS: { key: string; label: string; icon: ReactNode; adminOnly?: boolean }[] = [
    { key: "overview", label: "Overview", icon: <Gauge className="h-4 w-4" /> },
    { key: "today", label: "Attendance", icon: <ClipboardCheck className="h-4 w-4" /> },
    { key: "staff", label: "Staff", icon: <Users className="h-4 w-4" /> },
    { key: "training", label: "Training", icon: <GraduationCap className="h-4 w-4" /> },
    { key: "leave", label: "Leave", icon: <CalendarDays className="h-4 w-4" /> },
    { key: "performance", label: "Performance", icon: <Star className="h-4 w-4" /> },
    { key: "cases", label: "Cases", icon: <Scale className="h-4 w-4" /> },
    { key: "moves", label: "Moves & exits", icon: <ArrowLeftRight className="h-4 w-4" /> },
    { key: "payroll", label: "Payroll input", icon: <Wallet className="h-4 w-4" />, adminOnly: true },
    { key: "rules", label: "Rules", icon: <Settings2 className="h-4 w-4" /> },
];

export const PeopleHub = () => {
    const { userRole } = useStation();
    const { stations } = useLocations();
    const scope = peopleScopeOf(userRole);
    const isAdmin = scope === "admin";
    const [params, setParams] = useSearchParams();
    const tabs = TABS.filter((t) => !t.adminOnly || isAdmin);
    const tab = tabs.some((t) => t.key === params.get("tab")) ? params.get("tab")! : "overview";
    const officeId = isAdmin ? params.get("office") || undefined : undefined;
    const fileId = params.get("file");
    const [fileSection, setFileSection] = useState<string | undefined>();

    const settings = useLoad(() => peopleService.getSettings(), []);
    const staff = useLoad(() => peopleService.listEmployees({ officeId }), [officeId]);

    const go = (t: string, extra: Record<string, string> = {}) => {
        const next = new URLSearchParams();
        next.set("tab", t);
        if (officeId) next.set("office", officeId);
        Object.entries(extra).forEach(([k, v]) => next.set(k, v));
        setParams(next);
    };
    const openFile = (employeeId: string, section?: string) => {
        setFileSection(section);
        const n = new URLSearchParams(params);
        n.set("file", employeeId);
        setParams(n);
    };
    const closeFile = () => {
        const n = new URLSearchParams(params);
        n.delete("file");
        setParams(n);
        staff.reload();
    };

    const value = useMemo<PeopleCtx>(() => ({
        scope, isAdmin, officeId,
        settings: settings.data ?? DEFAULT_PEOPLE_SETTINGS, reloadSettings: settings.reload,
        staff: staff.data ?? [], reloadStaff: staff.reload,
        stations: (stations ?? []).map((s: any) => ({ id: s.id, name: s.name })),
        go, openFile,
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [scope, isAdmin, officeId, settings.data, staff.data, stations, params]);

    return (
        <Ctx.Provider value={value}>
            <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="-mx-1 flex min-w-0 max-w-full basis-full gap-1 overflow-x-auto px-1 pb-1 lg:basis-0 lg:flex-1" role="tablist">
                        {tabs.map((t) => (
                            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => go(t.key)}
                                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${tab === t.key ? "bg-[#ea690c] text-white" : "bg-white text-neutral-700 ring-1 ring-[#e5e7eb] hover:bg-orange-50"}`}>
                                {t.icon}{t.label}
                            </button>
                        ))}
                    </div>
                    {isAdmin && (
                        <select aria-label="Station" value={officeId ?? ""} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set("office", e.target.value); else n.delete("office"); setParams(n); }}
                            className="h-9 w-full rounded-lg border border-[#d1d1d1] bg-white px-2 text-sm lg:w-auto">
                            <option value="">All stations</option>
                            {value.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    )}
                </div>
                {settings.error && settings.error.includes("aren't available") && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                        The People & HR features need the new backend endpoints (see the people backend spec). Until they're live, these pages can't load or save anything.
                    </div>
                )}
                {tab === "overview" && <PeopleOverview />}
                {tab === "today" && <PeopleToday />}
                {tab === "staff" && <PeopleStaff />}
                {tab === "training" && <PeopleTraining />}
                {tab === "leave" && <PeopleLeave />}
                {tab === "performance" && <PeoplePerformance />}
                {tab === "cases" && <PeopleCases />}
                {tab === "moves" && <PeopleMoves />}
                {tab === "payroll" && isAdmin && <PeoplePayroll />}
                {tab === "rules" && <PeopleRules />}
            </div>
            {fileId && <EmployeeFile employeeId={fileId} initialSection={fileSection} onClose={closeFile} />}
        </Ctx.Provider>
    );
};

export default PeopleHub;
