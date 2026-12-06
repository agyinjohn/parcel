import { describe, expect, it } from "vitest";
import {
    DAY_MS, DEFAULT_SCORECARDS, attendanceStatusOf, attendanceSummary, autoClearance, backupReadiness, clearanceOutstanding, disciplinaryDecisionProblems,
    fileCompleteness, leaveBalance, leaveProblems, minutesLate, pipProblems, probationDecisionProblems, probationSchedule, recognitionProblems, requiredFileDocs,
    reviewProblems, reviewTotal, scorecardFor, scorecardProblems, signOffProblems, trainingState, untrainedControlled, workingDays, type Probation, type TrainingRecord,
} from "./peopleRules";

const NOW = new Date("2026-12-07T10:00:00").getTime();
const done = (over: Partial<TrainingRecord> = {}): TrainingRecord => ({
    id: "t", employeeId: "e", competency: "cash_collection",
    explainedAt: NOW - 10 * DAY_MS, demonstratedAt: NOW - 9 * DAY_MS, supervisedPracticeAt: NOW - 8 * DAY_MS, assessedAt: NOW - 7 * DAY_MS,
    assessmentScore: 90, assessmentPassed: true, authorizedAt: NOW - 7 * DAY_MS, refresherDueOn: NOW + 300 * DAY_MS, ...over,
});

describe("scorecards (Appendices C–E)", () => {
    it("all default scorecards total 100", () => DEFAULT_SCORECARDS.forEach((c) => expect(scorecardProblems(c)).toEqual([])));
    it("rider scorecard matches Appendix D", () =>
        expect(scorecardFor("RIDER")!.dimensions.map((d) => d.weight)).toEqual([25, 20, 20, 15, 10, 5, 5]));
    it("rejects weights that don't total 100", () => {
        const c = { ...scorecardFor("RIDER")!, dimensions: scorecardFor("RIDER")!.dimensions.map((d, i) => (i === 0 ? { ...d, weight: 30 } : d)) };
        expect(scorecardProblems(c)[0]).toContain("105");
    });
    it("adds up a review and needs evidence for low scores", () => {
        const card = scorecardFor("RIDER")!;
        const scores = card.dimensions.map((d) => ({ key: d.key, score: d.weight, evidence: "" }));
        expect(reviewTotal(card, scores)).toEqual({ total: 100, missing: 0, band: "Excellent" });
        scores[2] = { key: "cash", score: 4, evidence: "" };
        expect(reviewProblems(card, { scores })).toEqual(['Give the evidence for the low score on "Cash reconciliation"']);
        expect(reviewTotal(card, scores).total).toBe(84);
    });
    it("won't recognise someone with an integrity issue or an open disciplinary case", () => {
        expect(recognitionProblems({ total: 95, minScore: 85, integrityFlag: null, openCases: [] })).toEqual([]);
        expect(recognitionProblems({ total: 95, minScore: 85, integrityFlag: "Cash short twice", openCases: [{ kind: "DISCIPLINARY", status: "OPEN" }] })).toHaveLength(2);
    });
});

describe("personnel file (Appendix A)", () => {
    it("riders also need a licence and guarantor; interns get an assignment letter, not a contract", () => {
        expect(requiredFileDocs("RIDER", "PERMANENT")).toEqual(expect.arrayContaining(["DRIVING_LICENCE", "GUARANTOR", "SSNIT", "CONTRACT"]));
        const intern = requiredFileDocs("FRONTDESK", "INTERN");
        expect(intern).toContain("ASSIGNMENT_LETTER");
        expect(intern).not.toContain("CONTRACT");
    });
    it("expired documents don't count", () => {
        const f = fileCompleteness("CALLER", "CASUAL", [{ type: "GHANA_CARD", expiresOn: NOW - DAY_MS }, { type: "CV" }], NOW);
        expect(f.missing).toContain("GHANA_CARD");
        expect(f.have).toBe(1);
    });
});

describe("training first (HR-010, Appendix G)", () => {
    it("follows explain → demonstrate → supervise → assess → sign off", () => {
        expect(trainingState(undefined, NOW)).toBe("NOT_STARTED");
        expect(trainingState(done({ authorizedAt: null, assessedAt: null, assessmentPassed: null, assessmentScore: null }), NOW)).toBe("IN_TRAINING");
        expect(trainingState(done({ authorizedAt: null, assessmentPassed: false, assessmentScore: 60 }), NOW)).toBe("RETRAIN");
        expect(trainingState(done({ authorizedAt: null }), NOW)).toBe("READY_TO_AUTHORISE");
        expect(trainingState(done(), NOW)).toBe("AUTHORISED");
        expect(trainingState(done({ refresherDueOn: NOW + 10 * DAY_MS }), NOW)).toBe("REFRESHER_DUE");
        expect(trainingState(done({ refresherDueOn: NOW - DAY_MS }), NOW)).toBe("LAPSED");
    });
    it("attendance alone can't be signed off", () => {
        const p = signOffProblems(done({ demonstratedAt: null, supervisedPracticeAt: null, assessedAt: null, assessmentScore: null, authorizedAt: null }), 80);
        expect(p).toEqual(["Demonstrate the task", "Record supervised practice", "Record the practical assessment"]);
    });
    it("needs the pass mark and the steps in order", () => {
        expect(signOffProblems(done({ assessmentScore: 70 }), 80)[0]).toContain("below the pass mark");
        expect(signOffProblems(done({ demonstratedAt: NOW - 11 * DAY_MS }), 80)[0]).toContain("out of order");
    });
    it("lists controlled competencies a rider can't yet do alone", () => {
        const recs = [done({ competency: "cash_collection" }), done({ competency: "parcel_custody" }), done({ competency: "pod" })];
        expect(untrainedControlled("RIDER", recs, NOW).map((c) => c.key)).toEqual(["safe_riding", "data_privacy"]);
    });
    it("a backup is ready only when signed off on every controlled task of the role", () => {
        expect(backupReadiness("FRONTDESK", null, NOW)).toBe("NONE");
        expect(backupReadiness("FRONTDESK", [done({ competency: "intake" })], NOW)).toBe("DEVELOPING");
        expect(backupReadiness("FRONTDESK", ["parcel_custody", "intake", "counter_cash", "data_privacy"].map((c) => done({ competency: c })), NOW)).toBe("READY");
    });
});

describe("probation (Appendix B)", () => {
    const p: Probation = { employeeId: "e", startOn: NOW - 30 * DAY_MS, endOn: NOW + 60 * DAY_MS, checkIns: [{ key: "w2", at: NOW - 16 * DAY_MS, ratings: { Integrity: "MEETS" }, notes: "" }] };
    it("schedules the week-2, week-4, month-2 and month-3 check-ins", () => {
        expect(probationSchedule(p, NOW).map((c) => c.state)).toEqual(["DONE", "DUE", "UPCOMING", "UPCOMING"]);
    });
    it("won't decide without the earlier check-ins or reasons, and separation needs a recorded concern", () => {
        expect(probationDecisionProblems(p, "CONFIRM", "")).toHaveLength(2);
        const full = { ...p, checkIns: ["w2", "w4", "m2"].map((key) => ({ key, at: NOW, ratings: { Attendance: "MEETS" as const }, notes: "" })) };
        expect(probationDecisionProblems(full, "CONFIRM", "Reliable")).toEqual([]);
        expect(probationDecisionProblems(full, "SEPARATE", "Not suitable")[0]).toContain("surprise");
    });
});

describe("attendance and leave", () => {
    it("is late after the grace period", () => {
        const at = new Date("2026-12-07T07:45:00").getTime();
        expect(minutesLate("2026-12-07", "07:30", at)).toBe(15);
        expect(attendanceStatusOf("2026-12-07", "07:30", at, 10, false)).toBe("LATE");
        expect(attendanceStatusOf("2026-12-07", "07:30", at, 20, false)).toBe("PRESENT");
        expect(attendanceStatusOf("2026-12-07", "07:30", null, 10, false)).toBe("ABSENT");
        expect(attendanceStatusOf("2026-12-07", "07:30", null, 10, true)).toBe("ON_LEAVE");
    });
    it("summarises attendance and punctuality, ignoring days off and leave", () => {
        const s = attendanceSummary([{ status: "PRESENT" }, { status: "LATE" }, { status: "ABSENT" }, { status: "ON_LEAVE" }, { status: "OFF" }]);
        expect(s).toMatchObject({ expected: 3, present: 2, late: 1, absent: 1 });
        expect(s.attendanceRate).toBeCloseTo(2 / 3);
        expect(s.punctualityRate).toBe(0.5);
    });
    it("counts working days without Sundays and public holidays", () => {
        expect(workingDays("2026-12-21", "2026-12-27", { workSaturday: true, holidays: ["2026-12-25", "2026-12-26"] })).toBe(4);
        expect(workingDays("2026-12-21", "2026-12-27", { workSaturday: false })).toBe(5);
    });
    it("checks balance, notice and cover", () => {
        const bal = leaveBalance(15, 2, [{ type: "ANNUAL", status: "APPROVED", days: 10 }, { type: "SICK", status: "APPROVED", days: 3 }, { type: "ANNUAL", status: "PENDING", days: 2 }]);
        expect(bal).toMatchObject({ used: 10, pending: 2, left: 7 });
        const p = leaveProblems({ type: "ANNUAL", from: "2026-12-09", to: "2026-12-18", days: 8, coverEmployeeId: null, reason: "" }, bal.left, 7, "2026-12-07");
        expect(p).toEqual(["Only 7 days of annual leave left", "Annual leave needs 7 days' notice", "Name who covers your work"]);
    });
});

describe("cases", () => {
    it("allegation is not proof: needs response, evidence, reasons, and HQ for dismissal", () => {
        expect(disciplinaryDecisionProblems({ employeeResponse: null, notes: [] }, "DISMISSAL", "", false)).toHaveLength(4);
        expect(disciplinaryDecisionProblems({ employeeResponse: "I deny it", notes: [{ at: 1, text: "CCTV", kind: "EVIDENCE" }] }, "WRITTEN_WARNING", "Seen on CCTV", false)).toEqual([]);
        expect(disciplinaryDecisionProblems({ employeeResponse: null, notes: [] }, "NO_CASE", "No evidence", false, "Refused to attend twice")).toEqual([]);
    });
    it("a PIP needs a standard, support and measurable checkpoints", () => {
        expect(pipProblems({ summary: "Late", standard: "", support: "", checkpoints: [] })).toHaveLength(3);
    });
});

describe("clearance (transfer and exit)", () => {
    const a = { openParcels: 2, cashOutstanding: 120, vehicleOut: "MM-MC-001", keysOut: 0, openFuelAdvances: 0 };
    it("ticks what the system can see", () => expect(autoClearance(a, false)).toEqual({ parcels: false, cash: false, vehicle: false, keys: true, fuel: true, access: false }));
    it("exit clearance needs uniform and final pay; a transfer doesn't", () => {
        const doneMap = { ...autoClearance({ ...a, openParcels: 0, cashOutstanding: 0, vehicleOut: null }, true), devices: true };
        expect(clearanceOutstanding(doneMap, {}, false)).toEqual([]);
        expect(clearanceOutstanding(doneMap, {}, true).map((i) => i.key)).toEqual(["uniform", "final_pay"]);
        expect(clearanceOutstanding(doneMap, { uniform: "Lost in accident, police report attached" }, true).map((i) => i.key)).toEqual(["final_pay"]);
    });
});
