/**
 * App behaviour for the Android app: Android back button, haptics, no page zoom or text selection.
 * Installed once at start-up; does nothing in a browser.
 */
import { App } from "@capacitor/app";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { isNativeApp } from "./platform";

/** Screens where Back leaves the app (it goes to the background, like other Android apps). */
const ROOT_PATHS = ["/rider/dashboard", "/login"];
/** Rider tabs: Back from one of these goes to Deliveries. */
const TAB_PATHS = ["/rider/history", "/rider/earnings", "/rider/vehicle", "/rider/fuel-request", "/rider/me"];

type BackHandler = () => void;
const backStack: BackHandler[] = [];

/**
 * Let an open sheet or dialog take the Back button (it closes instead of leaving the screen).
 * Returns a function that removes the handler again.
 */
export const pushBackHandler = (fn: BackHandler) => {
    backStack.push(fn);
    return () => {
        const i = backStack.lastIndexOf(fn);
        if (i >= 0) backStack.splice(i, 1);
    };
};

let navigateTo: ((path: string) => void) | null = null;
/** The router's navigate, so Back can switch tabs without a page reload. */
export const setShellNavigate = (fn: (path: string) => void) => { navigateTo = fn; };

/** A light tap you can feel, for tab changes and main actions. No-op in a browser. */
export const tapFeedback = (kind: "light" | "medium" | "success" = "light") => {
    if (!isNativeApp()) return;
    const p = kind === "success"
        ? Haptics.notification({ type: "SUCCESS" as any })
        : Haptics.impact({ style: kind === "medium" ? ImpactStyle.Medium : ImpactStyle.Light });
    p.catch(() => undefined);
};

/** White status-bar icons over a coloured header (true), dark icons over white screens (false). */
export const setStatusBarOnColour = (onColour: boolean) => {
    if (!isNativeApp()) return;
    SystemBars.setStyle({ style: onColour ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
};

export const installAppShell = () => {
    if (!isNativeApp()) return;
    document.documentElement.classList.add("native-app");
    const vp = document.querySelector('meta[name="viewport"]');
    vp?.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");

    App.addListener("backButton", () => {
        const top = backStack[backStack.length - 1];
        if (top) { top(); return; }
        const path = window.location.pathname;
        if (ROOT_PATHS.includes(path)) { void App.minimizeApp(); return; }
        if (TAB_PATHS.includes(path)) {
            if (navigateTo) navigateTo("/rider/dashboard");
            else window.location.replace("/rider/dashboard");
            return;
        }
        if (window.history.length > 1) window.history.back();
        else void App.minimizeApp();
    }).catch(() => undefined);
};
