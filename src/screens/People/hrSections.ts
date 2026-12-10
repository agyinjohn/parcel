import { ArrowLeftRight, CalendarDays, ClipboardCheck, Gauge, GraduationCap, Scale, Settings2, Star, Users, Wallet, type LucideIcon } from "lucide-react";

/** The pages of the HR dashboard (/hr/<key>), in sidebar order. */
export const HR_SECTIONS: { key: string; label: string; title: string; description: string; icon: LucideIcon; group: string; adminOnly?: boolean }[] = [
    { key: "dashboard", label: "Dashboard", title: "HR Dashboard", description: "Attendance, training and what needs your attention today", icon: Gauge, group: "main" },
    { key: "attendance", label: "Attendance", title: "Attendance", description: "Who's in, late or absent; corrections with a reason", icon: ClipboardCheck, group: "Daily" },
    { key: "leave", label: "Leave", title: "Leave", description: "Requests, approvals and who's away", icon: CalendarDays, group: "Daily" },
    { key: "staff", label: "Staff", title: "Staff", description: "Personnel files, onboarding and critical roles", icon: Users, group: "People" },
    { key: "training", label: "Training", title: "Training", description: "Who can do what, sign-offs and sessions", icon: GraduationCap, group: "People" },
    { key: "performance", label: "Performance", title: "Performance", description: "Reviews on the role scorecards and recognition", icon: Star, group: "People" },
    { key: "cases", label: "Cases", title: "Cases", description: "Performance plans, discipline and concerns", icon: Scale, group: "People" },
    { key: "moves", label: "Moves & exits", title: "Moves & exits", description: "Transfers, promotions, acting and exits with clearance", icon: ArrowLeftRight, group: "People" },
    { key: "payroll", label: "Payroll input", title: "Payroll input", description: "Monthly input for payroll", icon: Wallet, group: "HQ", adminOnly: true },
    { key: "rules", label: "Rules", title: "HR rules", description: "Training policy, leave, lateness and scorecards", icon: Settings2, group: "Settings" },
];
