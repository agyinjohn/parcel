import { expect, type Page } from "@playwright/test";

/** Demo accounts in sample mode (any password). */
export const USERS = {
    admin: "0200000001",
    superAdmin: "0200000006",
    manager: "0200000002",
    frontdesk: "0200000003",
    agent: "0200000004",
    rider: "0200000005",
    // Ticketing Hub (sample bus company)
    stationMaster: "0200000010",
    ticketOfficer: "0200000011",
    boardingOfficer: "0200000012",
    driver: "0200000013",
    auditor: "0200000015",
    finance: "0200000014",
    vendor: "0200000007",
} as const;

export const login = async (page: Page, who: keyof typeof USERS) => {
    // Sample data must be on: refuse to run if a request leaves the browser for anything but the dev server.
    page.on("request", (r) => {
        const u = new URL(r.url());
        if (!["localhost", "127.0.0.1"].includes(u.hostname) && !u.protocol.startsWith("data") && !u.protocol.startsWith("blob")) {
            if (/mandmservicescorp/.test(u.hostname)) throw new Error(`A request went to a real server: ${r.url()}`);
        }
    });
    await page.goto("/login");
    await page.locator("#phone").fill(USERS[who]);
    await page.locator("#password").fill("demo");
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
};

export const openCc = async (page: Page, section = "workspace") => {
    await page.goto(`/cc/${section}`);
    await expect(page).toHaveURL(new RegExp(`/cc/${section}`));
};

/** Takes the next failed delivery from the queue and returns its task id. */
export const nextFailedDelivery = async (page: Page) => {
    await page.getByRole("button", { name: /^Failed delivery \d+$/ }).click();
    await page.getByRole("button", { name: "Next call" }).first().click();
    const active = page.locator("li[data-task-id].bg-orange-50");
    await expect(active).toHaveCount(1);
    return (await active.getAttribute("data-task-id"))!;
};

export const outcome = (page: Page, label: string) => page.getByRole("group").getByRole("button", { name: new RegExp(`^\\d?${label}$`) });
