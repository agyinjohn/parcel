import React, { useEffect, useRef, useState } from "react";
import { RouteSuspense } from "../components/RouteSuspense";
import { useNavigate, useLocation } from "react-router-dom";
import { LogOut, Package, History, Wallet, Fuel, Building2, Mail, Bike, MapPinOff, RefreshCw, UserRound, ChevronRight } from "lucide-react";
import { useStation } from "../contexts/StationContext";
import { UpdateNotificationPopup } from "../components/UpdateNotificationPopup";
import { BottomSheet, initials } from "../components/rider/RiderUI";
import riderService, { RiderStatus } from "../services/riderService";
import { useToast } from "../components/ui/toast";
import authService from "../services/authService";
import { isNativeApp } from "../native/platform";
import { giveLocationConsent, onTrackingState, openLocationSettings, retryTracking, setRiderOnline, stopRiderTracking, trackingState, type TrackingState } from "../native/riderTracking";
import { registerPush, unregisterPush } from "../native/push";
import { setShellNavigate, tapFeedback } from "../native/appShell";

interface RiderLayoutProps {
    children: React.ReactNode;
}

const TABS = [
    { path: "/rider/dashboard", label: "Deliveries", title: "My deliveries", icon: Package },
    { path: "/rider/history", label: "History", title: "Delivery history", icon: History },
    { path: "/rider/earnings", label: "Earnings", title: "Earnings", icon: Wallet },
    { path: "/rider/vehicle", label: "My bike", title: "My bike", icon: Bike },
    { path: "/rider/fuel-request", label: "Fuel", title: "Fuel requests", icon: Fuel },
];

const ONLINE_KEY = "rider_online_status";

/**
 * Mobile-first shell for the rider app: a compact app bar, a bottom tab bar on
 * phones and tablets, and inline tabs in the header on desktop.
 */
export const RiderLayout: React.FC<RiderLayoutProps> = ({ children }) => {
    const [profileOpen, setProfileOpen] = useState(false);
    const [online, setOnline] = useState(() => {
        try { return localStorage.getItem(ONLINE_KEY) !== "OFFLINE"; } catch { return true; }
    });
    const [savingStatus, setSavingStatus] = useState(false);
    // Hide the app bar while scrolling down so the list gets the space back;
    // bring it back as soon as the rider scrolls up.
    const [barHidden, setBarHidden] = useState(false);
    const lastY = useRef(0);
    useEffect(() => {
        const onScroll = () => {
            const y = window.scrollY;
            const dy = y - lastY.current;
            if (y < 80) setBarHidden(false);
            else if (dy > 6) setBarHidden(true);
            else if (dy < -6) setBarHidden(false);
            if (Math.abs(dy) > 6 || y < 80) lastY.current = y;
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);
    const { currentUser, logout } = useStation();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const location = useLocation();

    const active = location.pathname.startsWith("/rider/me")
        ? { path: "/rider/me", label: "My HR", title: "My HR", icon: UserRound }
        : TABS.find((t) => location.pathname.startsWith(t.path)) ?? TABS[0];

    // Android app: phone GPS while online with deliveries, and push notifications.
    const native = isNativeApp();
    const [tracking, setTracking] = useState<TrackingState>(trackingState);
    const [consentLater, setConsentLater] = useState(false);
    useEffect(() => onTrackingState(setTracking), []);
    useEffect(() => { setRiderOnline(online); }, [online]);
    useEffect(() => { void registerPush((path) => navigate(path)); }, [navigate]);
    // Coming back from the phone's settings: try again.
    useEffect(() => {
        if (!native) return;
        const onVisible = () => { if (document.visibilityState === "visible") retryTracking(); };
        document.addEventListener("visibilitychange", onVisible);
        return () => document.removeEventListener("visibilitychange", onVisible);
    }, [native]);

    useEffect(() => { setShellNavigate((path) => navigate(path, { replace: true })); }, [navigate]);

    // Pull down at the top of a screen to reload it (Android app only; browsers have their own).
    const [refreshKey, setRefreshKey] = useState(0);
    const [pull, setPull] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    const pullRef = useRef({ startY: null as number | null, dist: 0 });
    useEffect(() => {
        if (!native) return;
        const THRESHOLD = 70;
        const onStart = (e: TouchEvent) => {
            const blocked = window.scrollY > 0 || document.querySelector('[role="dialog"]');
            pullRef.current = { startY: blocked ? null : e.touches[0].clientY, dist: 0 };
        };
        const onMove = (e: TouchEvent) => {
            const st = pullRef.current;
            if (st.startY == null) return;
            const dy = e.touches[0].clientY - st.startY;
            st.dist = dy > 0 && window.scrollY <= 0 ? Math.min(110, dy * 0.5) : 0;
            setPull(st.dist);
        };
        const onEnd = () => {
            const st = pullRef.current;
            if (st.startY == null) return;
            const go = st.dist >= THRESHOLD;
            pullRef.current = { startY: null, dist: 0 };
            setPull(0);
            if (go) {
                tapFeedback("medium");
                setRefreshing(true);
                setRefreshKey((k) => k + 1); // re-mounts the screen, which reloads its data
                window.setTimeout(() => setRefreshing(false), 900);
            }
        };
        window.addEventListener("touchstart", onStart, { passive: true });
        window.addEventListener("touchmove", onMove, { passive: true });
        window.addEventListener("touchend", onEnd);
        window.addEventListener("touchcancel", onEnd);
        return () => {
            window.removeEventListener("touchstart", onStart);
            window.removeEventListener("touchmove", onMove);
            window.removeEventListener("touchend", onEnd);
            window.removeEventListener("touchcancel", onEnd);
        };
    }, [native]);

    const goTab = (path: string) => {
        if (path === location.pathname) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
        tapFeedback();
        navigate(path, { replace: native && path !== "/rider/dashboard" });
    };

    const handleLogout = async () => {
        const token = authService.getToken();
        await Promise.allSettled([stopRiderTracking(), unregisterPush(token)]);
        logout();
        navigate("/login");
    };

    const toggleOnline = async () => {
        const next: RiderStatus = online ? "OFFLINE" : "READY";
        setSavingStatus(true);
        const res = await riderService.updateRiderStatus(next);
        setSavingStatus(false);
        if (res.success) {
            setOnline(!online);
            try { localStorage.setItem(ONLINE_KEY, next); } catch { /* ignore */ }
            showToast(next === "READY" ? "You're online and can receive deliveries" : "You're offline", "success");
        } else {
            showToast(res.message || "Couldn't update your status", "error");
        }
    };

    return (
        <div
            className="min-h-[100dvh] bg-[#f5f4f1] text-neutral-900"
            style={{ ["--rider-bar" as string]: barHidden ? "0px" : "calc(3.5rem + var(--safe-area-inset-top,env(safe-area-inset-top)))" }}
        >
            <UpdateNotificationPopup />

            {/* App bar */}
            <header
                className={`sticky top-0 z-40 bg-white/90 backdrop-blur border-b border-black/5 pt-[var(--safe-area-inset-top,env(safe-area-inset-top))] transition-transform duration-200 motion-reduce:transition-none ${barHidden ? "-translate-y-full" : ""}`}
            >
                <div className="mx-auto max-w-5xl h-14 px-4 flex items-center gap-3">
                    <div className="min-w-0 flex-1 lg:flex-none">
                        <h1 className="text-[19px] font-bold leading-tight tracking-tight truncate">{active.title}</h1>
                        <p className="text-[12px] text-gray-500 leading-tight truncate">
                            {currentUser?.office?.name ?? "M&M Rider"}
                        </p>
                    </div>

                    <nav className="hidden lg:flex items-center gap-1 mx-auto" aria-label="Rider">
                        {TABS.map((t) => {
                            const on = t === active;
                            return (
                                <button
                                    key={t.path}
                                    onClick={() => goTab(t.path)}
                                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
                                        on ? "bg-gray-100 text-neutral-900" : "text-gray-500 hover:bg-gray-50"
                                    }`}
                                >
                                    <t.icon className="w-4 h-4" />
                                    {t.label}
                                </button>
                            );
                        })}
                    </nav>

                    <button
                        onClick={() => { tapFeedback(); void toggleOnline(); }}
                        disabled={savingStatus}
                        role="switch"
                        aria-checked={online}
                        aria-label="Available for deliveries"
                        className="flex items-center gap-2 h-9 pl-3 pr-1.5 rounded-full bg-gray-100 text-xs font-semibold text-gray-700 disabled:opacity-60 active:scale-[0.97] transition-transform"
                    >
                        {online ? "Online" : "Offline"}
                        <span className={`relative h-6 w-10 rounded-full transition-colors ${online ? "bg-green-500" : "bg-gray-300"}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] duration-200 ${online ? "left-[18px]" : "left-0.5"}`} />
                        </span>
                    </button>
                    <button
                        onClick={() => setProfileOpen(true)}
                        className="h-9 w-9 rounded-full bg-gray-200 text-gray-700 text-xs font-bold flex items-center justify-center active:scale-95"
                        aria-label="Profile"
                    >
                        {initials(currentUser?.name)}
                    </button>
                </div>
            </header>

            {native && online && tracking === "consent" && consentLater && (
                <div className="mx-auto max-w-md sm:max-w-xl lg:max-w-3xl px-4 pt-3">
                    <button onClick={() => setConsentLater(false)} className="flex w-full items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 ring-1 ring-amber-200">
                        <MapPinOff className="h-5 w-5 shrink-0" />
                        <span className="flex-1">Location sharing is off. <span className="font-semibold underline">Turn it on</span></span>
                    </button>
                </div>
            )}

            {native && online && (tracking === "denied" || tracking === "error") && (
                <div role="alert" className="mx-auto max-w-md sm:max-w-xl lg:max-w-3xl px-4 pt-3">
                    <div className="flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                        <MapPinOff className="mt-0.5 h-5 w-5 shrink-0" />
                        <div className="min-w-0 flex-1">
                            <p className="font-semibold">{tracking === "denied" ? "Location is off for ParcelFlow" : "Can't read your location"}</p>
                            <p className="mt-0.5 text-amber-800">
                                {tracking === "denied"
                                    ? "Allow location (“Allow all the time” or “While using the app”) so your station can follow your deliveries."
                                    : "Turn on location (GPS) on your phone."}
                            </p>
                            <button onClick={() => void openLocationSettings()} className="mt-2 h-9 rounded-xl bg-amber-900 px-3 text-xs font-semibold text-white active:scale-[0.98]">
                                Open settings
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {native && (pull > 0 || refreshing) && (
                <div
                    aria-hidden
                    className="pointer-events-none fixed inset-x-0 z-30 flex justify-center"
                    style={{ top: `calc(var(--rider-bar) + ${refreshing ? 14 : pull * 0.6}px)` }}
                >
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-black/5 ${pull >= 70 || refreshing ? "text-[#ea690c]" : "text-gray-400"}`}>
                        <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }} />
                    </span>
                </div>
            )}

            <main className="mx-auto max-w-md sm:max-w-xl lg:max-w-3xl px-4 pt-3 pb-[calc(var(--safe-area-inset-bottom,env(safe-area-inset-bottom))+6rem)] lg:pb-10">
                <div key={`${location.pathname}:${refreshKey}`} className="rider-page-in">
                    <RouteSuspense>{children}</RouteSuspense>
                </div>
            </main>

            {/* Bottom tab bar */}
            <nav
                className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-black/[0.06] shadow-[0_-1px_12px_rgba(0,0,0,0.04)] pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom))]"
                aria-label="Rider"
            >
                <div className="mx-auto max-w-md sm:max-w-xl grid grid-cols-5">
                    {TABS.map((t) => {
                        const on = t === active;
                        return (
                            <button
                                key={t.path}
                                onClick={() => goTab(t.path)}
                                className={`relative flex flex-col items-center gap-1 pt-2 pb-2.5 text-[11px] ${
                                    on ? "text-neutral-900 font-semibold" : "text-gray-500 font-medium"
                                }`}
                                aria-current={on ? "page" : undefined}
                            >
                                {/* Material-style indicator behind the active icon */}
                                <span className={`flex items-center justify-center h-8 w-14 rounded-full transition-colors duration-200 ${on ? "bg-orange-100 text-[#c2560a]" : ""}`}>
                                    <t.icon className="w-[22px] h-[22px]" strokeWidth={on ? 2.3 : 1.8} />
                                </span>
                                {t.label}
                            </button>
                        );
                    })}
                </div>
            </nav>

            <BottomSheet open={native && online && tracking === "consent" && !consentLater} onClose={() => setConsentLater(true)} title="Share your location while you deliver">
                <div className="space-y-3 pb-2 text-sm text-gray-700">
                    <p>
                        While you're <strong>online and have deliveries</strong>, ParcelFlow records your phone's location, also when the app is
                        closed or the screen is off, and sends it to your station.
                    </p>
                    <ul className="list-disc space-y-1 pl-5">
                        <li>Your station sees where you are and the route you rode, to plan deliveries and help if something goes wrong.</li>
                        <li>A notification shows whenever your location is being shared.</li>
                        <li>It stops when you go offline, finish your deliveries or log out.</li>
                    </ul>
                    <p className="text-gray-500">Next, Android will ask for permission. Choose “While using the app” or “Allow all the time”, and allow notifications.</p>
                </div>
                <button onClick={() => { setConsentLater(false); giveLocationConsent(); }} className="mt-3 w-full h-12 rounded-2xl bg-[#ea690c] text-white font-semibold text-sm active:scale-[0.99]">
                    Continue
                </button>
                <button onClick={() => setConsentLater(true)} className="mt-2 mb-2 w-full h-12 rounded-2xl border border-gray-200 font-semibold text-sm active:scale-[0.99]">
                    Not now
                </button>
            </BottomSheet>

            <BottomSheet open={profileOpen} onClose={() => setProfileOpen(false)} title="Profile">
                <div className="flex items-center gap-4 pb-4">
                    <div className="h-14 w-14 rounded-full bg-gray-200 text-gray-700 text-lg font-bold flex items-center justify-center">
                        {initials(currentUser?.name)}
                    </div>
                    <div className="min-w-0">
                        <p className="font-bold text-lg truncate">{currentUser?.name ?? "Rider"}</p>
                        <p className="text-sm text-gray-500">
                            {online ? "Online · receiving deliveries" : "Offline"}
                            {native && online && tracking === "on" && " · sharing location"}
                        </p>
                    </div>
                </div>
                <div className="rounded-2xl bg-gray-50 divide-y divide-gray-200/70">
                    {currentUser?.office?.name && (
                        <div className="flex items-center gap-3 px-4 py-3 text-sm">
                            <Building2 className="w-4 h-4 text-gray-500" /> {currentUser.office.name}
                        </div>
                    )}
                    {currentUser?.email && (
                        <div className="flex items-center gap-3 px-4 py-3 text-sm">
                            <Mail className="w-4 h-4 text-gray-500" /> <span className="truncate">{currentUser.email}</span>
                        </div>
                    )}
                </div>
                <button
                    onClick={() => { setProfileOpen(false); goTab("/rider/me"); }}
                    className="mt-4 w-full h-12 rounded-2xl bg-gray-50 px-4 text-sm font-semibold flex items-center gap-3 active:scale-[0.99]"
                >
                    <UserRound className="w-4 h-4 text-gray-500" />
                    <span className="flex-1 text-left">My HR: leave, training, attendance</span>
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                </button>
                <button
                    onClick={toggleOnline}
                    disabled={savingStatus}
                    className="mt-4 w-full h-12 rounded-2xl border border-gray-200 font-semibold text-sm active:scale-[0.99] disabled:opacity-60"
                >
                    {online ? "Go offline" : "Go online"}
                </button>
                <button
                    onClick={handleLogout}
                    className="mt-3 mb-2 w-full h-12 rounded-2xl bg-red-50 text-red-600 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                    <LogOut className="w-4 h-4" /> Log out
                </button>
            </BottomSheet>
        </div>
    );
};
