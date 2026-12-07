/**
 * Contact centre for parcel customers: outbound work queue, inbound calls, complaints with deadlines, supervision,
 * call quality and the scripts and messages agents use. Calls are made on the agent's own phone for now (tel: links);
 * a phone provider can be added later behind the same screens (see docs/CONTACT_CENTRE_BACKEND_SPEC.md).
 */
import { createContext, useContext, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { useStation } from "../../contexts/StationContext";
import { useLocation as useLocations } from "../../contexts/LocationContext";
import contactService, { type AgentRow } from "../../services/contactService";
import { DEFAULT_CC_SETTINGS, type CcSettings } from "../../utils/ccRules";
import { useLoad } from "../Fleet/fleetUi";
import { CC_SECTIONS, ccRoleOf } from "./ccSections";
import { CcWorkspace } from "./CcWorkspace";
import { CcTickets } from "./CcTickets";
import { CcBoard } from "./CcBoard";
import { CcQuality } from "./CcQuality";
import { CcReports } from "./CcReports";
import { CcKnowledge } from "./CcKnowledge";
import { CcTemplates } from "./CcTemplates";
import { CcRules } from "./CcRules";

interface CcCtx {
    isAgent: boolean;
    isSupervisor: boolean;
    isAdmin: boolean;
    /** Admin's station filter (managers are scoped by the server). */
    officeId?: string;
    myName: string;
    settings: CcSettings;
    reloadSettings: () => void;
    agents: AgentRow[];
    reloadAgents: () => void;
    /** This agent's own row, when the user is an agent. */
    me: AgentRow | null;
    stations: { id: string; name: string }[];
    go: (section: string, extra?: Record<string, string>) => void;
}
const Ctx = createContext<CcCtx | null>(null);
export const useCc = () => {
    const c = useContext(Ctx);
    if (!c) throw new Error("useCc outside CcHub");
    return c;
};

export const CcHub = () => {
    const { userRole, currentUser } = useStation();
    const { stations } = useLocations();
    const role = ccRoleOf(userRole);
    const [params, setParams] = useSearchParams();
    const navigate = useNavigate();
    const { section } = useParams();
    const tab = CC_SECTIONS.some((s) => s.key === section && (s.audience === "all" || role.isSupervisor)) ? section! : "workspace";
    const officeId = role.isAdmin ? params.get("office") || undefined : undefined;

    const settings = useLoad(() => contactService.getSettings(), []);
    const agents = useLoad(() => contactService.agents({ officeId }), [officeId]);
    const myName = currentUser?.name ?? "";

    const go = (s: string, extra: Record<string, string> = {}) => {
        const next = new URLSearchParams();
        if (officeId) next.set("office", officeId);
        Object.entries(extra).forEach(([k, v]) => next.set(k, v));
        navigate({ pathname: `/cc/${s}`, search: next.toString() ? `?${next}` : "" });
    };

    const value = useMemo<CcCtx>(() => ({
        ...role, officeId, myName,
        settings: settings.data ?? DEFAULT_CC_SETTINGS, reloadSettings: settings.reload,
        agents: agents.data ?? [], reloadAgents: agents.reload,
        me: role.isAgent ? (agents.data ?? []).find((a) => a.name === myName) ?? null : null,
        stations: (stations ?? []).map((s: any) => ({ id: s.id, name: s.name })),
        go,
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [role.isAgent, role.isSupervisor, role.isAdmin, officeId, myName, settings.data, agents.data, stations, params]);

    return (
        <Ctx.Provider value={value}>
            <div className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
                {role.isAdmin && (
                    <div className="flex justify-end">
                        <select aria-label="Station" value={officeId ?? ""} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set("office", e.target.value); else n.delete("office"); setParams(n); }}
                            className="h-9 w-full rounded-lg border border-[#d1d1d1] bg-white px-2 text-sm sm:w-64">
                            <option value="">All stations</option>
                            {value.stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </div>
                )}
                {settings.error && settings.error.includes("isn't available") && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                        The contact centre needs the new backend endpoints (see the contact centre backend spec). Until they're live, use the classic call screens.
                    </div>
                )}
                {tab === "workspace" && <CcWorkspace />}
                {tab === "tickets" && <CcTickets />}
                {tab === "board" && <CcBoard />}
                {tab === "quality" && <CcQuality />}
                {tab === "reports" && <CcReports />}
                {tab === "knowledge" && <CcKnowledge />}
                {tab === "templates" && <CcTemplates />}
                {tab === "rules" && role.isSupervisor && <CcRules />}
            </div>
        </Ctx.Provider>
    );
};

export default CcHub;
