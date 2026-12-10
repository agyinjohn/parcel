import { describe, expect, it } from "vitest";
import {
    DAY_MS, DEFAULT_SCORECARDS, attendanceStatusOf, attendanceSummary, autoClearance, backupReadiness, clearanceOutstanding, disciplinaryDecisionProblems,
    fileCompleteness, leaveBalance, leaveProblems, minutesLate, pipProblems, probationDecisionProblems, probationSchedule, recognitionProblems, requiredFileDocs,
    reviewProblems, reviewTotal, scorecardFor, scorecardProblems, signOffProblems, trainingState, untrainedControlled, workingDays, type Probation, type TrainingRecord,
    attendanceConcern, attendanceReportProblems, availabilityProblem, backupTestDue, calibration, endAssessmentProblems, kpiPlanProblems, needPriority,
    payAdjustmentProblems, pipCloseProblems, probationTargetProblem, recentGrievance, reviewStartProblems,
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
        expect(probationDecisionProblems(p, "CONFIRM", "")).toHaveLength(3);
        expect(probationDecisionProblems(p, "CONFIRM", "")[0]).toContain("Phase 1 and Phase 2 targets");
        const full = { ...p, phase1Targets: "Signed off by week 4", phase2Targets: "20 deliveries a day alone", checkIns: ["w2", "w4", "m2"].map((key) => ({ key, at: NOW, ratings: { Attendance: "MEETS" as const }, notes: "" })) };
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

describe("availability gate (parcel assignment)", () => {
    const base = { name: "Kwame", status: "CONFIRMED" as const, accessActive: true };
    const ctx = { today: "2026-12-07", leave: [] as { from: string; to: string; status: "APPROVED" | "PENDING"; type: "ANNUAL" }[] };
    it("lets an active employee work", () => expect(availabilityProblem(base, ctx)).toBeNull());
    it("blocks leavers, archived files, suspensions and people who haven't started", () => {
        for (const status of ["SEPARATED", "ARCHIVED", "EXIT_CLEARANCE", "SUSPENDED", "PRE_START", "ON_LEAVE"] as const) expect(availabilityProblem({ ...base, status }, ctx)).not.toBeNull();
    });
    it("blocks approved leave today but not pending leave", () => {
        expect(availabilityProblem(base, { ...ctx, leave: [{ from: "2026-12-05", to: "2026-12-09", status: "APPROVED", type: "ANNUAL" }] })).toContain("leave");
        expect(availabilityProblem(base, { ...ctx, leave: [{ from: "2026-12-05", to: "2026-12-09", status: "PENDING", type: "ANNUAL" }] })).toBeNull();
    });
    it("blocks after the final day and when access is off", () => {
        expect(availabilityProblem(base, { ...ctx, finalDay: "2026-12-06" })).toContain("final day");
        expect(availabilityProblem({ ...base, accessActive: false }, ctx)).toContain("access");
    });
});

describe("reporting late or absent (HR-012)", () => {
    it("needs a reason, a time for late, and today or the coming week", () => {
        expect(attendanceReportProblems({ date: "2026-12-07", kind: "LATE", reason: "Bike puncture", expectedAt: "09:00" }, "2026-12-07")).toEqual([]);
        expect(attendanceReportProblems({ date: "2026-12-06", kind: "LATE", reason: "", expectedAt: null }, "2026-12-07")).toHaveLength(3);
        expect(attendanceReportProblems({ date: "2026-12-20", kind: "ABSENT", reason: "Trip" }, "2026-12-07")[0]).toContain("leave");
    });
    it("flags repeated unexplained absences or lates, not ones reported in advance", () => {
        const absent = (reported: boolean) => ({ status: "ABSENT" as const, reported: reported ? { kind: "ABSENT" as const, reason: "Sick", at: 1 } : undefined, reason: null });
        expect(attendanceConcern([absent(true), absent(true), absent(true)], { absences: 3, lates: 4 }).flagged).toBe(false);
        expect(attendanceConcern([absent(false), absent(false), absent(false)], { absences: 3, lates: 4 })).toMatchObject({ unexplained: 3, flagged: true });
        expect(attendanceConcern(Array(4).fill({ status: "LATE" }), { absences: 3, lates: 4 }).flagged).toBe(true);
    });
});

describe("probation targets and assignments (HR-011, HR-023)", () => {
    it("check-ins need the phase targets first", () => {
        expect(probationTargetProblem({}, "w2")).toContain("Phase 1");
        expect(probationTargetProblem({ phase1Targets: "x" }, "m2")).toContain("Phase 2");
        expect(probationTargetProblem({ phase1Targets: "x", phase2Targets: "y" }, "m3")).toBeNull();
    });
    it("an end-of-assignment assessment needs objectives, a verdict and evidence", () => {
        expect(endAssessmentProblems({}, null)).toHaveLength(4);
        expect(endAssessmentProblems({ outcome: "SUITABLE", objectivesMet: "MET", note: "Strong" }, "Learn intake")).toEqual([]);
    });
});

describe("KPIs, reviews and calibration (HR-015/016)", () => {
    const card = scorecardFor("RIDER")!;
    it("a KPI plan needs a target for every dimension", () => {
        expect(kpiPlanProblems(card, { period: "2026-Q4", targets: [] })[0]).toContain("Write the target");
        expect(kpiPlanProblems(card, { period: "2026-Q4", targets: card.dimensions.map((d) => ({ key: d.key, target: "x" })) })).toEqual([]);
        expect(kpiPlanProblems(card, { period: "soon", targets: card.dimensions.map((d) => ({ key: d.key, target: "x" })) })).toEqual(["Choose the period"]);
    });
    it("a review needs an agreed plan or a reason", () => {
        expect(reviewStartProblems(true)).toEqual([]);
        expect(reviewStartProblems(false, "Joined mid-quarter")).toEqual([]);
        expect(reviewStartProblems(false, " ")).toHaveLength(1);
    });
    it("flags stations scoring the same role far from the rest", () => {
        const rows = [
            { role: "RIDER" as const, officeId: "a", officeName: "A", total: 92 }, { role: "RIDER" as const, officeId: "a", officeName: "A", total: 90 },
            { role: "RIDER" as const, officeId: "b", officeName: "B", total: 70 }, { role: "RIDER" as const, officeId: "b", officeName: "B", total: 72 },
        ];
        const [r] = calibration(rows);
        expect(r.avg).toBe(81);
        expect(r.stations.map((s) => [s.officeId, s.outlier])).toEqual([["a", true], ["b", true]]);
        expect(calibration(rows.slice(0, 2))[0].stations[0].outlier).toBe(false);
    });
    it("won't reward a high total with weak cash handling (HR-019)", () => {
        const scores = card.dimensions.map((d) => ({ key: d.key, score: d.weight, evidence: "" }));
        scores[2] = { key: "cash", score: 10, evidence: "short twice" };
        const p = recognitionProblems({ total: 90, minScore: 85, openCases: [], card, scores });
        expect(p).toHaveLength(1);
        expect(p[0]).toContain("10/20");
    });
});

describe("closing a performance plan (HR-017)", () => {
    const now = NOW;
    const cp = (result?: "MET" | "NOT_MET") => ({ dueOn: now - DAY_MS, target: "On time 9/10", result: result ?? null });
    it("met or escalated needs every checkpoint result and a summary", () => {
        expect(pipCloseProblems({ checkpoints: [cp()] }, "MET", "", { now })).toHaveLength(2);
        expect(pipCloseProblems({ checkpoints: [cp("MET")] }, "MET", "All met", { now })).toEqual([]);
    });
    it("extends once, with a new checkpoint", () => {
        expect(pipCloseProblems({ checkpoints: [cp("NOT_MET")] }, "EXTENDED", "More time", { now })).toEqual(["Add the new checkpoint: a date and a measurable target"]);
        const extendedOnce = { checkpoints: [cp("NOT_MET")], notes: [{ at: 1, text: "Plan extended to Jan", kind: "DECISION" as const }] };
        expect(pipCloseProblems(extendedOnce, "EXTENDED", "Again", { now, newCheckpoint: { dueOn: now + DAY_MS, target: "x" } })[0]).toContain("already been extended");
    });
});

describe("retaliation watch, training needs, pay, backups", () => {
    it("finds a grievance raised in the last year", () => {
        const cases = [{ kind: "GRIEVANCE" as const, employeeId: "e", openedAt: NOW - 400 * DAY_MS, ref: "G-1" }, { kind: "GRIEVANCE" as const, employeeId: "e", openedAt: NOW - 30 * DAY_MS, ref: "G-2" }];
        expect(recentGrievance(cases, "e", NOW)?.ref).toBe("G-2");
        expect(recentGrievance(cases.slice(0, 1), "e", NOW)).toBeNull();
    });
    it("controlled skills with gaps are high priority", () => {
        const n = { competency: "cash_collection", notSignedOff: 1, refresherDue: 0, failedAssessments: 0, signals: [], issuesAfterSignOff: 0 };
        expect(needPriority(n)).toBe("HIGH");
        expect(needPriority({ ...n, competency: "customer_service" })).toBe("MEDIUM");
        expect(needPriority({ ...n, notSignedOff: 0 })).toBe("LOW");
    });
    it("pay adjustments need a reason; overtime needs hours; big deductions warn", () => {
        expect(Object.keys(payAdjustmentProblems({ kind: "OVERTIME", amount: 50, month: "2026-12", reason: "" }).errors)).toEqual(["hours", "reason"]);
        const big = payAdjustmentProblems({ kind: "DEDUCTION", amount: 600, month: "2026-12", reason: "Signed loan agreement" }, 1500);
        expect(big.errors).toEqual({});
        expect(big.warnings).toHaveLength(1);
    });
    it("a backup is due a test after a year or if never tested", () => {
        expect(backupTestDue(null, NOW)).toBe(true);
        expect(backupTestDue(NOW - 100 * DAY_MS, NOW)).toBe(false);
        expect(backupTestDue(NOW - 400 * DAY_MS, NOW)).toBe(true);
    });
});
