import { beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.fn();
const canOpenUrl = vi.fn();
const openUrl = vi.fn();
let native = true;

vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({ start, isAvailable: vi.fn() }) }));
vi.mock("@capacitor/app-launcher", () => ({ AppLauncher: { canOpenUrl: (o: unknown) => canOpenUrl(o), openUrl: (o: unknown) => openUrl(o) } }));
vi.mock("./platform", () => ({ isNativeApp: () => native }));

const { startNavigation } = await import("./navigation");
const stop = { lat: 5.62, lng: -0.22, title: "Kwesi Mensah" };

describe("startNavigation", () => {
    beforeEach(() => {
        native = true;
        start.mockReset();
        canOpenUrl.mockReset().mockResolvedValue({ value: true });
        openUrl.mockReset().mockResolvedValue({ completed: true });
    });

    it("navigates inside the app and reports arrival", async () => {
        start.mockResolvedValue({ status: "arrived" });
        expect(await startNavigation(stop)).toEqual({ mode: "in-app", status: "arrived" });
        expect(start).toHaveBeenCalledWith(expect.objectContaining({ lat: 5.62, lng: -0.22, title: "Kwesi Mensah" }));
        expect(openUrl).not.toHaveBeenCalled();
    });

    it("opens Google Maps navigation when the app has no Navigation SDK key", async () => {
        start.mockResolvedValue({ status: "error", error: "not_configured" });
        expect(await startNavigation(stop)).toEqual({ mode: "maps", reason: "not_configured" });
        expect(openUrl).toHaveBeenCalledWith({ url: "google.navigation:q=5.62,-0.22&mode=d" });
    });

    it("opens Google Maps when the in-app screen fails (e.g. key not authorised)", async () => {
        start.mockResolvedValue({ status: "error", error: "not_authorized" });
        expect(await startNavigation(stop)).toEqual({ mode: "maps", reason: "not_authorized" });
    });

    it("does not push the rider into Google Maps after they decline Google's terms", async () => {
        start.mockResolvedValue({ status: "error", error: "terms_not_accepted" });
        expect(await startNavigation(stop)).toEqual({ mode: "in-app", status: "closed" });
        expect(openUrl).not.toHaveBeenCalled();
    });

    it("falls back when the installed app is an older build without the screen", async () => {
        start.mockRejectedValue(new Error("not implemented"));
        expect(await startNavigation(stop)).toEqual({ mode: "maps" });
    });

    it("uses Google Maps directions in the browser", async () => {
        native = false;
        const open = vi.fn();
        vi.stubGlobal("window", { open });
        expect(await startNavigation(stop)).toEqual({ mode: "web" });
        expect(start).not.toHaveBeenCalled();
        expect(open.mock.calls[0][0]).toContain("destination=5.62,-0.22");
        vi.unstubAllGlobals();
    });
});
