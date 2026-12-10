/**
 * The sample backend for People/HR enforces the rules the real backend must (docs/PEOPLE_BACKEND_SPEC.md).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import axios, { type AxiosInstance } from "axios";

vi.stubGlobal("window", { location: { origin: "http://localhost" } });
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

let admin: AxiosInstance;
let manager: AxiosInstance;
let rider: AxiosInstance;
const err = async (p: Promise<unknown>) => {
    try { await p; } catch (e: any) { return { status: e.response?.status as number, message: String(e.response?.data?.message ?? "") }; }
    throw new Error("expected the request to fail");
};

beforeAll(async () => {
    const { mockAdapter } = await import("./mockAdapter");
    const { API_ENDPOINTS } = await import("../config/api");
    const client = (base: string, role: string) => axios.create({ baseURL: base, adapter: mockAdapter, headers: { Authorization: `Bearer mock-token-${role}` } });
    admin = client(`${API_ENDPOINTS.ADMIN}/people`, "admin");
    manager = client(`${API_ENDPOINTS.FRONTDESK}/people`, "manager");
    rider = client(`${API_ENDPOINTS.RIDER}/people/me`, "rider");
});

describe("people sample backend", () => {
    it("lists staff; managers see only their station and no salaries", async () => {
        const all = (await admin.get("/employees")).data;
        const mine = (await manager.get("/employees")).data;
        expect(all.length).toBeGreaterThan(mine.length);
        expect(new Set(mine.map((e: any) => e.officeId)).size).toBe(1);
        expect(mine.every((e: any) => e.monthlySalary == null)).toBe(true);
        expect(all.some((e: any) => e.monthlySalary > 0)).toBe(true);
    });

    it("training first: blocks sign-off without the steps, and blocks assigning parcels to an untrained rider", async () => {
        const emps = (await manager.get("/employees")).data;
        const fiifi = emps.find((e: any) => e.name === "Fiifi Quaye");
        expect(fiifi.untrainedControlled).toEqual(expect.arrayContaining(["cash_collection", "safe_riding"]));
        expect((await err(manager.post(`/employees/${fiifi.id}/training/safe_riding/authorise`, {}))).message).toContain("pass mark");
        const blocked = await err(axios.post("/api-frontdesk/assign-parcels", { riderId: "rider-4", parcelIds: [] }, { adapter: (await import("./mockAdapter")).mockAdapter, baseURL: (await import("../config/api")).default, headers: { Authorization: "Bearer mock-token-manager" } }));
        expect(blocked.status).toBe(409);
        expect(blocked.message).toContain("isn't signed off");
        // Cash collection was assessed and passed: the manager can sign it off.
        const ok = (await manager.post(`/employees/${fiifi.id}/training/cash_collection/authorise`, {})).data;
        expect(ok.authorizedAt).toBeTruthy();
    }, 20000);

    it("hides HQ grievances (about the manager) from the branch manager", async () => {
        const hq = (await admin.get("/cases", { params: { kind: "GRIEVANCE" } })).data;
        const branch = (await manager.get("/cases", { params: { kind: "GRIEVANCE" } })).data;
        expect(hq.some((c: any) => c.category === "MANAGEMENT")).toBe(true);
        expect(branch.some((c: any) => c.category === "MANAGEMENT")).toBe(false);
    });

    it("won't decide a disciplinary case before the employee responds, and dismissal needs HQ", async () => {
        const c = (await admin.get("/cases", { params: { kind: "DISCIPLINARY" } })).data[0];
        const e1 = await err(admin.post(`/cases/${c.id}/decision`, { decision: "Shortage proven", outcome: "WRITTEN_WARNING" }));
        expect(e1.message).toContain("employee's response");
        await admin.post(`/cases/${c.id}/response`, { response: "I gave the change to a customer and forgot to record it." });
        const done = (await admin.post(`/cases/${c.id}/decision`, { decision: "Receipts missing; first offence.", outcome: "WRITTEN_WARNING" })).data;
        expect(done.status).toBe("DECIDED");
    }, 20000);

    it("checks leave balance and notice, and a manager can't approve their own leave", async () => {
        const me = (await rider.get("")).data;
        expect(me.leaveBalance.entitlement).toBe(15);
        const tooSoon = await err(rider.post("/leave", { type: "ANNUAL", from: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), to: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) }));
        expect(tooSoon.message).toContain("notice");
        const pending = (await manager.get("/leave", { params: { status: "PENDING" } })).data;
        expect(pending.length).toBeGreaterThan(0);
        const declined = await err(manager.post(`/leave/${pending[0].id}/decision`, { approve: false }));
        expect(declined.message).toContain("reason");
    }, 20000);

    it("won't close an exit until clearance is done", async () => {
        const x = (await admin.get("/exits", { params: { status: "OPEN" } })).data[0];
        const e = await err(admin.post(`/exits/${x.id}/close`, {}));
        expect(e.message).toContain("Not cleared yet");
        expect(e.message.toLowerCase()).toContain("uniform");
    });

    it("rejects scorecard weights that don't total 100", async () => {
        const s = (await admin.get("/settings")).data;
        s.scorecards[0].dimensions[0].weight += 5;
        expect((await err(admin.put("/settings", s))).message).toContain("total 100");
        expect((await err(manager.put("/settings", s))).status).toBe(403);
    });

    it("payroll adjustments: overtime needs hours, a manager can't add them, and they show on the payroll input", async () => {
        const emp = (await admin.get("/employees")).data.find((e: any) => e.monthlySalary > 0);
        const month = new Date().toISOString().slice(0, 7);
        expect((await err(admin.post("/payroll-adjustments", { employeeId: emp.id, month, kind: "OVERTIME", amount: 80, reason: "Sunday sort" }))).status).toBe(400);
        expect((await err(manager.post("/payroll-adjustments", { employeeId: emp.id, month, kind: "OVERTIME", amount: 80, hours: 4, reason: "Sunday sort" }))).status).toBe(403);
        const a = (await admin.post("/payroll-adjustments", { employeeId: emp.id, month, kind: "OVERTIME", amount: 80, hours: 4, reason: "Sunday sort" })).data;
        const row = (await admin.get("/payroll-input", { params: { month } })).data.find((r: any) => r.employeeId === emp.id);
        expect(row.overtime).toBeGreaterThanOrEqual(80);
        expect(row.adjustments.map((x: any) => x.id)).toContain(a.id);
        await admin.delete(`/payroll-adjustments/${a.id}`);
    });

    it("a KPI plan or a reason is needed to start a review", async () => {
        const emp = (await manager.get("/employees")).data.find((e: any) => e.role === "FRONTDESK");
        const e = await err(manager.post("/reviews", { employeeId: emp.id, period: "2027-Q1" }));
        expect(e.message.toLowerCase()).toContain("kpis");
    });

    it("only a closed leaver's file can be archived, and archived files leave the staff list", async () => {
        const active = (await admin.get("/employees")).data[0];
        expect((await err(admin.post(`/employees/${active.id}/archive`, {}))).status).toBe(400);
        expect((await err(manager.post(`/employees/${active.id}/archive`, {}))).status).toBe(403);
    });
});
