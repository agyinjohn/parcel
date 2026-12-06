/**
 * People, HR & training (SOP Volume 9) for branch managers (own station) and admins / HQ (all stations).
 */
import { createContext, useContext, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { HR_SECTIONS } from "./hrSections";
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


export const PeopleHub = () => {
    const { userRole } = useStation();
    const { stations } = useLocations();
    const scope = peopleScopeOf(userRole);
    const isAdmin = scope === "admin";
    const [params, setParams] = useSearchParams();
    const navigate = useNavigate();
    const { section } = useParams();
    const tab = HR_SECTIONS.some((t) => t.key === section && (!t.adminOnly || isAdmin)) ? section! : "dashboard";
    const officeId = isAdmin ? params.get("office") || undefined : undefined;
    const fileId = params.get("file");
    const [fileSection, setFileSection] = useState<string | undefined>();

    const settings = useLoad(() => peopleService.getSettings(), []);
    const staff = useLoad(() => peopleService.listEmployees({ officeId }), [officeId]);

    const go = (t: string, extra: Record<string, string> = {}) => {
        const next = new URLSearchParams();
        if (officeId) next.set("office", officeId);
        Object.entries(extra).forEach(([k, v]) => next.set(k, v));
        navigate({ pathname: `/hr/${t}`, search: next.toString() ? `?${next}` : "" });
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
                {isAdmin && (
                    <div className="flex justify-end">
                        <select aria-label="Station" value={officeId ?? ""} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set("office", e.target.value); else n.delete("office"); setParams(n); }}
                            className="h-9 w-full rounded-lg border border-[#d1d1d1] bg-white px-2 text-sm sm:w-64">
                            <option value="">All stations</option>
                            {value.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </div>
                )}
                {settings.error && settings.error.includes("aren't available") && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                        The People & HR features need the new backend endpoints (see the people backend spec). Until they're live, these pages can't load or save anything.
                    </div>
                )}
                {tab === "dashboard" && <PeopleOverview />}
                {tab === "attendance" && <PeopleToday />}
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
