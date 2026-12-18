/**
 * The sample Storage Hub backend enforces the rules the real one must (docs/STORAGE_HUB_BACKEND_SPEC.md).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import axios, { type AxiosInstance } from "axios";

vi.stubGlobal("window", { location: { origin: "http://localhost" } });
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

let admin: AxiosInstance;
let manager: AxiosInstance;
let frontdesk: AxiosInstance;
let keeper: AxiosInstance;
let auditor: AxiosInstance;
let rider: AxiosInstance;
let pub: AxiosInstance;
const err = async (p: Promise<unknown>) => {
    try { await p; } catch (e: any) { return { status: e.response?.status as number, message: String(e.response?.data?.message ?? ""), data: e.response?.data?.data ?? {} }; }
    throw new Error("expected the request to fail");
};
const photo = async (c: AxiosInstance, kind = "OVERALL") => {
    const f = new FormData();
    f.append("file", new Blob(["x"], { type: "image/jpeg" }), "p.jpg");
    return (await c.post("/photos", f, { params: { kind } })).data.photoId as string;
};
const newBooking = async (c: AxiosInstance, over: Record<string, any> = {}) => ({
    facilityId: "fac-legon",
    customer: { fullName: "Test Student", phone: `024${Math.floor(1000000 + Math.random() * 8999999)}`, studentId: "10999999" },
    dueAt: Date.now() + 30 * 86400e3,
    items: [
        { category: "SUITCASE", description: "Black suitcase", size: "LARGE", condition: { grade: "GOOD", flags: [], padlocked: true }, photoIds: [await photo(c)] },
        { category: "BOX", description: "Brown box", size: "SMALL", condition: { grade: "GOOD", flags: [], padlocked: false }, photoIds: [await photo(c)] },
        { category: "BAG", description: "Striped bag", size: "MEDIUM", condition: { grade: "GOOD", flags: [], padlocked: false }, photoIds: [await photo(c)] },
    ],
    consent: { termsVersion: "v1", acceptedAt: Date.now(), method: "SIGNED_ON_SCREEN", prohibitedDeclared: true, typedName: "Test Student" },
    payment: { amount: 160, method: "CASH" },
    idempotencyKey: `k-${Math.random()}`,
    ...over,
});

beforeAll(async () => {
    const { mockAdapter } = await import("./mockAdapter");
    const { STORAGE_BASE } = await import("../services/storageService");
    const client = (role: string) => axios.create({ baseURL: STORAGE_BASE, adapter: mockAdapter, headers: { Authorization: `Bearer mock-token-${role}` } });
    admin = client("admin");
    manager = client("manager");
    frontdesk = client("frontdesk");
    keeper = client("storage");
    auditor = client("storeauditor");
    rider = client("rider");
    pub = axios.create({ baseURL: `${STORAGE_BASE}/public`, adapter: mockAdapter });
});

describe("storage hub sample backend", () => {
    it("knows each user's storage roles", async () => {
        expect((await err(rider.get("/me"))).status).toBe(403);
        expect((await admin.get("/me")).data.roles).toContain("ADMIN");
        expect((await keeper.get("/me")).data.org.products).toEqual(["STORAGE"]);
        expect((await keeper.get("/me")).data.facilities.map((f: any) => f.id)).toEqual(["fac-legon"]);
    });

    it("registers a booking with three items, once, and a student link (acceptance 1, 2)", async () => {
        const body = await newBooking(frontdesk);
        const b = (await frontdesk.post("/bookings", body)).data;
        expect(b.items).toHaveLength(3);
        expect(new Set(b.items.map((i: any) => i.ref)).size).toBe(3);
        expect(b.items.every((i: any) => /^sq_/.test(i.qrToken))).toBe(true);
        expect(b.status).toBe("ACTIVE");
        // Retried submit: same booking, not a second one.
        expect((await frontdesk.post("/bookings", body)).data.id).toBe(b.id);
        // QR lookup finds the item and its booking.
        const l = (await frontdesk.get("/lookup", { params: { q: `http://x/storage/scan?c=${b.items[0].qrToken}` } })).data;
        expect(l.match).toBe("ITEM");
        expect(l.bookings[0].id).toBe(b.id);
        // The student's link shows no staff or location details.
        const r = (await pub.get(`/receipts/${b.receiptToken}`)).data;
        expect(r.items).toHaveLength(3);
        expect(JSON.stringify(r)).not.toMatch(/locationId|receivedByName|byName|studentId/);
        expect(JSON.stringify(r)).not.toContain(body.customer.phone.slice(3));
    });

    it("reads the photo type from the query only, like the real server", async () => {
        const f = () => { const x = new FormData(); x.append("file", new Blob(["x"], { type: "image/jpeg" }), "p.jpg"); return x; };
        expect((await admin.post("/photos", f(), { params: { kind: "DAMAGE" } })).data.kind).toBe("DAMAGE");
        const both = f();
        both.append("kind", "DAMAGE");
        const e = await err(admin.post("/photos", both, { params: { kind: "DAMAGE" } }));
        expect(e.status).toBe(400);
        expect(e.message).toBe("Choose what the photo shows.");
    });

    it("rejects an intake without photos or consent", async () => {
        const body = await newBooking(frontdesk);
        body.items[0].photoIds = [];
        body.consent.prohibitedDeclared = false;
        const e = await err(frontdesk.post("/bookings", body));
        expect(e.status).toBe(400);
        expect(e.data["items.0.photos"]).toBeTruthy();
        expect(e.data["consent.prohibitedDeclared"]).toBeTruthy();
        expect((await err(auditor.post("/bookings", await newBooking(admin)))).status).toBe(403);
    });

    it("moves items only by scanning to a valid location (BR-03, BR-04)", async () => {
        const b = (await frontdesk.post("/bookings", await newBooking(frontdesk))).data;
        const locs = (await keeper.get("/facilities/fac-legon/locations")).data;
        const rack = locs.find((l: any) => l.kind === "RACK");
        const shelf = locs.find((l: any) => l.kind === "SHELF" && l.itemCount < l.capacity);
        expect((await err(keeper.post(`/items/${b.items[0].id}/move`, { toLocationId: rack.id }))).message).toMatch(/shelf/);
        expect((await err(keeper.post(`/items/${b.items[0].id}/move`, { toLocationId: shelf.id, scannedCode: "WRONG" }))).message).toMatch(/doesn't match/);
        const moved = (await keeper.post(`/items/${b.items[0].id}/move`, { toLocationId: shelf.id, scannedCode: shelf.code })).data;
        expect(moved.status).toBe("IN_STORAGE");
        expect(moved.locationId).toBe(shelf.id);
        const ev = (await keeper.get(`/items/${b.items[0].id}`)).data.events;
        expect(ev[0]).toMatchObject({ type: "PLACED", toLocationId: shelf.id });
    });

    it("releases with a code and blocks a second release (FR-017)", async () => {
        const b = (await frontdesk.post("/bookings", await newBooking(frontdesk))).data;
        const ids = b.items.map((i: any) => i.id);
        const checks = ids.map((itemId: string) => ({ itemId, photoMatches: true, conditionMatches: true, sealMatches: null }));
        const release = { itemIds: ids, collector: "OWNER", otp: "000000", idChecked: true, idType: "Student ID", checks, acknowledgement: { typedName: "Test Student", acceptedAt: Date.now() }, paymentSettled: true };
        expect((await err(manager.post(`/bookings/${b.id}/release`, release))).data.otp).toMatch(/Send the code/);
        await manager.post(`/bookings/${b.id}/release/otp`);
        expect((await err(manager.post(`/bookings/${b.id}/release`, release))).data.otp).toMatch(/Wrong code/);
        const ok = (await manager.post(`/bookings/${b.id}/release`, { ...release, otp: "123456" })).data;
        expect(ok.booking.status).toBe("CLOSED");
        expect(ok.receipt.itemRefs).toHaveLength(3);
        await manager.post(`/bookings/${b.id}/release/otp`).catch(() => null);
        const again = await err(manager.post(`/bookings/${b.id}/release`, { ...release, otp: "123456" }));
        expect(again.status).toBeGreaterThanOrEqual(400);
    });

    it("needs a valid authorisation for a representative (BR-06) and a supervisor to override", async () => {
        const b = (await frontdesk.post("/bookings", await newBooking(frontdesk))).data;
        const ids = [b.items[0].id];
        const checks = [{ itemId: ids[0], photoMatches: true, conditionMatches: true, sealMatches: null }];
        await manager.post(`/bookings/${b.id}/release/otp`);
        const rep = { itemIds: ids, collector: "REPRESENTATIVE", authorisationId: "none", otp: "123456", idChecked: true, idLast4: "1234", checks, acknowledgement: { typedName: "Kwesi Rep", acceptedAt: Date.now() }, paymentSettled: true };
        expect((await err(manager.post(`/bookings/${b.id}/release`, rep))).data.authorisationId).toMatch(/hasn't authorised/);
        const a = (await frontdesk.post(`/bookings/${b.id}/authorisations`, { name: "Kwesi Rep", phone: "0205550000", idLast4: "1234", itemIds: [], validFrom: Date.now() - 1000, validUntil: Date.now() + 86400e3, source: "STAFF_WITH_OWNER" })).data;
        const ok = (await manager.post(`/bookings/${b.id}/release`, { ...rep, authorisationId: a.id })).data;
        expect(ok.receipt.collectorName).toBe("Kwesi Rep");
        expect(ok.booking.status).toBe("PART_RELEASED");
    });

    it("puts items on hold when an exception opens, and a supervisor resolves it (BR-07, BR-09)", async () => {
        const b = (await frontdesk.post("/bookings", await newBooking(frontdesk))).data;
        const item = b.items[1];
        const inc = (await keeper.post("/incidents", { category: "SEAL_MISMATCH", description: "Seal number differs from the intake record", itemIds: [item.id], evidencePhotoIds: [] })).data;
        expect((await keeper.get(`/items/${item.id}`)).data.status).toBe("ON_HOLD");
        expect((await err(keeper.post(`/incidents/${inc.id}/resolve`, { resolution: "Seal replaced in front of student", itemStatus: "IN_STORAGE" }))).status).toBe(403);
        const shelf = (await manager.get("/facilities/fac-legon/locations")).data.find((l: any) => l.kind === "SHELF" && l.itemCount < l.capacity);
        const res = (await manager.post(`/incidents/${inc.id}/resolve`, { resolution: "Seal replaced in front of student", itemStatus: "IN_STORAGE", locationId: shelf.id })).data;
        expect(res.status).toBe("RESOLVED");
        expect((await keeper.get(`/items/${item.id}`)).data.status).toBe("IN_STORAGE");
    });

    it("a stock count reports missing items (FR-022)", async () => {
        const locs = (await keeper.get("/facilities/fac-legon/locations")).data;
        const shelf = locs.find((l: any) => l.kind === "SHELF" && l.itemCount >= 2);
        const c = (await keeper.post("/counts", { facilityId: "fac-legon", locationIds: [shelf.id] })).data;
        expect(c.expected).toBe(shelf.itemCount);
        const items = (await keeper.get("/items", { params: { locationId: shelf.id } })).data.items;
        await keeper.post(`/counts/${c.id}/scan`, { code: items[0].ref, locationId: shelf.id });
        const dup = (await keeper.post(`/counts/${c.id}/scan`, { code: items[0].ref, locationId: shelf.id })).data;
        expect(dup.last.note).toBe("Already counted");
        const done = (await keeper.post(`/counts/${c.id}/finish`)).data;
        expect(done.report.matched).toBe(1);
        expect(done.report.missing).toHaveLength(shelf.itemCount - 1);
    });

    it("hides contact details from staff without the right (SRS 8.5) and lets auditors read reports", async () => {
        const list = (await keeper.get("/bookings")).data.items;
        expect(list[0].customer.phone).toMatch(/•/);
        expect((await admin.get("/bookings")).data.items[0].customer.phone).toMatch(/^\+233/);
        expect((await auditor.get("/reports/custody", { params: { from: 0, to: Date.now() } })).data.rows.length).toBeGreaterThan(0);
        expect((await err(keeper.get("/audit"))).status).toBe(403);
    });
});
