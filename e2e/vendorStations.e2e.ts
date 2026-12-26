import { expect, test } from "@playwright/test";
import { USERS } from "./helpers";

/**
 * The station list loads when the app opens, on the sign-in page, before anyone has signed in. The
 * server refuses it then. It must load once the partner signs in, not stay at "Couldn't load".
 */
test("a partner who signs in sees the stations to send parcels to", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/login");
    // A person takes a while to type their phone and password: longer than the app's ~10 s of retries.
    await page.waitForTimeout(12_000);
    // Sign in on the same page, as a person would (no reload, so the app doesn't start over).
    await page.locator("#phone").fill(USERS.vendor);
    await page.locator("#password").fill("demo");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/partner/);
    const station = page.locator("select").filter({ has: page.locator("option", { hasText: "Select a station" }) });
    await expect(station).toBeVisible();
    await expect.poll(async () => station.locator("option").count()).toBeGreaterThan(1);
    await expect(page.getByText("Couldn't load the stations")).toHaveCount(0);
});
