// Must stay first: installs the mock API adapter before services create axios instances.
import "./mocks/setup";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import { App } from "./App";
import { initPwaInstallPromptCapture } from "./utils/pwaInstallPrompt";
import { registerServiceWorker } from "./utils/registerServiceWorker";
import { installExternalLinkHandler } from "./native/navigation";
import { installAppShell } from "./native/appShell";

// Screens load on demand. After a new deploy, an open tab may ask for a screen file that no longer exists:
// reload once to pick up the new version (at most once a minute, so a real outage can't loop).
window.addEventListener("vite:preloadError", (event) => {
    try {
        const last = Number(sessionStorage.getItem("chunk-reload-at") ?? 0);
        if (Date.now() - last < 60_000) return;
        sessionStorage.setItem("chunk-reload-at", String(Date.now()));
    } catch { /* storage blocked: reload anyway */ }
    event.preventDefault();
    window.location.reload();
});

// A handful of screens call the bare `axios` import directly instead of going
// through a service's own axios.create() instance (which already sets this
// header individually). Setting it here on the shared default instance covers
// those call sites too — harmless once the API is off the ngrok tunnel.
axios.defaults.headers.common["ngrok-skip-browser-warning"] = "true";

initPwaInstallPromptCapture();
registerServiceWorker();
installExternalLinkHandler();
installAppShell();

createRoot(document.getElementById("app") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
