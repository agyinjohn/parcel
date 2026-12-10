import { BookOpen, ClipboardCheck, Gauge, Headphones, MessageSquareText, Settings2, ShieldCheck, TicketCheck, type LucideIcon } from "lucide-react";

export type CcAudience = "all" | "supervisor";
/** The pages of the contact centre (/cc/<key>), in sidebar order. */
export const CC_SECTIONS: { key: string; label: string; title: string; description: string; icon: LucideIcon; group: string; audience: CcAudience }[] = [
    { key: "workspace", label: "Workspace", title: "Contact centre", description: "Your queue, the customer and the outcome of every call", icon: Headphones, group: "main", audience: "all" },
    { key: "tickets", label: "Complaints", title: "Complaints", description: "Tickets with deadlines, escalation and resolution", icon: TicketCheck, group: "main", audience: "all" },
    { key: "board", label: "Live board", title: "Live board", description: "Queues, deadlines and agents right now", icon: Gauge, group: "Supervision", audience: "all" },
    { key: "quality", label: "Quality", title: "Call quality", description: "Call reviews on the call-centre scorecard", icon: ShieldCheck, group: "Supervision", audience: "all" },
    { key: "reports", label: "Reports", title: "Contact centre reports", description: "Reach, resolution, deadlines and satisfaction", icon: ClipboardCheck, group: "Supervision", audience: "all" },
    { key: "knowledge", label: "Scripts & answers", title: "Scripts & answers", description: "What to say, and answers to common questions", icon: BookOpen, group: "Help", audience: "all" },
    { key: "templates", label: "Message templates", title: "Message templates", description: "SMS and WhatsApp messages with parcel details filled in", icon: MessageSquareText, group: "Help", audience: "all" },
    { key: "rules", label: "Rules", title: "Contact centre rules", description: "Calling hours, retries and complaint deadlines", icon: Settings2, group: "Settings", audience: "supervisor" },
];

export const AGENT_ROLES = ["CALLER", "CALLCENTER"];
export const SUPERVISOR_ROLES = ["MANAGER", "ADMIN", "SUPER_ADMIN", "SUPERADMIN"];
export const ccRoleOf = (role?: string | null) => {
    const r = (role ?? "").toUpperCase();
    return { isAgent: AGENT_ROLES.includes(r), isSupervisor: SUPERVISOR_ROLES.includes(r), isAdmin: ["ADMIN", "SUPER_ADMIN", "SUPERADMIN"].includes(r) };
};

/**
 * The new contact centre needs the backend in docs/CONTACT_CENTRE_BACKEND_SPEC.md. Until it's live, call-centre
 * staff keep landing on the existing call screens; set VITE_CONTACT_CENTRE=true (always on with sample data) to switch.
 */
export const CC_LIVE = import.meta.env.VITE_CONTACT_CENTRE === "true" || import.meta.env.VITE_USE_MOCK_API === "true";
