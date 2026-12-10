import { describe, expect, it } from "vitest";
import {
    DEFAULT_CC_SETTINGS, DISPOSITIONS, HOUR_MS, MIN_MS, QA_FORM, dispositionProblems, dispositionsFor, isWorkable, kpisOf, nextCallingTime, nextRetry, normPhone,
    qaProblems, qaTotal, renderTemplate, resolveProblems, searchArticles, settingsProblems, slaState, firstResponseState, smsSegments, taskPriority, templateProblems,
    ticketDeadlines, ticketProblems, unfilledFields, withinCallingHours, type Article, type CcTask, type Interaction, type Ticket,
} from "./ccRules";

const at = (iso: string) => Date.parse(iso);
const S = DEFAULT_CC_SETTINGS;
const task = (p: Partial<CcTask> = {}): CcTask => ({
    id: "t1", kind: "PRE_DELIVERY", status: "OPEN", customerName: "Ama", phone: "0240000000", officeId: "o1", reason: "", createdAt: at("2026-12-07T09:00:00Z"),
    dueAt: at("2026-12-07T09:00:00Z"), attempts: 0, ...p,
});

describe("queue priority", () => {
    const now = at("2026-12-07T12:00:00Z");
    it("puts failed deliveries above confirmations, and urgent complaints above both", () => {
        const failed = taskPriority(task({ kind: "FAILED_DELIVERY" }), now).score;
        const pre = taskPriority(task({ kind: "PRE_DELIVERY" }), now).score;
        const urgent = taskPriority(task({ kind: "TICKET", ticketPriority: "URGENT" }), now).score;
        expect(failed).toBeGreaterThan(pre);
        expect(urgent).toBeGreaterThan(failed);
    });
    it("raises late work (capped) and cash to collect, and says why", () => {
        const onTime = taskPriority(task({ kind: "CALLBACK", dueAt: now }), now);
        const late = taskPriority(task({ kind: "CALLBACK", dueAt: now - 2 * HOUR_MS }), now);
        const veryLate = taskPriority(task({ kind: "CALLBACK", dueAt: now - 48 * HOUR_MS }), now);
        expect(late.score).toBeGreaterThan(onTime.score);
        expect(veryLate.score - onTime.score).toBe(25);
        expect(late.reasons.join()).toContain("overdue");
        const cod = taskPriority(task({ codAmount: 800 }), now);
        expect(cod.score).toBe(taskPriority(task(), now).score + 10);
        expect(cod.reasons.join()).toContain("GHS 800");
    });
});

describe("calling hours and retries (Accra = UTC)", () => {
    it("knows calling hours", () => {
        expect(withinCallingHours(at("2026-12-07T08:00:00Z"), S.callingHours)).toBe(true);
        expect(withinCallingHours(at("2026-12-07T19:00:00Z"), S.callingHours)).toBe(false);
        expect(withinCallingHours(at("2026-12-07T07:59:00Z"), S.callingHours)).toBe(false);
    });
    it("moves a time into calling hours", () => {
        expect(nextCallingTime(at("2026-12-07T06:00:00Z"), S.callingHours)).toBe(at("2026-12-07T08:00:00Z"));
        expect(nextCallingTime(at("2026-12-07T20:00:00Z"), S.callingHours)).toBe(at("2026-12-08T08:00:00Z"));
        expect(nextCallingTime(at("2026-12-07T10:00:00Z"), S.callingHours)).toBe(at("2026-12-07T10:00:00Z"));
    });
    it("retries 30 min, 2 h, then next morning, then stops", () => {
        const now = at("2026-12-07T17:00:00Z");
        expect(nextRetry(1, now, S)).toBe(now + 30 * MIN_MS);
        expect(nextRetry(2, now, S)).toBe(at("2026-12-08T08:00:00Z"));
        expect(nextRetry(4, now, S)).toBeNull();
    });
    it("isn't workable while waiting, outside hours, or held by someone else", () => {
        const now = at("2026-12-07T10:00:00Z");
        expect(isWorkable(task(), now, "me", S)).toBe(true);
        expect(isWorkable(task({ notBefore: now + MIN_MS }), now, "me", S)).toBe(false);
        expect(isWorkable(task(), at("2026-12-07T21:00:00Z"), "me", S)).toBe(false);
        expect(isWorkable(task({ claimedById: "other", claimedAt: now - 5 * MIN_MS }), now, "me", S)).toBe(false);
        expect(isWorkable(task({ claimedById: "other", claimedAt: now - 20 * MIN_MS }), now, "me", S)).toBe(true);
        expect(isWorkable(task({ claimedById: "me", claimedAt: now }), now, "me", S)).toBe(true);
        expect(isWorkable(task({ status: "DONE" }), now, "me", S)).toBe(false);
    });
});

describe("call outcomes", () => {
    const now = at("2026-12-07T10:00:00Z");
    it("offers only outcomes that fit the work", () => {
        expect(dispositionsFor("FOLLOW_UP").map((d) => d.code)).toContain("CONFIRMED_RECEIVED");
        expect(dispositionsFor("PRE_DELIVERY").map((d) => d.code)).not.toContain("CONFIRMED_RECEIVED");
        expect(dispositionsFor("TICKET").map((d) => d.code)).toContain("TICKET_UPDATE");
        expect(dispositionProblems("PRE_DELIVERY", { code: "CONFIRMED_RECEIVED" }, now, S).code).toBeTruthy();
        // Every kind has the not-reached outcomes.
        for (const k of ["FAILED_DELIVERY", "TICKET", "CALLBACK", "ADDRESS_FIX", "PRE_DELIVERY", "STORAGE_REMINDER", "FOLLOW_UP", "INBOUND"] as const)
            expect(dispositionsFor(k).some((d) => d.code === "NO_ANSWER")).toBe(true);
        expect(DISPOSITIONS.every((d) => d.effect.length > 10)).toBe(true);
    });
    it("asks for the fields each outcome needs", () => {
        expect(dispositionProblems("PRE_DELIVERY", {}, now, S).code).toBeTruthy();
        expect(dispositionProblems("PRE_DELIVERY", { code: "CONFIRMED_HOME" }, now, S).deliveryDate).toBeTruthy();
        expect(dispositionProblems("PRE_DELIVERY", { code: "CONFIRMED_HOME", fields: { deliveryDate: "2026-12-06" } }, now, S).deliveryDate).toContain("past");
        expect(dispositionProblems("PRE_DELIVERY", { code: "CONFIRMED_HOME", fields: { deliveryDate: "2026-12-07" } }, now, S)).toEqual({});
        expect(dispositionProblems("PRE_DELIVERY", { code: "NO_ANSWER" }, now, S)).toEqual({});
        expect(dispositionProblems("FOLLOW_UP", { code: "COMPLAINT", fields: { complaint: "late" } }, now, S).complaintCategory).toBeTruthy();
    });
    it("keeps callbacks in the future and inside calling hours", () => {
        expect(dispositionProblems("CALLBACK", { code: "CALLBACK_REQUESTED", fields: { callbackAt: "2026-12-07T09:00:00Z" } }, now, S).callbackAt).toContain("future");
        expect(dispositionProblems("CALLBACK", { code: "CALLBACK_REQUESTED", fields: { callbackAt: "2026-12-07T21:00:00Z" } }, now, S).callbackAt).toContain("calling hours");
        expect(dispositionProblems("CALLBACK", { code: "CALLBACK_REQUESTED", fields: { callbackAt: "2026-12-07T15:00:00Z" } }, now, S)).toEqual({});
    });
});

const ticket = (p: Partial<Ticket> = {}): Ticket => ({
    id: "k1", ref: "CC-1", category: "DELAY", priority: "NORMAL", status: "OPEN", summary: "Late", customerName: "Ama", phone: "0240000000", channel: "CALL", officeId: "o1",
    openedAt: at("2026-12-07T08:00:00Z"), firstResponseDueAt: at("2026-12-07T12:00:00Z"), resolveDueAt: at("2026-12-10T08:00:00Z"), reopenedCount: 0, notes: [], ...p,
});

describe("complaints", () => {
    it("sets deadlines by priority", () => {
        const d = ticketDeadlines("URGENT", at("2026-12-07T08:00:00Z"), S);
        expect(d.firstResponseDueAt).toBe(at("2026-12-07T08:30:00Z"));
        expect(d.resolveDueAt).toBe(at("2026-12-08T08:00:00Z"));
    });
    it("flags at-risk at 75% of the time, then breached; met when resolved in time", () => {
        const t = ticket({ openedAt: at("2026-12-07T08:00:00Z"), resolveDueAt: at("2026-12-07T12:00:00Z") });
        expect(slaState(t, at("2026-12-07T10:00:00Z"))).toBe("OK");
        expect(slaState(t, at("2026-12-07T11:10:00Z"))).toBe("AT_RISK");
        expect(slaState(t, at("2026-12-07T12:01:00Z"))).toBe("BREACHED");
        expect(slaState({ ...t, status: "RESOLVED", resolvedAt: at("2026-12-07T11:00:00Z") }, at("2026-12-08T00:00:00Z"))).toBe("MET");
        expect(firstResponseState({ firstResponseAt: null, firstResponseDueAt: at("2026-12-07T09:00:00Z") }, at("2026-12-07T09:30:00Z"))).toBe("BREACHED");
    });
    it("checks a new ticket", () => {
        expect(Object.keys(ticketProblems({}))).toEqual(expect.arrayContaining(["category", "summary", "phone", "customerName"]));
        expect(ticketProblems({ category: "DELAY", summary: "The parcel is three days late and nobody called", phone: "0240000000", customerName: "Ama" })).toEqual({});
    });
    it("resolution rules: contact first, supervisor for money, evidence before rejecting a not-received claim", () => {
        const opts = { isSupervisor: false, contactedCustomer: true };
        expect(resolveProblems(ticket(), { code: "EXPLAINED", note: "Told them" }, { ...opts, contactedCustomer: false }).join()).toContain("Contact the customer");
        expect(resolveProblems(ticket(), { code: "DUPLICATE", note: "Same as CC-2" }, { ...opts, contactedCustomer: false })).toEqual([]);
        expect(resolveProblems(ticket(), { code: "REFUNDED", note: "Refund", compensationAmount: 20 }, opts).join()).toContain("supervisor");
        expect(resolveProblems(ticket(), { code: "REFUNDED", note: "Refund" }, { ...opts, isSupervisor: true }).join()).toContain("amount");
        expect(resolveProblems(ticket(), { code: "REFUNDED", note: "Refund", compensationAmount: 20 }, { ...opts, isSupervisor: true })).toEqual([]);
        const nr = ticket({ category: "NOT_RECEIVED" });
        expect(resolveProblems(nr, { code: "NO_FAULT_FOUND", note: "Delivered" }, opts).join()).toContain("evidence");
        expect(resolveProblems({ ...nr, notes: [{ at: 1, text: "Checked POD photo and GPS at the door", internal: true }] }, { code: "NO_FAULT_FOUND", note: "Delivered" }, opts)).toEqual([]);
    });
});

describe("call quality", () => {
    const full = QA_FORM.map((i) => ({ key: i.key, score: i.weight }));
    it("totals to 100 and a critical failure scores 0", () => {
        expect(qaTotal(full, false)).toBe(100);
        expect(qaTotal(full, true)).toBe(0);
        expect(qaTotal(full.map((s) => ({ ...s, score: s.score + 50 })), false)).toBe(100);
    });
    it("needs comments, notes on low scores, and scores within range", () => {
        expect(qaProblems({ scores: full, criticalFail: false, comments: "" }).join()).toContain("coaching");
        const low = full.map((s) => (s.key === "accuracy" ? { ...s, score: 5 } : s));
        expect(qaProblems({ scores: low, criticalFail: false, comments: "ok" }).join()).toContain("Accuracy");
        expect(qaProblems({ scores: low.map((s) => (s.key === "accuracy" ? { ...s, note: "Wrong fee" } : s)), criticalFail: false, comments: "ok" })).toEqual([]);
        expect(qaProblems({ scores: full.map((s) => (s.key === "verify" ? { ...s, score: 11 } : s)), criticalFail: false, comments: "ok" }).join()).toContain("out of 10");
    });
});

describe("messages", () => {
    it("fills fields and leaves unknown ones visible", () => {
        const t = renderTemplate("Hi {{customerName}}, parcel {{parcelId}} at {{stationName}}", { customerName: "Ama", parcelId: "P1" });
        expect(t).toBe("Hi Ama, parcel P1 at {{stationName}}");
        expect(unfilledFields(t)).toEqual(["stationName"]);
    });
    it("counts SMS parts (GSM 160/153, Unicode 70/67)", () => {
        expect(smsSegments("a".repeat(160))).toBe(1);
        expect(smsSegments("a".repeat(161))).toBe(2);
        expect(smsSegments("✓".repeat(71))).toBe(2);
    });
    it("rejects unknown fields in a template", () => {
        expect(templateProblems({ name: "x", body: "Hi {{nmae}}" }).body).toContain("{{nmae}}");
        expect(templateProblems({ name: "x", body: "Hi {{customerName}}" })).toEqual({});
    });
});

describe("other helpers", () => {
    it("ranks title matches above body matches", () => {
        const a = (id: string, title: string, body: string): Article => ({ id, kind: "ANSWER", title, body, tags: [], updatedAt: 0 });
        const r = searchArticles([a("1", "Opening hours", "storage charges apply"), a("2", "Storage charges", "per day")], "storage");
        expect(r.map((x) => x.id)).toEqual(["2", "1"]);
        expect(searchArticles([a("1", "x", "y")], "")).toHaveLength(1);
    });
    it("validates settings", () => {
        expect(settingsProblems(S)).toEqual({});
        expect(settingsProblems({ ...S, callingHours: { start: "19:00", end: "08:00" } }).callingHours).toBeTruthy();
        expect(settingsProblems({ ...S, retryMinutes: [2] }).retryMinutes).toBeTruthy();
        expect(settingsProblems({ ...S, sla: { ...S.sla, LOW: { firstResponseMinutes: 600, resolveHours: 5 } } }).sla).toBeTruthy();
    });
    it("normalises Ghana numbers", () => {
        expect(normPhone("+233 24 000 0000")).toBe("0240000000");
        expect(normPhone("240000000")).toBe("0240000000");
        expect(normPhone("024-000-0000")).toBe("0240000000");
    });
    it("computes KPIs: reach, handle time, first-contact resolution", () => {
        const ix = (p: Partial<Interaction>): Interaction => ({ id: Math.random().toString(), direction: "OUTBOUND", channel: "CALL", phone: "0", agentId: "a", agentName: "A", startedAt: 0, endedAt: 60_000, ...p });
        const k = kpisOf([
            ix({ taskId: "1", reached: true, startedAt: 0, endedAt: 120_000 }),
            ix({ taskId: "2", reached: false, startedAt: 0 }), ix({ taskId: "2", reached: true, startedAt: 1000, endedAt: 61_000 }),
            ix({ taskId: "3", reached: false }),
            ix({ channel: "SMS" }),
        ]);
        expect(k.calls).toBe(4);
        expect(k.contacts).toBe(5);
        expect(k.reachRate).toBe(0.5);
        expect(k.firstContactResolution).toBe(0.5);
        expect(k.avgHandleSec).toBe(75);
    });
});
