/**
 * Directions to a delivery.
 * - Android app built with a Navigation SDK key: turn-by-turn inside the app (native RiderNavigation screen).
 * - Android app without the key, or if in-app navigation fails: Google Maps opens straight into
 *   voice navigation (google.navigation intent).
 * - Browser: Google Maps directions.
 */
import { AppLauncher } from "@capacitor/app-launcher";
import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "./platform";

export interface NavTarget { lat: number; lng: number }

export interface StopTarget extends NavTarget {
    /** Shown on the navigation screen, e.g. the recipient's name. */
    title?: string;
    /** Second line on the arrival card, e.g. the address. */
    subtitle?: string;
}

type InAppStatus = "arrived" | "closed" | "error";

interface RiderNavigationPlugin {
    isAvailable(): Promise<{ available: boolean }>;
    start(o: StopTarget & { simulate?: boolean }): Promise<{ status: InAppStatus; error?: string }>;
}

const RiderNavigation = registerPlugin<RiderNavigationPlugin>("RiderNavigation");

/**
 * Demo builds (sample data) and VITE_NAV_SIMULATE=1 drive along the route by themselves, so the
 * screen can be tried without riding anywhere.
 */
const SIMULATE = import.meta.env.VITE_USE_MOCK_API === "true" || import.meta.env.VITE_NAV_SIMULATE === "1";

/** How the rider was sent to the stop. "arrived" means the in-app screen saw them reach it. */
export type NavigationOutcome =
    | { mode: "in-app"; status: "arrived" | "closed" }
    | { mode: "maps" | "web"; reason?: string };

export const webDirectionsUrl = ({ lat, lng }: NavTarget) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

/** Android intent that starts voice navigation at once (no "Start" tap needed). */
export const nativeNavigationUrl = ({ lat, lng }: NavTarget) => `google.navigation:q=${lat},${lng}&mode=d`;

export const openExternal = async (url: string) => {
    if (isNativeApp()) {
        try {
            await AppLauncher.openUrl({ url });
            return;
        } catch {
            /* fall through to the browser */
        }
    }
    window.open(url, "_blank", "noopener,noreferrer");
};

/** Opens Google Maps voice navigation (app) or directions (browser). */
export const startExternalNavigation = async (to: NavTarget): Promise<"maps" | "web"> => {
    if (isNativeApp()) {
        try {
            const { value } = await AppLauncher.canOpenUrl({ url: "com.google.android.apps.maps" });
            if (value) {
                await AppLauncher.openUrl({ url: nativeNavigationUrl(to) });
                return "maps";
            }
        } catch {
            /* Google Maps missing or the intent was refused: use the web link */
        }
    }
    await openExternal(webDirectionsUrl(to));
    return "web";
};

/** In-app errors where the rider's own choice should be respected rather than opening Google Maps. */
const NO_FALLBACK = new Set(["terms_not_accepted"]);

/**
 * Turn-by-turn to one stop. Uses the in-app screen when the app has it, otherwise Google Maps.
 * Resolves when the rider comes back from the in-app screen (or straight away for Google Maps).
 */
export const startNavigation = async (to: StopTarget): Promise<NavigationOutcome> => {
    if (isNativeApp()) {
        try {
            const res = await RiderNavigation.start({
                lat: to.lat,
                lng: to.lng,
                title: to.title ?? "",
                subtitle: to.subtitle ?? "",
                simulate: SIMULATE,
            });
            if (res.status === "arrived" || res.status === "closed") return { mode: "in-app", status: res.status };
            if (res.error && NO_FALLBACK.has(res.error)) return { mode: "in-app", status: "closed" };
            const mode = await startExternalNavigation(to);
            return { mode, reason: res.error };
        } catch {
            /* Older app build without the native screen */
        }
    }
    return { mode: await startExternalNavigation(to) };
};

/**
 * Inside the app, links to other sites (Google Maps, WhatsApp) and tel:/sms:/mailto: links must open
 * in the phone's own apps, not inside the app's web view. Installed once at start-up.
 */
export const installExternalLinkHandler = () => {
    if (!isNativeApp()) return;
    document.addEventListener(
        "click",
        (e) => {
            if (e.defaultPrevented || e.button !== 0) return;
            const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
            if (!a) return;
            const href = a.getAttribute("href") ?? "";
            let external = /^(tel|sms|mailto|geo|whatsapp|intent):/i.test(href);
            if (!external && /^https?:/i.test(href)) {
                try {
                    external = new URL(href).host !== window.location.host;
                } catch {
                    external = false;
                }
            }
            if (!external) return;
            e.preventDefault();
            void openExternal(href);
        },
        true,
    );
};
