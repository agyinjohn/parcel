/**
 * The HR dashboard: its own area (/hr/…) with its own sidebar, for branch managers (their station) and HQ.
 */
import React, { useState } from "react";
import { RouteSuspense } from "../components/RouteSuspense";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, LogOut, X } from "lucide-react";
import { Navbar } from "./Navbar";
import { UpdateNotificationPopup } from "../components/UpdateNotificationPopup";
import { CompanyName } from "../components/BrandMark";
import { useStation } from "../contexts/StationContext";
import { useBranding } from "../contexts/BrandingContext";
import { HR_SECTIONS } from "../screens/People/hrSections";

const ADMIN = ["ADMIN", "SUPER_ADMIN", "SUPERADMIN"];

export const HrLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [open, setOpen] = useState(false);
    const location = useLocation();
    const [params] = useSearchParams();
    const { userRole, logout } = useStation();
    const { branding } = useBranding();
    const isAdmin = ADMIN.includes((userRole ?? "").toUpperCase());
    const office = isAdmin ? params.get("office") : null;
    const home = isAdmin ? "/admin/dashboard" : "/delivery/assignments";
    const groups = [...new Set(HR_SECTIONS.map((s) => s.group))];

    return (
        <div className="flex min-h-screen bg-gray-50 dark:bg-gray-950">
            <UpdateNotificationPopup />
            {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
            <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-gray-200 bg-white shadow-xl transition-transform duration-300 lg:translate-x-0 dark:border-gray-800 dark:bg-gray-900 ${open ? "translate-x-0" : "-translate-x-full"}`}>
                <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
                    <img className="h-10 w-10 rounded-lg object-cover shadow ring-2 ring-orange-100" alt="Logo" src={branding.logoUrl || "/logo-1.png"} />
                    <div className="flex flex-1 flex-col">
                        <CompanyName name={branding.companyName} />
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">HR &amp; Training</span>
                    </div>
                    <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden" aria-label="Close menu"><X size={22} /></button>
                </div>
                <nav className="flex-1 overflow-y-auto px-3 py-4">
                    {groups.map((g, gi) => {
                        const items = HR_SECTIONS.filter((s) => s.group === g && (!s.adminOnly || isAdmin));
                        if (!items.length) return null;
                        return (
                            <div key={g} className={gi ? "mt-5" : ""}>
                                {g !== "main" && <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-gray-400">{g}</p>}
                                <div className="space-y-1">
                                    {items.map((s) => {
                                        const Icon = s.icon;
                                        const active = location.pathname === `/hr/${s.key}`;
                                        return (
                                            <Link key={s.key} to={{ pathname: `/hr/${s.key}`, search: office ? `?office=${office}` : "" }} onClick={() => setOpen(false)}
                                                className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all ${active ? "bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-lg shadow-orange-500/30" : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800/50"}`}>
                                                <span className={`rounded-lg p-1.5 ${active ? "bg-white/20" : "bg-gray-100 group-hover:bg-orange-50 dark:bg-gray-800"}`}><Icon size={18} className={active ? "" : "text-gray-600 group-hover:text-orange-600"} /></span>
                                                {s.label}
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </nav>
                <div className="space-y-2 border-t border-gray-200 p-3 dark:border-gray-800">
                    <Link to={home} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-300">
                        <span className="rounded-lg bg-gray-100 p-1.5 dark:bg-gray-800"><ArrowLeft size={18} /></span>Back to ParcelFlow
                    </Link>
                    <button onClick={() => { if (window.confirm("Log out?")) { logout(); window.location.href = "/login"; } }}
                        className="flex w-full items-center gap-3 rounded-lg bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-100">
                        <span className="rounded-lg bg-red-100 p-1.5"><LogOut size={18} /></span>Logout
                    </button>
                </div>
            </aside>
            <div className="ml-0 flex min-w-0 flex-1 flex-col lg:ml-64">
                <div className="sticky top-0 z-20 bg-white shadow-sm dark:bg-gray-900"><Navbar onMenuClick={() => setOpen(!open)} /></div>
                <main className="flex-1"><RouteSuspense>{children}</RouteSuspense></main>
            </div>
        </div>
    );
};
