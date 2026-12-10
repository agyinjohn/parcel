/**
 * The sample contact-centre backend enforces the rules the real one must (docs/CONTACT_CENTRE_BACKEND_SPEC.md).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import axios, { type AxiosInstance } from "axios";

vi.stubGlobal("window", { location: { origin: "http://localhost" } });
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

let agent: AxiosInstance;
let manager: AxiosInstance;
let admin: AxiosInstance;
let rider: AxiosInstance;
const err = async (p: Promise<unknown>) => {
    try { await p; } catch (e: any) { return { status: e.response?.status as number, message: String(e.response?.data?.message ?? ""), data: e.response?.data?.data }; }
    throw new Error("expected the request to fail");
};
const call = (now = Date.now()) => ({ startedAt: now - 90_000, endedAt: now });

beforeAll(async () => {
    const { mockAdapter } = await import("./mockAdapter");
    const { API_ENDPOINTS } = await import("../config/api");
    const client = (role: string) => axios.create({ baseURL: `${API_ENDPOINTS.CALL_CENTER}/contact`, adapter: mockAdapter, headers: { Authorization: `Bearer mock-token-${role}` } });
    agent = client("callcenter");
    manager = client("manager");
    admin = client("admin");
    rider = client("rider");
});

describe("contact centre sample backend", () => {
    it("is for call-centre staff, managers and HQ only", async () => {
        expect((await err(rider.get("/queue"))).status).toBe(403);
        expect((await agent.get("/queue")).data.items.length).toBeGreaterThan(0);
    });

    it("managers see their own station; admins see all", async () => {
        const all = (await admin.get("/queue")).data.items;
        const mine = (await manager.get("/queue")).data.items;
        expect(new Set(mine.map((i: any) => i.officeId)).size).toBe(1);
        expect(all.length).toBeGreaterThan(mine.length);
    });

    it("gives the next call by priority and claims it; on break you can't take calls", async () => {
        const q = (await agent.get("/queue")).data.items.filter((i: any) => i.workable);
        const next = (await agent.post("/queue/next", {})).data;
        expect(next.priority.score).toBe(Math.max(...q.map((i: any) => i.priority.score)));
        expect(next.claimedByName).toBe("Esi Addo");
        // A manager can't take it while Esi has it.
        expect((await err(manager.post(`/tasks/${next.id}/claim`, {}))).status).toBe(409);
        await agent.post(`/tasks/${next.id}/release`, {});
        await agent.post("/agents/me/status", { status: "BREAK" });
        expect((await err(agent.post("/queue/next", {}))).status).toBe(409);
        await agent.post("/agents/me/status", { status: "AVAILABLE" });
    });

    it("a missed call retries later and texts the customer; the outcome needs its fields", async () => {
        const t = (await agent.post("/queue/next", {})).data;
        const bad = await err(agent.post(`/tasks/${t.id}/attempt`, { ...call(), disposition: "CALLBACK_REQUESTED" }));
        expect(bad.status).toBe(400);
        expect(bad.data?.callbackAt).toBeTruthy();
        const r = (await agent.post(`/tasks/${t.id}/attempt`, { ...call(), disposition: "NO_ANSWER" })).data;
        expect(r.task.status).toBe("OPEN");
        expect(r.task.attempts).toBe(t.attempts + 1);
        expect(r.task.notBefore).toBeGreaterThan(Date.now());
        expect(r.task.claimedById).toBeFalsy();
        if (t.attempts === 0) expect(r.created.some((c: any) => c.kind === "SMS")).toBe(true);
    });

    it("a complaint on a call opens a ticket with deadlines", async () => {
        const t = (await agent.post("/queue/next", { })).data;
        const r = (await agent.post(`/tasks/${t.id}/attempt`, { ...call(), disposition: "COMPLAINT", fields: { complaint: "The rider was rude" }, complaintCategory: "RIDER_CONDUCT" })).data;
        const created = r.created.find((c: any) => c.kind === "TICKET");
        expect(created).toBeTruthy();
        const tk = (await agent.get(`/tickets/${created.id}`)).data;
        expect(tk.category).toBe("RIDER_CONDUCT");
        expect(tk.firstResponseDueAt).toBeGreaterThan(tk.openedAt);
        expect(tk.resolveDueAt).toBeGreaterThan(tk.firstResponseDueAt);
    });

    it("tickets: contact before resolving, refunds need a supervisor, reopen needs a reason", async () => {
        const tk = (await agent.post("/tickets", { category: "DELAY", summary: "Parcel is three days late and nobody called me", phone: "0241112222", customerName: "Kweku Test", channel: "INBOUND_CALL" })).data;
        expect(tk.ref).toMatch(/^CC-/);
        // Opened on a call (spoken to): first response recorded.
        expect(tk.firstResponseAt).toBeTruthy();
        expect((await err(agent.post(`/tickets/${tk.id}/resolve`, { code: "REFUNDED", note: "Refunded the fee", compensationAmount: 20 }))).message).toContain("supervisor");
        const done = (await manager.post(`/tickets/${tk.id}/resolve`, { code: "REFUNDED", note: "Refunded the delivery fee", compensationAmount: 20 })).data;
        expect(done.status).toBe("RESOLVED");
        expect(done.compensationApprovedByName).toBe("Kofi Mensah");
        expect((await err(agent.post(`/tickets/${tk.id}/reopen`, {}))).status).toBe(400);
        expect((await agent.post(`/tickets/${tk.id}/reopen`, { reason: "Refund not received" })).data.reopenedCount).toBe(1);
        expect((await err(agent.post(`/tickets/${tk.id}/csat`, { score: 4 }))).status).toBe(409);
    });

    it("agents can only take tickets for themselves", async () => {
        const tk = (await agent.get("/tickets")).data[0];
        expect((await err(agent.post(`/tickets/${tk.id}/assign`, { agentId: "agent-kojo" }))).status).toBe(403);
        expect((await manager.post(`/tickets/${tk.id}/assign`, { agentId: "agent-kojo" })).data.assignedToName).toBe("Kojo Badu");
    });

    it("QA: supervisors only, full scorecard, one review per call; agents acknowledge or dispute their own", async () => {
        const sample = (await manager.get("/qa/sample")).data;
        expect(sample.length).toBeGreaterThan(0);
        expect((await err(agent.get("/qa/sample"))).status).toBe(403);
        const ix = sample.find((i: any) => i.agentId === "agent-esi") ?? sample[0];
        const { QA_FORM } = await import("../utils/ccRules");
        const scores = QA_FORM.map((i) => ({ key: i.key, score: i.weight }));
        expect((await err(manager.post("/qa", { interactionId: ix.id, scores, criticalFail: false, comments: "" }))).status).toBe(400);
        const r = (await manager.post("/qa", { interactionId: ix.id, scores, criticalFail: false, comments: "Clear and polite." })).data;
        expect(r.total).toBe(100);
        expect((await err(manager.post("/qa", { interactionId: ix.id, scores, criticalFail: false, comments: "Again" }))).status).toBe(409);
        if (r.agentId === "agent-esi") {
            expect((await err(agent.post(`/qa/${r.id}/dispute`, {}))).status).toBe(400);
            expect((await agent.post(`/qa/${r.id}/acknowledge`, {})).data.status).toBe("ACKNOWLEDGED");
        }
        // A dispute must be decided by a different supervisor.
        const disputed = (await admin.get("/qa", { params: { status: "DISPUTED" } })).data[0];
        if (disputed) {
            const reviewer = disputed.reviewerName === "Kofi Mensah" ? manager : admin;
            const other = reviewer === manager ? admin : manager;
            expect((await err(reviewer.post(`/qa/${disputed.id}/decide`, { outcome: "UPHELD", note: "Fair" }))).status).toBe(403);
            expect((await other.post(`/qa/${disputed.id}/decide`, { outcome: "UPHELD", note: "The score stands" })).data.status).toBe("UPHELD");
        }
    });

    it("only HQ changes the rules, and bad rules are refused", async () => {
        const s = (await admin.get("/settings")).data;
        expect((await err(manager.put("/settings", s))).status).toBe(403);
        expect((await err(admin.put("/settings", { ...s, retryMinutes: [1] }))).status).toBe(400);
        expect((await admin.put("/settings", { ...s, qaPerAgentWeekly: 4 })).data.qaPerAgentWeekly).toBe(4);
    });

    it("board and reports add up", async () => {
        const b = (await manager.get("/board")).data;
        expect(b.queue.length).toBe(7);
        expect(b.agents.length).toBeGreaterThan(0);
        const now = Date.now();
        const r = (await manager.get("/reports", { params: { from: now - 7 * 86_400_000, to: now } })).data;
        expect(r.total.calls).toBe(r.agents.reduce((t: number, a: any) => t + a.calls, 0));
        expect(r.total.reached).toBeLessThanOrEqual(r.total.calls);
        // An agent's report shows only themselves.
        const mine = (await agent.get("/reports", { params: { from: now - 7 * 86_400_000, to: now } })).data;
        expect(mine.agents.map((a: any) => a.name)).toEqual(["Esi Addo"]);
    });

    it("templates reject unknown fields; only supervisors edit scripts", async () => {
        expect((await err(manager.post("/templates", { name: "x", channel: "SMS", body: "Hi {{nmae}}" }))).status).toBe(400);
        expect((await err(agent.post("/articles", { kind: "ANSWER", title: "x", body: "y", tags: [] }))).status).toBe(403);
        const found = (await agent.get("/articles", { params: { q: "storage" } })).data;
        expect(found.length).toBeGreaterThan(0);
    });
});
