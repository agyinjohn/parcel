/**
 * Sample-data answers for the proposed People/HR endpoints (docs/PEOPLE_BACKEND_SPEC.md):
 * /api-admin/people, /api-frontdesk/people (branch manager) and …/people/me (self-service).
 * Enforces the same rules the backend must: training-first sign-off, probation evidence,
 * leave balance, "allegation is not proof", HQ-only grievances and decisions, and clearance.
 */
import {
    DAY_MS, DEFAULT_PEOPLE_SETTINGS, DEVELOPMENTAL_TYPES, HQ_GRIEVANCES, ONBOARDING_ITEMS, PROBATION_CHECKPOINTS, WORKING_STATUSES, addMonths, attendanceStatusOf,
    attendanceSummary, autoClearance, availabilityProblem, backupReadiness, clearanceOutstanding, competenciesFor, competency, disciplinaryDecisionProblems, fileCompleteness,
    leaveBalance, leaveProblems, overlaps, pipProblems, pointsFrom, probationDecisionProblems, probationSchedule, recognitionProblems, requiredFileDocs,
    reviewProblems, reviewTotal, scorecardFor, scorecardProblems, signOffProblems, trainingState, untrainedControlled, workingDays,
    type Accountability, type AttendanceReport, type AttendanceRow, attendanceReportProblems, attendanceConcern, probationTargetProblem, endAssessmentProblems, END_ASSESSMENT_LABEL, DIMENSION_SKILL, COMPETENCIES, type TrainingNeed, type TrainingNeedSignal, type PayAdjustment, payAdjustmentProblems, PAY_ADJUSTMENT_LABEL, kpiPlanProblems, reviewStartProblems, pipCloseProblems, recentGrievance, WATCHED_ACTION_LABEL, PIP_OUTCOME_LABEL, type KpiPlan, type RetaliationWatch, type WatchedAction, type FileDoc, type HrCase, type LeaveRequest, type PeopleSettings, type Probation, type Review, type StaffRole,
    type TrainingRecord, CLEARANCE_ITEMS, accountabilityText, ADMIN_ONLY_OUTCOMES, OUTCOME_LABEL,
} from "../utils/peopleRules";
import type { CriticalRole, Employee, Exit, Movement, PayrollInputRow, SalaryChange, TrainingSession } from "../services/peopleService";
import { fleetState } from "./fleetMock";

type Handler = (ctx: { params: URLSearchParams; body: any; match: RegExpMatchArray; config?: any }) => unknown;
type On = (method: string, pattern: RegExp, handler: Handler) => void;

interface Ctx {
    users: { userId: string; name: string; phoneNumber: string; email?: string; role: string; officeId: string; status?: string }[];
    riders: { userId: string; name: string; phoneNumber: string; officeId: string }[];
    offices: { id: string; name: string }[];
    homeOfficeId: string;
    assignments: { assignmentId: string; riderId: string; status: string; completedAt?: number; payed?: boolean; paymentMethod?: string; parcels: any[] }[];
    fuelRequests: { riderInfo: { riderId: string }; status: string; amount?: number | null }[];
}

const NOW = Date.now();
const iso = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const at = (date: string, hhmm: string, plusMin = 0) => { const [h, m] = hhmm.split(":").map(Number); const d = new Date(`${date}T00:00:00`); d.setHours(h, m + plusMin, 0, 0); return d.getTime(); };
const fail = (status: number, message: string, data?: Record<string, string>) => { throw { status, message, data }; };
const problems = (list: string[]) => { if (list.length) fail(400, list.join(". ") + "."); };

export const peopleState = {
    settings: structuredClone(DEFAULT_PEOPLE_SETTINGS) as PeopleSettings,
    employees: [] as Employee[],
    documents: [] as FileDoc[],
    training: [] as TrainingRecord[],
    probations: [] as Probation[],
    attendance: [] as AttendanceRow[],
    leave: [] as LeaveRequest[],
    reviews: [] as Review[],
    cases: [] as HrCase[],
    movements: [] as Movement[],
    exits: [] as Exit[],
    sessions: [] as TrainingSession[],
    critical: [] as CriticalRole[],
    salary: [] as (SalaryChange & { employeeId: string })[],
    recognitions: [] as { id: string; employeeId: string; employeeName: string; officeId?: string; title: string; reason: string; amount?: number | null; at: number; byName?: string }[],
    timeline: [] as { employeeId: string; at: number; text: string; byName?: string }[],
    carriedOver: {} as Record<string, number>,
    /** Advance notices from staff: late / absent (HR-012). */
    reports: [] as (AttendanceReport & { id: string; employeeId: string; date: string })[],
    kpiPlans: [] as KpiPlan[],
    payAdjustments: [] as PayAdjustment[],
    watch: [] as RetaliationWatch[],
};

let assertTrained: (riderId: string) => void = () => {};
/** Used by the mock assign-parcels endpoint: under the BLOCK training policy, refuses riders not signed off. */
export const peopleCheckAssignable = (riderId: string) => assertTrained(riderId);

export const registerPeople = (on: On, ctx: Ctx) => {
    const S = peopleState;
    const officeName = (id?: string) => ctx.offices.find((o) => o.id === id)?.name ?? "";
    let seq = 100;
    const id = (p: string) => `${p}-${++seq}`;
    const log = (employeeId: string, text: string, byName?: string, when = Date.now()) => S.timeline.unshift({ employeeId, at: when, text, byName });
    const roleOf = (r: string): StaffRole | null => (r === "CALLCENTER" || r === "CALLER" ? "CALLER" : (["RIDER", "FRONTDESK", "MANAGER", "ADMIN"] as const).find((x) => x === r) ?? null);
    const today = iso(NOW);

    // ── Seed: staff ─────────────────────────────────────────────
    const ago = (d: number) => NOW - d * DAY_MS;
    const shiftOf = (role: StaffRole) => (role === "RIDER" ? "07:30" : "08:00");
    const titleOf: Record<StaffRole, string> = { RIDER: "Dispatch rider", FRONTDESK: "Front desk officer", MANAGER: "Branch manager", CALLER: "Customer care agent", ADMIN: "Operations admin" };
    const people: { userId: string | null; name: string; phone: string; email?: string; role: StaffRole; officeId: string; start: number; type?: Employee["employmentType"]; status?: Employee["status"]; end?: number | null; salary: number }[] = [];
    const salaryOf: Record<StaffRole, number> = { RIDER: 1800, FRONTDESK: 2200, MANAGER: 4500, CALLER: 2000, ADMIN: 5500 };
    ctx.users.forEach((u, i) => {
        const role = roleOf(u.role);
        if (!role) return; // vendors, super admin
        const asRider = u.role === "RIDER" ? ctx.riders.find((r) => r.phoneNumber === u.phoneNumber) : undefined;
        const riderId = asRider?.userId ?? u.userId;
        if (people.some((p) => p.userId === riderId)) return;
        // Riders work from the station their deliveries come from.
        people.push({ userId: riderId, name: u.name, phone: u.phoneNumber, email: u.email, role, officeId: asRider?.officeId ?? u.officeId, start: ago(420 + i * 37), salary: salaryOf[role] + (i % 3) * 150 });
    });
    // New and special cases
    const fiifi = people.find((p) => p.userId === "rider-4");
    if (fiifi) { fiifi.start = ago(40); fiifi.status = "PROBATION"; }
    people.push({ userId: null, name: "Adwoa Mensah", phone: "0244118826", role: "FRONTDESK", officeId: ctx.homeOfficeId, start: ago(3), status: "ONBOARDING", type: "FIXED_TERM", end: addMonths(ago(3), 12), salary: 2100 });
    people.push({ userId: "user-nss1", name: "Kojo Badu", phone: "0209931177", role: "CALLER", officeId: ctx.homeOfficeId, start: ago(95), type: "NATIONAL_SERVICE", end: NOW + 45 * DAY_MS, salary: 750 });

    people.forEach((p, i) => {
        const e: Employee = {
            id: `emp-${i + 1}`, userId: p.userId, staffNo: `MM-${String(i + 1).padStart(4, "0")}`, name: p.name, phoneNumber: p.phone, email: p.email ?? null, role: p.role,
            jobTitle: titleOf[p.role], officeId: p.officeId, officeName: officeName(p.officeId), employmentType: p.type ?? "PERMANENT", status: p.status ?? "CONFIRMED",
            startDate: p.start, endDate: p.end ?? null, supervisorId: null, supervisorName: null, shiftStart: shiftOf(p.role), emergencyContact: null,
            monthlySalary: p.salary, allowances: p.role === "RIDER" ? 300 : 0, onboarding: {}, accessActive: !!p.userId && p.status !== "ONBOARDING", createdAt: p.start - 5 * DAY_MS,
        };
        if (DEVELOPMENTAL_TYPES.includes(e.employmentType)) e.objectives = "Learn pre-delivery calls and complaint logging; handle 40 calls a day with correct records by month 2; follow the privacy rules (Vol. 8).";
        S.employees.push(e);
        log(e.id, `Joined as ${e.jobTitle} at ${e.officeName}`, "Abena Owusu", e.startDate);
        S.carriedOver[e.id] = i % 4;
        S.salary.push({ id: id("sal"), employeeId: e.id, at: e.startDate - 5 * DAY_MS, effectiveOn: e.startDate, from: null, to: p.salary, allowancesTo: e.allowances, reason: "Starting salary (contract)", approvedByName: "Abena Owusu" });
    });
    const E = (pred: (e: Employee) => boolean) => S.employees.find(pred)!;
    const manager = E((e) => e.role === "MANAGER" && e.officeId === ctx.homeOfficeId);
    const admin = E((e) => e.role === "ADMIN");
    const kwame = E((e) => e.userId === "rider-1");
    const akosua = E((e) => e.name === "Akosua Boateng");
    const esi = E((e) => e.name === "Esi Addo");
    const adwoa = E((e) => e.name === "Adwoa Mensah");
    const kojoB = E((e) => e.name === "Kojo Badu");
    const fiifiE = S.employees.find((e) => e.userId === "rider-4");
    const elikem = S.employees.find((e) => e.userId === "rider-5");
    const kojoA = S.employees.find((e) => e.userId === "rider-3");
    const yaw = S.employees.find((e) => e.userId === "rider-2");
    S.employees.filter((e) => e.officeId === ctx.homeOfficeId && e.id !== manager.id && e.role !== "ADMIN").forEach((e) => { e.supervisorId = manager.id; e.supervisorName = manager.name; });
    S.employees.filter((e) => e.officeId !== ctx.homeOfficeId || e.role === "MANAGER").forEach((e) => { e.supervisorId = admin.id; e.supervisorName = admin.name; });
    kojoB.supervisorId = esi.id; kojoB.supervisorName = esi.name;
    if (elikem) elikem.status = "NOTICE";

    // Onboarding done for everyone but the newest hire.
    S.employees.forEach((e) => {
        ONBOARDING_ITEMS.forEach((it, k) => {
            if (e.id === adwoa.id && k > 3) return;
            e.onboarding[it.key] = { at: e.startDate + k * 36e5, byName: e.supervisorName ?? manager.name };
        });
    });

    // Personnel files: complete for most; gaps for a few.
    S.employees.forEach((e, i) => {
        requiredFileDocs(e.role, e.employmentType).forEach((t, k) => {
            if ((e.id === adwoa.id && k > 2) || (i % 5 === 3 && t === "GUARANTOR") || (i % 6 === 2 && t === "SSNIT")) return;
            S.documents.push({ id: id("doc"), employeeId: e.id, type: t, url: null, number: t === "GHANA_CARD" ? `GHA-7${String(10203040 + i * 911).slice(0, 8)}-${i % 9}` : t === "SSNIT" ? `C0${30112200 + i * 17}` : null, expiresOn: t === "GHANA_CARD" ? NOW + (900 - i * 30) * DAY_MS : t === "DRIVING_LICENCE" ? NOW + (i === 7 ? 18 : 300) * DAY_MS : null, addedAt: e.startDate, addedByName: "Abena Owusu" });
        });
    });

    // Training: established staff signed off on everything; new and special cases vary.
    const full = (e: Employee, c: string, base: number, over: Partial<TrainingRecord> = {}): TrainingRecord => ({
        id: id("trn"), employeeId: e.id, competency: c, explainedAt: base, demonstratedAt: base + 36e5, supervisedPracticeAt: base + DAY_MS, assessedAt: base + 3 * DAY_MS,
        assessmentScore: 82 + ((base / DAY_MS) % 15 | 0), assessmentPassed: true, authorizedAt: base + 3 * DAY_MS, authorizedByName: e.supervisorName ?? manager.name,
        trainerName: e.role === "RIDER" ? "Kofi Mensah" : "Abena Owusu", refresherDueOn: addMonths(base + 3 * DAY_MS, S.settings.refresherMonths), ...over,
    });
    S.employees.forEach((e) => {
        competenciesFor(e.role).forEach((c, k) => {
            if (e.id === adwoa.id) {
                if (k < 2) S.training.push({ id: id("trn"), employeeId: e.id, competency: c.key, explainedAt: ago(2), demonstratedAt: k === 0 ? ago(1) : null, trainerName: akosua.name });
                return;
            }
            if (fiifiE && e.id === fiifiE.id) {
                if (c.key === "cash_collection") S.training.push({ ...full(e, c.key, ago(30)), authorizedAt: null, authorizedByName: null, refresherDueOn: null, assessmentScore: 88 });
                else if (c.key === "safe_riding") S.training.push({ id: id("trn"), employeeId: e.id, competency: c.key, explainedAt: ago(35), demonstratedAt: ago(34), supervisedPracticeAt: ago(20), assessedAt: ago(19), assessmentScore: 64, assessmentPassed: false, gaps: "Skipped the brake check twice; rode in the wrong lane at Kaneshie", trainerName: manager.name });
                else S.training.push(full(e, c.key, ago(36)));
                return;
            }
            // Refresher spread so the screens have due/lapsed rows.
            const base = ago(330 - ((e.id.length * 7 + k * 31) % 90));
            S.training.push(full(e, c.key, base));
        });
    });
    const kwameCash = S.training.find((t) => t.employeeId === kwame.id && t.competency === "cash_collection");
    if (kwameCash) kwameCash.refresherDueOn = NOW + 20 * DAY_MS;
    const kojoSafe = kojoA && S.training.find((t) => t.employeeId === kojoA.id && t.competency === "safe_riding");
    if (kojoSafe) kojoSafe.refresherDueOn = NOW - 9 * DAY_MS;

    // Probations: Fiifi (rider, day 40), Adwoa (new), Kojo Badu (NSS: assignment, no probation).
    if (fiifiE) {
        S.probations.push({ employeeId: fiifiE.id, startOn: fiifiE.startDate, endOn: addMonths(fiifiE.startDate, 3), checkIns: [
            { key: "w2", at: fiifiE.startDate + 15 * DAY_MS, ratings: { Attendance: "MEETS", "Learning speed": "MEETS", Initiative: "DEVELOPING", "Following instructions": "MEETS", "Customer treatment": "MEETS", Integrity: "MEETS", "Role outputs": "DEVELOPING" }, notes: "Learns routes quickly. Needs to slow down near Kaneshie market.", byName: manager.name },
        ], phase1Targets: "Signed off for parcel custody, POD and cash by week 4. On time every day. Knows the Kaneshie and Dansoman routes.", phase2Targets: "From month 2: 20+ deliveries a day on his own, at least 90% delivered first attempt, no cash shortages, no safety incidents.", targetsUpdatedAt: fiifiE.startDate + DAY_MS, targetsByName: manager.name });
    }
    S.probations.push({ employeeId: adwoa.id, startOn: adwoa.startDate, endOn: addMonths(adwoa.startDate, 3), checkIns: [] });

    // Attendance: last 30 days.
    const workingNow = () => S.employees.filter((e) => WORKING_STATUSES.includes(e.status) && e.role !== "ADMIN");
    for (let d = 30; d >= 0; d--) {
        const date = iso(NOW - d * DAY_MS);
        const dow = new Date(`${date}T00:00:00`).getDay();
        workingNow().forEach((e, k) => {
            if (e.startDate > at(date, "23:59")) return;
            if (dow === 0) return;
            const shift = e.shiftStart ?? S.settings.defaultShiftStart;
            const row: AttendanceRow = { id: id("att"), employeeId: e.id, date, shiftStart: shift, status: "PRESENT", source: e.role === "RIDER" ? "RIDER_ONLINE" : "STAFF_LOGIN" };
            if (dow === 6 && k % 3 === 0) { row.status = "OFF"; S.attendance.push(row); return; }
            const seed = (d * 13 + k * 7) % 23;
            const lateMins = kojoA && e.id === kojoA.id ? (seed % 3 === 0 ? 25 + seed : -5) : seed === 4 ? 18 : seed === 9 ? 35 : -((seed % 10) + 2);
            const absent = seed === 17 || (kojoA && e.id === kojoA.id && seed === 11);
            if (d === 0) {
                // Today: shift may not have started for everyone yet.
                if (NOW < at(date, shift, -20)) return;
                if (absent || (k % 9 === 4)) { row.status = NOW > at(date, shift, S.settings.lateGraceMinutes) ? "ABSENT" : "PRESENT"; if (row.status === "ABSENT") { row.source = null; S.attendance.push(row); } return; }
            }
            if (absent) { row.status = "ABSENT"; row.source = null; S.attendance.push(row); return; }
            row.clockInAt = at(date, shift, lateMins);
            row.clockOutAt = d === 0 ? null : at(date, e.role === "RIDER" ? "18:10" : "17:05", (seed % 5) * 6);
            row.status = attendanceStatusOf(date, shift, row.clockInAt, S.settings.lateGraceMinutes, false);
            S.attendance.push(row);
        });
    }

    // Leave
    const addDays = (t: number, n: number) => iso(t + n * DAY_MS);
    const leave = (e: Employee | undefined, type: LeaveRequest["type"], fromOff: number, toOff: number, status: LeaveRequest["status"], extra: Partial<LeaveRequest> = {}) => {
        if (!e) return;
        const from = addDays(NOW, fromOff), to = addDays(NOW, toOff);
        S.leave.push({ id: id("lv"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, type, from, to, days: workingDays(from, to, { workSaturday: S.settings.workSaturday, holidays: S.settings.publicHolidays }), status, requestedAt: NOW + (fromOff - 14) * DAY_MS, decidedByName: status === "PENDING" ? null : manager.name, decidedAt: status === "PENDING" ? null : NOW + (fromOff - 10) * DAY_MS, ...extra });
    };
    leave(manager, "ANNUAL", -60, -51, "TAKEN", { coverEmployeeId: akosua.id, coverName: akosua.name, handoverNote: "Akosua acting; cash-up keys with her.", decidedByName: admin.name });
    leave(esi, "SICK", -12, -11, "TAKEN", { reason: "Malaria", attachmentUrl: null });
    leave(akosua, "ANNUAL", 16, 22, "PENDING", { reason: "Family visit to Kumasi", coverEmployeeId: adwoa.id, coverName: adwoa.name, handoverNote: "Adwoa covers intake; manager does cash-up." });
    leave(yaw, "ANNUAL", 9, 11, "PENDING", { reason: "Wedding", coverEmployeeId: kwame.id, coverName: kwame.name });
    leave(kwame, "ANNUAL", 30, 34, "APPROVED", { coverEmployeeId: yaw?.id, coverName: yaw?.name, reason: "Christmas break" });

    // Reviews: last quarter final for home-station riders and front desk; this quarter draft for Kwame.
    const q = (t: number) => `${new Date(t).getFullYear()}-Q${Math.floor(new Date(t).getMonth() / 3) + 1}`;
    const lastQ = q(NOW - 92 * DAY_MS);
    S.employees.filter((e) => e.officeId === ctx.homeOfficeId && ["RIDER", "FRONTDESK", "CALLER"].includes(e.role) && e.startDate < NOW - 120 * DAY_MS).forEach((e, k) => {
        const card = scorecardFor(e.role, S.settings.scorecards)!;
        const scores = card.dimensions.map((d, j) => ({ key: d.key, score: Math.round(d.weight * (0.7 + ((k * 3 + j * 5) % 7) / 25) * 10) / 10, evidence: j === 0 ? "From ParcelFlow figures" : "" }));
        S.reviews.push({ id: id("rev"), employeeId: e.id, employeeName: e.name, role: e.role, officeId: e.officeId, period: lastQ, scorecardVersion: card.version, scores, strengths: "Reliable and polite with customers.", gaps: k % 2 ? "Punctuality on Mondays." : "", actions: k % 2 ? "Clock in by 07:30; check-in at end of month." : "Keep it up.", integrityFlag: kojoA && e.id === kojoA.id ? "GHS 40 short on 2 days in October" : null, status: "FINAL", reviewerName: manager.name, createdAt: NOW - 70 * DAY_MS, finalisedAt: NOW - 68 * DAY_MS });
    });

    // Cases
    const caseRef = (k: string) => `${k === "PIP" ? "PIP" : k === "DISCIPLINARY" ? "DIS" : "GRV"}-${String(S.cases.length + 1).padStart(4, "0")}`;
    if (kojoA) S.cases.push({
        id: id("case"), ref: caseRef("PIP"), kind: "PIP", employeeId: kojoA.id, employeeName: kojoA.name, officeId: kojoA.officeId, status: "OPEN", openedAt: ago(20), openedByName: manager.name,
        summary: "Late on 8 of the last 20 working days (25–40 minutes), so the morning dispatch waits.", standard: "Clocked in by 07:40 (shift 07:30 + 10 minutes grace) on every working day.",
        support: "Route him from home along the Kasoa road; weekly check-in with the manager.", checkpoints: [
            { dueOn: ago(6), target: "No more than 1 late day in the first 2 weeks", result: "PARTLY", note: "2 late days" },
            { dueOn: NOW + 8 * DAY_MS, target: "No late days in weeks 3–4" },
        ], notes: [{ at: ago(20), byName: manager.name, kind: "EVIDENCE", text: "Attendance register 1–20 Nov attached." }, { at: ago(6), byName: manager.name, kind: "CHECKPOINT", text: "Checkpoint 1: partly met (2 late days)." }],
    });
    const xUser = S.employees.find((e) => e.role === "FRONTDESK" && e.officeId !== ctx.homeOfficeId) ?? akosua;
    S.cases.push({
        id: id("case"), ref: caseRef("DISCIPLINARY"), kind: "DISCIPLINARY", employeeId: xUser.id, employeeName: xUser.name, officeId: xUser.officeId, status: "AWAITING_RESPONSE", openedAt: ago(4), openedByName: admin.name,
        summary: "Counter cash-up short by GHS 230 on 28 Nov; receipts for 3 parcels missing.", allegation: "Took counter cash without recording the parcels collected.", interimAction: "REMOVED_FROM_CASH",
        notes: [{ at: ago(4), byName: admin.name, kind: "EVIDENCE", text: "Cash-up report 28 Nov: expected GHS 1,840.00, counted GHS 1,610.00." }, { at: ago(3), byName: admin.name, kind: "NOTE", text: "Invited to respond in writing by Friday." }],
    });
    S.cases.push({
        id: id("case"), ref: caseRef("GRIEVANCE"), kind: "GRIEVANCE", employeeId: esi.id, employeeName: esi.name, officeId: esi.officeId, status: "CLOSED", openedAt: ago(40), openedByName: esi.name,
        summary: "October overtime for the Saturday shifts wasn't paid.", category: "PAY", confidential: false, routedTo: "BRANCH", decision: "Finance confirmed 3 Saturdays missed; paid with November salary.", decidedAt: ago(30), decidedByName: manager.name, closedAt: ago(30),
        notes: [{ at: ago(38), byName: manager.name, kind: "NOTE", text: "Checked the attendance register: 3 Saturdays worked." }],
    });
    if (yaw) S.cases.push({
        id: id("case"), ref: caseRef("GRIEVANCE"), kind: "GRIEVANCE", employeeId: yaw.id, employeeName: yaw.name, officeId: yaw.officeId, status: "UNDER_REVIEW", openedAt: ago(5), openedByName: yaw.name,
        summary: "My manager shouts at riders in front of customers and gives the far routes to the same two riders.", category: "MANAGEMENT", confidential: true, routedTo: "HQ", notes: [{ at: ago(4), byName: admin.name, kind: "NOTE", text: "Spoke with two other riders; arranging a meeting." }],
    });

    // Moves: an acting appointment (done) and a transfer in progress.
    S.movements.push({ id: id("mv"), employeeId: akosua.id, employeeName: akosua.name, kind: "ACTING", fromOfficeId: akosua.officeId, fromOfficeName: akosua.officeName, toOfficeId: akosua.officeId, toOfficeName: akosua.officeName, fromRole: "FRONTDESK", toRole: "MANAGER", newJobTitle: "Acting branch manager", effectiveOn: ago(60), endsOn: ago(51), reason: "Covering the manager's annual leave", status: "COMPLETED", proposedByName: manager.name, approvedByName: admin.name, approvedAt: ago(64), handoverNote: "Back to front desk; manager access removed.", clearance: { parcels: true, cash: true, vehicle: true, keys: true, fuel: true, devices: true, access: true }, waived: {}, completedAt: ago(50), reviewOn: ago(50) });
    const mover = S.employees.find((e) => e.role === "RIDER" && e.officeId === ctx.homeOfficeId && e.userId === "rider-2");
    const otherOffice = ctx.offices.find((o) => o.id !== ctx.homeOfficeId);
    if (mover && otherOffice) S.movements.push({ id: id("mv"), employeeId: mover.id, employeeName: mover.name, kind: "TRANSFER", fromOfficeId: mover.officeId, fromOfficeName: mover.officeName, toOfficeId: otherOffice.id, toOfficeName: otherOffice.name, fromRole: "RIDER", toRole: "RIDER", effectiveOn: NOW + 14 * DAY_MS, reason: "Kumasi needs a second rider; Yaw asked to move home.", status: "APPROVED", proposedByName: manager.name, approvedByName: admin.name, approvedAt: ago(2), clearance: {}, waived: {} });

    // Exit: Elikem resigned.
    if (elikem) S.exits.push({ id: id("exit"), employeeId: elikem.id, employeeName: elikem.name, officeId: elikem.officeId, officeName: elikem.officeName, type: "RESIGNATION", noticeOn: ago(23), finalDay: NOW + 5 * DAY_MS, reason: "Moving to Takoradi", accountability: { openParcels: 0, cashOutstanding: 0, vehicleOut: null, keysOut: 0, openFuelAdvances: 0 }, clearance: { devices: true }, waived: {}, status: "OPEN", createdAt: ago(23) });

    // Training sessions
    S.sessions.push({ id: id("ses"), title: "Safe riding: brakes, lanes and market streets", competency: "safe_riding", date: ago(21), trainerName: manager.name, officeId: ctx.homeOfficeId, officeName: officeName(ctx.homeOfficeId), attendees: S.employees.filter((e) => e.role === "RIDER" && e.officeId === ctx.homeOfficeId).map((e) => ({ employeeId: e.id, name: e.name, attended: e.id !== elikem?.id })), notes: "Fiifi needs a second practical assessment." });
    S.sessions.push({ id: id("ses"), title: "Cash collection refresher (MoMo reversals, change, hand-in)", competency: "cash_collection", date: NOW + 6 * DAY_MS, trainerName: "Abena Owusu", officeId: ctx.homeOfficeId, officeName: officeName(ctx.homeOfficeId), attendees: S.employees.filter((e) => e.role === "RIDER" && e.officeId === ctx.homeOfficeId).map((e) => ({ employeeId: e.id, name: e.name, attended: null })) });

    // Critical roles
    const crit = (title: string, holder: Employee, backup: Employee | null, tasks: string, reviewed: number) => S.critical.push({ id: id("crit"), officeId: holder.officeId, officeName: holder.officeName, title, holderId: holder.id, holderName: holder.name, holderRole: holder.role, backupId: backup?.id ?? null, backupName: backup?.name ?? null, readiness: "NONE", criticalTasks: tasks, lastReviewedAt: reviewed });
    crit("Branch manager", manager, akosua, "Daily reconciliation, cash-up sign-off, assigning parcels, fleet check-out", ago(50));
    crit("Counter cash-up", akosua, adwoa, "Counter cash, receipts, daily cash-up", ago(120));
    crit("Customer care lead", esi, null, "Pre-delivery calls, complaints, SMS", ago(200));
    Object.assign(S.critical[0], { lastTestedAt: ago(48), lastTest: { result: "READY", note: "Acting branch manager for a week while Kofi was on leave: cash-up and dispatch ran on time.", byName: "Abena Owusu", movementId: null } });
    S.payAdjustments.push({ id: id("adj"), employeeId: akosua.id, month: iso(Date.now()).slice(0, 7), kind: "OVERTIME", amount: 120, hours: 6, reason: "Sunday sorting for the December peak, approved by Kofi Mensah", approvedByName: "Kofi Mensah", at: ago(2) });

    S.recognitions.push({ id: id("rec"), employeeId: kwame.id, employeeName: kwame.name, officeId: kwame.officeId, title: "Rider of the quarter", reason: `${lastQ}: 96% delivered, no cash shortages, no safety issues.`, amount: 200, at: ago(60), byName: admin.name });
    // An advance notice for today (HR-012): someone absent today told the manager first.
    // Earlier quarter (for trends) and other stations' reviews (for calibration across branches, HR-015 step 8).
    const prevQ = q(NOW - 184 * DAY_MS);
    S.employees.filter((e) => ["RIDER", "FRONTDESK", "CALLER"].includes(e.role) && e.startDate < NOW - 200 * DAY_MS).forEach((e, k) => {
        const card = scorecardFor(e.role, S.settings.scorecards)!;
        const home = e.officeId === ctx.homeOfficeId;
        const lift = home ? 0 : e.officeId.endsWith("kumasi") || k % 2 ? 0.12 : 0.02;
        const mk = (base: number) => card.dimensions.map((d, j) => ({ key: d.key, score: Math.min(d.weight, Math.round(d.weight * (base + lift + ((k * 3 + j * 5) % 7) / 30) * 10) / 10), evidence: "" }));
        S.reviews.push({ id: id("rev"), employeeId: e.id, employeeName: e.name, role: e.role, officeId: e.officeId, period: prevQ, scorecardVersion: card.version, scores: mk(0.62), strengths: "", gaps: "", actions: "Agreed at review.", status: "FINAL", reviewerName: manager.name, createdAt: NOW - 160 * DAY_MS, finalisedAt: NOW - 158 * DAY_MS, noPlanReason: "Before KPI plans were used" });
        if (!home) S.reviews.push({ id: id("rev"), employeeId: e.id, employeeName: e.name, role: e.role, officeId: e.officeId, period: lastQ, scorecardVersion: card.version, scores: mk(0.7), strengths: "", gaps: "", actions: "Agreed at review.", status: "FINAL", reviewerName: "Station manager", createdAt: NOW - 70 * DAY_MS, finalisedAt: NOW - 68 * DAY_MS, noPlanReason: "Before KPI plans were used" });
    });
    // KPIs agreed at the start of this quarter for two riders (HR-015 step 1).
    const thisQ = q(NOW);
    S.employees.filter((e) => e.officeId === ctx.homeOfficeId && e.role === "RIDER" && e.status === "CONFIRMED").slice(0, 2).forEach((e, k) => {
        const card = scorecardFor(e.role, S.settings.scorecards)!;
        const T: Record<string, string> = { delivery: "95% of assigned parcels delivered", on_time: "90% on the promised day", cash: "No shortages; cash in by 18:00 daily", customer: "No upheld complaints", safety: "No accidents; daily inspection every working day", attendance: "On time 95% of days", pod: "Code or photo on 98% of deliveries" };
        S.kpiPlans.push({ id: id("kpi"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, role: e.role, period: thisQ, scorecardVersion: card.version, targets: card.dimensions.map((d) => ({ key: d.key, target: T[d.key] ?? "As the scorecard" })), agreedAt: NOW - 60 * DAY_MS, agreedByName: manager.name, acknowledgedAt: k === 0 ? NOW - 59 * DAY_MS : null });
    });
    // A fairness check waiting for HQ: Yaw raised a concern about his manager and a transfer was then proposed.
    const yawG = S.cases.find((c) => c.kind === "GRIEVANCE" && c.employeeId === yaw?.id);
    if (yaw && yawG) S.watch.push({ id: id("watch"), employeeId: yaw.id, employeeName: yaw.name, officeId: yaw.officeId, action: "TRANSFER", detail: "Accra Central → Kumasi: Kumasi needs a second rider; Yaw asked to move home.", byName: manager.name, at: NOW - 3 * DAY_MS, grievanceRef: yawG.ref, grievanceAt: yawG.openedAt, status: "OPEN" });
    const absentToday = S.attendance.find((a) => a.date === iso(NOW) && a.status === "ABSENT");
    if (absentToday) S.reports.push({ id: id("rep"), employeeId: absentToday.employeeId, date: absentToday.date, kind: "ABSENT", reason: "Child sick, taking her to the clinic this morning.", expectedAt: null, at: NOW - 3 * 36e5 });

    // ── Helpers ─────────────────────────────────────────────────
    const whoFrom = (config: any) => {
        const role = String(config?.headers?.Authorization ?? config?.headers?.get?.("Authorization") ?? "").replace(/^Bearer mock-token-/, "").toUpperCase();
        const isAdmin = role === "ADMIN" || role === "SUPERADMIN";
        const self = role === "RIDER" ? kwame : role === "FRONTDESK" ? akosua : role === "CALLCENTER" || role === "CALLER" ? esi : role === "MANAGER" ? manager : admin;
        return { role, isAdmin, name: self.name, self };
    };
    const P = "^/api-(admin|frontdesk)/people";
    const isManager = (m: RegExpMatchArray) => m[1] === "frontdesk";
    const guardAdmin = (m: RegExpMatchArray, config: any, what: string) => { if (isManager(m) || !whoFrom(config).isAdmin) fail(403, `Only HQ (an admin) can ${what}.`); };
    const scopedOffice = (params: URLSearchParams, m: RegExpMatchArray) => (isManager(m) ? ctx.homeOfficeId : params.get("officeId") || null);
    const inScope = <T extends { officeId?: string }>(xs: T[], params: URLSearchParams, m: RegExpMatchArray) => { const o = scopedOffice(params, m); return o ? xs.filter((x) => !x.officeId || x.officeId === o) : xs; };
    const emp = (eid: string, m?: RegExpMatchArray) => {
        const e = S.employees.find((x) => x.id === eid) ?? fail(404, "Employee not found");
        if (m && isManager(m) && e.officeId !== ctx.homeOfficeId) fail(403, "This person isn't at your station.");
        return e;
    };
    const recordsOf = (eid: string) => S.training.filter((t) => t.employeeId === eid);
    const accountability = (e: Employee): Accountability => {
        if (e.role !== "RIDER" || !e.userId) return { openParcels: 0, cashOutstanding: 0, vehicleOut: null, keysOut: 0, openFuelAdvances: 0 };
        const mine = ctx.assignments.filter((a) => a.riderId === e.userId);
        const openParcels = mine.filter((a) => a.status === "ASSIGNED" || a.status === "ACCEPTED").reduce((t, a) => t + a.parcels.length, 0);
        const cashOutstanding = mine.filter((a) => a.status === "DELIVERED" && !a.payed && a.paymentMethod === "cash" && (a.completedAt ?? 0) > NOW - 2 * DAY_MS)
            .reduce((t, a) => t + a.parcels.reduce((s: number, p: any) => s + (p.deliveryCost || 0) + (p.inboundCost || 0), 0), 0);
        const co = fleetState.checkouts.find((c) => c.riderId === e.userId && c.status === "OUT");
        return {
            openParcels, cashOutstanding: Math.round(cashOutstanding * 100) / 100, vehicleOut: co?.assetId ?? null, keysOut: co && co.keysIssued ? 1 : 0,
            openFuelAdvances: ctx.fuelRequests.filter((f) => f.riderInfo.riderId === e.userId && f.status === "PENDING").length,
        };
    };
    const withSummary = (e: Employee, m?: RegExpMatchArray, cfg?: any): Employee => {
        const docs = S.documents.filter((d) => d.employeeId === e.id);
        const f = fileCompleteness(e.role, e.employmentType, docs, Date.now());
        const prob = S.probations.find((p) => p.employeeId === e.id && !p.decision);
        const next = prob ? probationSchedule(prob, Date.now()).find((c) => c.state !== "DONE") : undefined;
        const hideSalary = m ? isManager(m) || !whoFrom(cfg).isAdmin : false;
        return {
            ...e, officeName: officeName(e.officeId), fileHave: f.have, fileRequired: f.required,
            untrainedControlled: WORKING_STATUSES.includes(e.status) ? untrainedControlled(e.role, recordsOf(e.id), Date.now()).map((c) => c.key) : [],
            probationEndOn: prob ? prob.extendedTo ?? prob.endOn : null, nextCheckInOn: next?.dueOn ?? null,
            openCases: S.cases.filter((c) => c.employeeId === e.id && c.status !== "CLOSED" && visibleCase(c, m)).length,
            monthlySalary: hideSalary ? null : e.monthlySalary, allowances: hideSalary ? null : e.allowances,
        };
    };
    /** Grievances routed to HQ (about the manager, harassment, safety) are hidden from the branch manager. */
    const visibleCase = (c: HrCase, m?: RegExpMatchArray) => !(m && isManager(m) && c.kind === "GRIEVANCE" && c.routedTo === "HQ");
    const balanceOf = (e: Employee) => leaveBalance(S.settings.annualLeaveDays, S.carriedOver[e.id] ?? 0, S.leave.filter((l) => l.employeeId === e.id));
    const leaveOn = (eid: string, date: string) => S.leave.some((l) => l.employeeId === eid && (l.status === "APPROVED" || l.status === "TAKEN") && overlaps(l, { from: date, to: date }));
    /** HR-024 step 7: actions against someone who raised a concern in the last 12 months go to HQ for a fairness check. */
    const watchIf = (e: Employee, action: WatchedAction, detail: string, byName: string) => {
        const g = recentGrievance(S.cases, e.id, Date.now());
        if (!g) return;
        S.watch.unshift({ id: id("watch"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, action, detail, byName, at: Date.now(), grievanceRef: g.ref, grievanceAt: g.openedAt, status: "OPEN" });
        log(e.id, `${WATCHED_ACTION_LABEL[action]}: sent to HQ for a fairness check (concern ${g.ref})`, "ParcelFlow");
    };
    const reportOf = (eid: string, date: string) => { const r = S.reports.find((x) => x.employeeId === eid && x.date === date); return r ? { kind: r.kind, reason: r.reason, expectedAt: r.expectedAt ?? null, at: r.at } : null; };
    const withReport = <T extends AttendanceRow>(a: T): T => ({ ...a, reported: reportOf(a.employeeId, a.date) });
    const refreshCritical = () => S.critical.forEach((c) => { c.readiness = backupReadiness(c.holderRole, c.backupId ? recordsOf(c.backupId) : null, Date.now()); c.holderName = S.employees.find((e) => e.id === c.holderId)?.name; c.backupName = c.backupId ? S.employees.find((e) => e.id === c.backupId)?.name : null; });

    assertTrained = (riderId: string) => {
        const e = S.employees.find((x) => x.userId === riderId);
        if (!e) return;
        const exit = S.exits.find((x) => x.employeeId === e.id && x.status === "OPEN");
        const away = availabilityProblem(e, { today: iso(Date.now()), leave: S.leave.filter((l) => l.employeeId === e.id), finalDay: exit ? iso(exit.finalDay) : null });
        if (away) fail(409, `${away} (SOP HR-013 / HR-025)`);
        if (S.settings.trainingPolicy !== "BLOCK") return;
        const missing = untrainedControlled(e.role, recordsOf(e.id), Date.now());
        if (missing.length) fail(409, `${e.name} isn't signed off yet for: ${missing.map((c) => c.label.toLowerCase()).join("; ")}. Training comes first (SOP HR-010).`);
    };

    // ── Settings ────────────────────────────────────────────────
    on("get", new RegExp(`${P}/settings$`), () => S.settings);
    on("put", new RegExp(`${P}/settings$`), ({ body, match, config }) => {
        guardAdmin(match, config, "change the HR rules");
        const next = { ...S.settings, ...body } as PeopleSettings;
        for (const c of next.scorecards) problems(scorecardProblems(c).map((p) => `${c.role.toLowerCase()} scorecard: ${p}`));
        // Changing weights makes a new scorecard version; reviews keep the version they were scored with.
        next.scorecards = next.scorecards.map((c) => {
            const old = S.settings.scorecards.find((o) => o.role === c.role);
            const changed = JSON.stringify(old?.dimensions) !== JSON.stringify(c.dimensions);
            return changed ? { ...c, version: (old?.version ?? 0) + 1, approvedAt: Date.now(), proposed: false } : c;
        });
        S.settings = next;
        return S.settings;
    });
    const upload: Handler = ({ body }) => {
        const file = body instanceof FormData ? body.get("file") : null;
        if (!(file instanceof Blob)) fail(400, "No file");
        return { url: URL.createObjectURL(file as Blob) };
    };
    on("post", new RegExp(`${P}/uploads$`), upload);
    on("post", /^\/api-(rider|frontdesk|call-center|admin)\/people\/me\/uploads$/, upload);

    // ── Overview ────────────────────────────────────────────────
    const overviewCharts = (working: Employee[], ids: Set<string>, recs: TrainingRecord[], now: number) => {
        const days = new Map<string, { date: string; onTime: number; late: number; absent: number; onLeave: number }>();
        S.attendance.filter((a) => ids.has(a.employeeId) && a.date >= iso(now - 30 * DAY_MS) && a.date <= iso(now) && a.status !== "OFF").forEach((a) => {
            const d = days.get(a.date) ?? { date: a.date, onTime: 0, late: 0, absent: 0, onLeave: 0 };
            if (a.status === "LATE") d.late++; else if (a.status === "ABSENT") d.absent++; else if (a.status === "ON_LEAVE") d.onLeave++; else d.onTime++;
            days.set(a.date, d);
        });
        const skills = [...new Set(working.flatMap((e) => competenciesFor(e.role).map((c) => c.key)))];
        const trainingBySkill = skills.map((key) => {
            const row = { competency: key, signedOff: 0, inProgress: 0, refresherDue: 0, notStarted: 0 };
            working.filter((e) => competenciesFor(e.role).some((c) => c.key === key)).forEach((e) => {
                const st = trainingState(recs.find((r) => r.employeeId === e.id && r.competency === key), now);
                if (st === "AUTHORISED") row.signedOff++; else if (st === "REFRESHER_DUE" || st === "LAPSED") row.refresherDue++; else if (st === "NOT_STARTED") row.notStarted++; else row.inProgress++;
            });
            return row;
        });
        const leave = new Map<string, { type: LeaveRequest["type"]; days: number; requests: number }>();
        S.leave.filter((l) => ids.has(l.employeeId) && (l.status === "APPROVED" || l.status === "TAKEN") && l.from >= iso(now - 90 * DAY_MS)).forEach((l) => {
            const x = leave.get(l.type) ?? { type: l.type, days: 0, requests: 0 };
            x.days += l.days; x.requests++; leave.set(l.type, x);
        });
        const bands = ["Unsatisfactory", "Needs improvement", "Good", "Excellent"] as const;
        const latest = new Map<string, Review>();
        S.reviews.filter((r) => ids.has(r.employeeId) && r.status === "FINAL").forEach((r) => { const p = latest.get(r.employeeId); if (!p || r.period > p.period) latest.set(r.employeeId, r); });
        const banded = [...latest.values()].map((r) => { const card = scorecardFor(r.role, S.settings.scorecards); return card ? reviewTotal(card, r.scores).band : null; });
        return {
            attendanceByDay: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
            trainingBySkill,
            leaveByType: [...leave.values()].sort((a, b) => b.days - a.days),
            reviewBands: bands.map((band) => ({ band, count: banded.filter((b) => b === band).length })),
        };
    };
    on("get", new RegExp(`${P}/overview$`), ({ params, match }) => {
        refreshCritical();
        const now = Date.now();
        const staff = inScope(S.employees, params, match);
        const working = staff.filter((e) => WORKING_STATUSES.includes(e.status));
        const ids = new Set(staff.map((e) => e.id));
        const att30 = S.attendance.filter((a) => ids.has(a.employeeId) && a.date >= iso(now - 30 * DAY_MS));
        const sum = attendanceSummary(att30);
        const required = working.flatMap((e) => competenciesFor(e.role).map((c) => ({ e, c })));
        const recs = S.training.filter((t) => ids.has(t.employeeId));
        const byStatus: Record<string, number> = {}; const byRole: Record<string, number> = {};
        staff.filter((e) => !["SEPARATED", "ARCHIVED"].includes(e.status)).forEach((e) => { byStatus[e.status] = (byStatus[e.status] ?? 0) + 1; byRole[e.role] = (byRole[e.role] ?? 0) + 1; });
        const todayRows = S.attendance.filter((a) => ids.has(a.employeeId) && a.date === iso(now));
        return {
            headcount: staff.filter((e) => !["SEPARATED", "ARCHIVED"].includes(e.status)).length, byStatus, byRole,
            attendance30: { attendanceRate: sum.attendanceRate, punctualityRate: sum.punctualityRate, absences: sum.absent, lates: sum.late },
            training: { required: required.length, authorised: required.filter(({ e, c }) => ["AUTHORISED", "REFRESHER_DUE"].includes(trainingState(recs.find((r) => r.employeeId === e.id && r.competency === c.key), now))).length, assessed: recs.filter((r) => r.assessedAt).length, passed: recs.filter((r) => r.assessmentPassed).length },
            exitsLast12Months: S.exits.filter((x) => ids.has(x.employeeId) && x.createdAt > now - 365 * DAY_MS).length,
            charts: overviewCharts(working, ids, recs, now),
            attention: {
                checkInsDue: S.probations.filter((p) => ids.has(p.employeeId) && !p.decision).flatMap((p) => probationSchedule(p, now).filter((c) => c.state === "DUE" || c.state === "OVERDUE").map((c) => ({ employeeId: p.employeeId, name: emp(p.employeeId).name, label: c.label, dueOn: c.dueOn, overdue: c.state === "OVERDUE" }))),
                readyToSignOff: recs.filter((r) => trainingState(r, now) === "READY_TO_AUTHORISE").map((r) => ({ employeeId: r.employeeId, name: emp(r.employeeId).name, competency: r.competency })),
                refreshersDue: recs.filter((r) => ["REFRESHER_DUE", "LAPSED"].includes(trainingState(r, now))).map((r) => ({ employeeId: r.employeeId, name: emp(r.employeeId).name, competency: r.competency, dueOn: r.refresherDueOn! })),
                untrainedWorking: working.filter((e) => e.status !== "ONBOARDING").map((e) => ({ employeeId: e.id, name: e.name, competencies: untrainedControlled(e.role, recordsOf(e.id), now).map((c) => c.key) })).filter((x) => x.competencies.length),
                leavePending: inScope(S.leave, params, match).filter((l) => l.status === "PENDING").length,
                openCases: inScope(S.cases, params, match).filter((c) => c.status !== "CLOSED" && visibleCase(c, match)).length,
                exitsOpen: inScope(S.exits, params, match).filter((x) => x.status === "OPEN").map((x) => { const e = emp(x.employeeId); const a = accountability(e); const done = { ...x.clearance, ...autoClearance(a, !e.accessActive) }; return { id: x.id, name: e.name, finalDay: x.finalDay, outstanding: clearanceOutstanding(done, x.waived, true).length }; }),
                filesIncomplete: staff.filter((e) => !["SEPARATED", "ARCHIVED"].includes(e.status) && !fileCompleteness(e.role, e.employmentType, S.documents.filter((d) => d.employeeId === e.id), now).complete).length,
                contractsEnding: staff.filter((e) => e.endDate && !["SEPARATED", "ARCHIVED"].includes(e.status) && e.endDate < now + 60 * DAY_MS).map((e) => ({ employeeId: e.id, name: e.name, endDate: e.endDate! })),
                lateToday: todayRows.filter((a) => a.status === "LATE").length,
                absentToday: todayRows.filter((a) => a.status === "ABSENT").length,
                backupsMissing: inScope(S.critical, params, match).filter((c) => c.readiness === "NONE").length,
                attendanceConcerns: working.map((e) => ({ e, c: attendanceConcern(att30.filter((a) => a.employeeId === e.id).map(withReport), { absences: S.settings.absenceAlertCount, lates: S.settings.lateAlertCount }) }))
                    .filter((x) => x.c.flagged).map(({ e, c }) => ({ employeeId: e.id, name: e.name, unexplained: c.unexplained, lates: c.lates })),
                watchOpen: isManager(match) ? undefined : inScope(S.watch, params, match).filter((w) => w.status === "OPEN").length,
                reportedToday: S.reports.filter((r) => ids.has(r.employeeId) && r.date === iso(now)).length,
            },
        };
    });

    // ── Employees ───────────────────────────────────────────────
    on("get", new RegExp(`${P}/employees$`), ({ params, match, config }) => {
        const q = (params.get("q") ?? "").toLowerCase();
        const status = params.get("status"), role = params.get("role");
        const withSep = params.get("includeSeparated") === "true";
        return inScope(S.employees, params, match)
            .filter((e) => (withSep ? params.get("includeArchived") === "true" || e.status !== "ARCHIVED" : !["SEPARATED", "ARCHIVED"].includes(e.status)) && (!status || e.status === status) && (!role || e.role === role) && (!q || `${e.name} ${e.staffNo} ${e.phoneNumber} ${e.jobTitle}`.toLowerCase().includes(q)))
            .map((e) => withSummary(e, match, config));
    });
    on("get", new RegExp(`${P}/employees/([^/]+)$`), ({ match, config }) => {
        const e = emp(match[2], match);
        const admin = !isManager(match) && whoFrom(config).isAdmin;
        const a = accountability(e);
        return {
            employee: withSummary(e, match, config),
            documents: S.documents.filter((d) => d.employeeId === e.id),
            training: recordsOf(e.id),
            probation: S.probations.find((p) => p.employeeId === e.id) ?? null,
            attendance: S.attendance.filter((r) => r.employeeId === e.id && r.date >= iso(Date.now() - 30 * DAY_MS)).map(withReport).sort((x, y) => (x.date < y.date ? 1 : -1)),
            leave: S.leave.filter((l) => l.employeeId === e.id),
            leaveBalance: balanceOf(e),
            reviews: S.reviews.filter((r) => r.employeeId === e.id),
            kpiPlans: S.kpiPlans.filter((k) => k.employeeId === e.id).sort((a, b) => (a.period < b.period ? 1 : -1)),
            cases: S.cases.filter((c) => c.employeeId === e.id && visibleCase(c, match)),
            movements: S.movements.filter((m) => m.employeeId === e.id),
            exit: S.exits.find((x) => x.employeeId === e.id) ?? null,
            salaryHistory: admin ? S.salary.filter((s) => s.employeeId === e.id) : undefined,
            accountability: a,
            timeline: S.timeline.filter((t) => t.employeeId === e.id),
        };
    });
    const validateEmployee = (b: any) => {
        const err: Record<string, string> = {};
        if (!String(b?.name ?? "").trim()) err.name = "Enter the full name";
        if (!/^0\d{9}$/.test(String(b?.phoneNumber ?? ""))) err.phoneNumber = "Enter a 10-digit phone number starting with 0";
        if (!b?.role) err.role = "Choose a role";
        if (!b?.officeId) err.officeId = "Choose a station";
        if (!b?.startDate) err.startDate = "Choose the start date";
        if (DEVELOPMENTAL_TYPES.includes(b?.employmentType) && !b?.endDate) err.endDate = "Temporary, intern and national service staff need an end date";
        if (DEVELOPMENTAL_TYPES.includes(b?.employmentType) && !b?.supervisorId) err.supervisorId = "Name the supervisor (HR-023)";
        if (DEVELOPMENTAL_TYPES.includes(b?.employmentType) && !String(b?.objectives ?? "").trim()) err.objectives = "Write the learning and performance objectives for the assignment (HR-023)";
        if (b?.employmentType === "FIXED_TERM" && !b?.endDate) err.endDate = "A fixed-term contract needs an end date";
        if (b?.endDate && b?.startDate && b.endDate <= b.startDate) err.endDate = "The end date must be after the start date";
        if (S.employees.some((e) => e.phoneNumber === b?.phoneNumber && e.status !== "SEPARATED" && e.id !== b?.id)) err.phoneNumber = "Someone on the staff list already has this number";
        if (Object.keys(err).length) fail(400, "Check the highlighted fields", err);
    };
    on("post", new RegExp(`${P}/employees$`), ({ body, match, config }) => {
        validateEmployee(body);
        if (isManager(match) && body.officeId !== ctx.homeOfficeId) fail(403, "You can only add staff to your own station.");
        if (isManager(match) && body.monthlySalary != null) fail(403, "Salaries are set by HQ.");
        const start = Number(body.startDate);
        const e: Employee = {
            id: id("emp"), userId: body.userId ?? null, staffNo: `MM-${String(S.employees.length + 1).padStart(4, "0")}`, name: String(body.name).trim(), phoneNumber: body.phoneNumber, email: body.email || null,
            role: body.role, jobTitle: body.jobTitle || titleOf[body.role as StaffRole], officeId: body.officeId, officeName: officeName(body.officeId), employmentType: body.employmentType ?? "PERMANENT",
            status: start > Date.now() ? "PRE_START" : "ONBOARDING", startDate: start, endDate: body.endDate ?? null, supervisorId: body.supervisorId ?? null,
            supervisorName: body.supervisorId ? S.employees.find((x) => x.id === body.supervisorId)?.name ?? null : null, shiftStart: body.shiftStart || shiftOf(body.role),
            emergencyContact: body.emergencyContact ?? null, monthlySalary: body.monthlySalary ?? null, allowances: body.allowances ?? null, onboarding: {}, accessActive: false, createdAt: Date.now(),
            objectives: body.objectives?.trim() || null, endAssessment: null,
        };
        if (body.createAccess) { e.accessActive = true; e.userId = e.userId ?? id("user"); e.onboarding.access = { at: Date.now(), byName: whoFrom(config).name }; }
        S.employees.push(e);
        if (!DEVELOPMENTAL_TYPES.includes(e.employmentType)) S.probations.push({ employeeId: e.id, startOn: start, endOn: addMonths(start, S.settings.probationMonths), checkIns: [] });
        if (e.monthlySalary != null) S.salary.push({ id: id("sal"), employeeId: e.id, at: Date.now(), effectiveOn: start, from: null, to: e.monthlySalary, reason: "Starting salary", approvedByName: whoFrom(config).name });
        log(e.id, `Added to the staff list (${e.staffNo})`, whoFrom(config).name);
        return withSummary(e, match, config);
    });
    on("put", new RegExp(`${P}/employees/([^/]+)$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        if ("monthlySalary" in (body ?? {}) || "allowances" in (body ?? {})) fail(400, "Change pay with a salary change, so it's approved and recorded.");
        if (isManager(match) && body?.officeId && body.officeId !== e.officeId) fail(400, "Moving someone to another station is a transfer.");
        if (body?.role && body.role !== e.role) fail(400, "Changing role is a promotion or role change, so it goes through Moves.");
        if (body && "endAssessment" in body) fail(400, "Record the end-of-assignment assessment with its own form.");
        validateEmployee({ ...e, ...body, id: e.id });
        Object.assign(e, body, { supervisorName: body?.supervisorId ? S.employees.find((x) => x.id === body.supervisorId)?.name ?? null : e.supervisorName });
        log(e.id, "Details updated", whoFrom(config).name);
        return withSummary(e, match, config);
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/archive$`), ({ match, config }) => {
        guardAdmin(match, config, "archive a file");
        const e = emp(match[2]);
        const x = S.exits.find((y) => y.employeeId === e.id && y.status === "CLOSED");
        if (e.status !== "SEPARATED" || !x) return fail(400, "Only a leaver whose exit is closed can be archived");
        e.status = "ARCHIVED";
        log(e.id, `File archived; keep until ${iso(addMonths(x.finalDay, 12 * S.settings.recordRetentionYears))}`, whoFrom(config).name);
        return withSummary(e, match, config);
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/salary$`), ({ body, match, config }) => {
        guardAdmin(match, config, "change pay");
        const e = emp(match[2]);
        if (!(Number(body?.monthlySalary) > 0)) fail(400, "Check the highlighted fields", { monthlySalary: "Enter the new monthly salary" });
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Give the reason and the approval (e.g. promotion, annual review)" });
        const ch = { id: id("sal"), employeeId: e.id, at: Date.now(), effectiveOn: Number(body.effectiveOn) || Date.now(), from: e.monthlySalary ?? null, to: Number(body.monthlySalary), allowancesFrom: e.allowances, allowancesTo: body.allowances ?? e.allowances, reason: body.reason, approvedByName: whoFrom(config).name };
        S.salary.push(ch);
        e.monthlySalary = ch.to; e.allowances = ch.allowancesTo ?? null;
        log(e.id, `Salary changed to GHS ${ch.to.toFixed(2)} (${body.reason})`, whoFrom(config).name);
        return ch;
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/status$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        if (!String(body?.reason ?? "").trim()) fail(400, "Give a reason");
        if (body?.status === "SUSPENDED" && isManager(match)) fail(403, "Suspension is decided by HQ through a disciplinary case.");
        if (["SEPARATED", "NOTICE", "EXIT_CLEARANCE"].includes(body?.status)) fail(400, "Use Exits, so clearance and access are handled.");
        e.status = body.status;
        log(e.id, `Status: ${String(body.status).toLowerCase().replace(/_/g, " ")} (${body.reason})`, whoFrom(config).name);
        return withSummary(e, match, config);
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/onboarding$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        if (!ONBOARDING_ITEMS.some((i) => i.key === body?.key)) fail(400, "Unknown checklist item");
        if (body.done) {
            if (body.key === "policy_ack" && !S.documents.some((d) => d.employeeId === e.id && d.type === "POLICY_ACK")) fail(400, "Upload the signed policy acknowledgement to the file first.");
            e.onboarding[body.key] = { at: Date.now(), byName: whoFrom(config).name };
            if (body.key === "access") { e.accessActive = true; e.userId = e.userId ?? id("user"); log(e.id, `ParcelFlow account created (${e.role.toLowerCase()}, ${officeName(e.officeId)})`, whoFrom(config).name); }
        } else delete e.onboarding[body.key];
        if (ONBOARDING_ITEMS.every((i) => e.onboarding[i.key]) && (e.status === "ONBOARDING" || e.status === "PRE_START")) {
            e.status = DEVELOPMENTAL_TYPES.includes(e.employmentType) ? "CONFIRMED" : "PROBATION";
            log(e.id, "Onboarding complete", whoFrom(config).name);
        }
        return withSummary(e, match, config);
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/documents$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        if (!body?.type) fail(400, "Choose the document type");
        if (!body.url && !body.number) fail(400, "Attach a scan or enter the document number");
        const d: FileDoc = { id: id("doc"), employeeId: e.id, type: body.type, url: body.url ?? null, number: body.number ?? null, expiresOn: body.expiresOn ?? null, addedAt: Date.now(), addedByName: whoFrom(config).name };
        S.documents.push(d);
        log(e.id, `File: added ${String(body.type).toLowerCase().replace(/_/g, " ")}`, whoFrom(config).name);
        return d;
    });

    // ── Training ────────────────────────────────────────────────
    on("get", new RegExp(`${P}/training$`), ({ params, match, config }) => {
        const staff = inScope(S.employees, params, match).filter((e) => WORKING_STATUSES.includes(e.status) || e.status === "PRE_START");
        const ids = new Set(staff.map((e) => e.id));
        return { employees: staff.map((e) => withSummary(e, match, config)), records: S.training.filter((t) => ids.has(t.employeeId) && (!params.get("competency") || t.competency === params.get("competency"))) };
    });
    const recordFor = (e: Employee, c: string) => {
        if (!competency(c)) fail(400, "Unknown competency");
        let r = S.training.find((t) => t.employeeId === e.id && t.competency === c);
        if (!r) { r = { id: id("trn"), employeeId: e.id, competency: c }; S.training.push(r); }
        return r;
    };
    on("post", new RegExp(`${P}/employees/([^/]+)/training/([^/]+)/steps$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const r = recordFor(e, match[3]);
        const t = Number(body?.at) || Date.now();
        if (t > Date.now() + 6e4) fail(400, "Training can't be recorded in the future");
        if (r.authorizedAt) { r.authorizedAt = null; r.authorizedByName = null; } // retraining reopens the record
        const who = whoFrom(config).name;
        if (body.step === "explained") r.explainedAt = t;
        else if (body.step === "demonstrated") { if (!r.explainedAt) fail(400, "Explain before demonstrating"); r.demonstratedAt = t; }
        else if (body.step === "supervised") { if (!r.demonstratedAt) fail(400, "Demonstrate before supervised practice"); r.supervisedPracticeAt = t; }
        else if (body.step === "assessed") {
            if (!r.supervisedPracticeAt) fail(400, "Supervised practice comes before the assessment");
            const score = Number(body.score);
            if (!(score >= 0 && score <= 100)) fail(400, "Check the highlighted fields", { score: "Enter a score from 0 to 100" });
            r.assessedAt = t; r.assessmentScore = score; r.assessmentPassed = score >= S.settings.trainingPassMark; r.gaps = body.gaps || null;
            if (!r.assessmentPassed && !r.gaps) fail(400, "Check the highlighted fields", { gaps: "Write down the gaps to retrain" });
        } else fail(400, "Unknown step");
        r.trainerName = body.trainerName || r.trainerName || who;
        log(e.id, `Training: ${competency(r.competency)!.label} — ${body.step}${body.step === "assessed" ? ` ${r.assessmentScore}/100 (${r.assessmentPassed ? "pass" : "retrain"})` : ""}`, who);
        return r;
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/training/([^/]+)/authorise$`), ({ match, config }) => {
        const e = emp(match[2], match);
        const r = recordFor(e, match[3]);
        problems(signOffProblems(r, S.settings.trainingPassMark));
        const who = whoFrom(config).name;
        if (r.trainerName && r.trainerName === who && competency(r.competency)!.controlled && !whoFrom(config).isAdmin && e.supervisorName !== who)
            fail(400, "The trainer can't also sign off a controlled task; the supervisor or manager signs off.");
        r.authorizedAt = Date.now(); r.authorizedByName = who; r.refresherDueOn = addMonths(Date.now(), S.settings.refresherMonths);
        log(e.id, `Signed off for independent work: ${competency(r.competency)!.label}`, who);
        return r;
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/training/([^/]+)/revoke$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const r = recordFor(e, match[3]);
        if (!String(body?.reason ?? "").trim()) fail(400, "Give the reason (e.g. repeated cash shortages)");
        r.authorizedAt = null; r.authorizedByName = null; r.assessedAt = null; r.assessmentPassed = null; r.assessmentScore = null; r.gaps = body.reason;
        log(e.id, `Sign-off withdrawn: ${competency(r.competency)!.label} (${body.reason})`, whoFrom(config).name);
        return r;
    });
    on("get", new RegExp(`${P}/training/sessions$`), ({ params, match }) => inScope(S.sessions, params, match).sort((a, b) => b.date - a.date));
    on("post", new RegExp(`${P}/training/sessions$`), ({ body, match, config }) => {
        if (!String(body?.title ?? "").trim() || !competency(body?.competency) || !body?.date || !(body?.employeeIds?.length)) fail(400, "Give a title, competency, date and at least one person");
        const office = isManager(match) ? ctx.homeOfficeId : body.officeId || ctx.homeOfficeId;
        const s: TrainingSession = { id: id("ses"), title: body.title, competency: body.competency, date: body.date, trainerName: body.trainerName || whoFrom(config).name, officeId: office, officeName: officeName(office), notes: body.notes ?? null, attendees: body.employeeIds.map((eid: string) => ({ employeeId: eid, name: emp(eid).name, attended: null })) };
        S.sessions.unshift(s);
        return s;
    });
    on("get", new RegExp(`${P}/training/needs$`), ({ params, match }) => {
        const now = Date.now();
        const staff = inScope(S.employees, params, match).filter((e) => WORKING_STATUSES.includes(e.status) && e.role !== "ADMIN");
        const offices = [...new Set(staff.map((e) => e.officeId))];
        const out: TrainingNeed[] = [];
        for (const officeId of offices) {
            const here = staff.filter((e) => e.officeId === officeId);
            const ids = new Set(here.map((e) => e.id));
            const users = new Set(here.map((e) => e.userId).filter(Boolean));
            for (const c of COMPETENCIES) {
                const need = here.filter((e) => c.roles.includes(e.role));
                if (!need.length) continue;
                const recs = S.training.filter((r) => ids.has(r.employeeId) && r.competency === c.key);
                const st = need.map((e) => trainingState(recs.find((r) => r.employeeId === e.id), now));
                const signals: TrainingNeedSignal[] = [];
                if (c.key === "safe_riding") {
                    const acc = fleetState.incidents.filter((i: any) => users.has(i.riderId) && i.at > now - 90 * DAY_MS).length;
                    const obs = fleetState.observations.filter((o) => users.has(o.riderId) && o.at > now - 90 * DAY_MS).length;
                    if (acc) signals.push({ source: "INCIDENTS", count: acc, text: `${acc} fleet incident${acc === 1 ? "" : "s"} in 90 days` });
                    if (obs) signals.push({ source: "INCIDENTS", count: obs, text: `${obs} risky-riding record${obs === 1 ? "" : "s"} in 90 days` });
                }
                const weak = S.reviews.filter((r) => ids.has(r.employeeId) && r.status === "FINAL" && r.createdAt > now - 200 * DAY_MS).filter((r) => {
                    const card = scorecardFor(r.role, S.settings.scorecards);
                    return card?.dimensions.some((d) => DIMENSION_SKILL[d.key] === c.key && (r.scores.find((x) => x.key === d.key)?.score ?? d.weight) < d.weight * 0.7);
                }).length;
                if (weak) signals.push({ source: "REVIEWS", count: weak, text: `${weak} review${weak === 1 ? "" : "s"} scored low on this` });
                if (["cash_collection", "counter_cash"].includes(c.key)) {
                    const flags = S.reviews.filter((r) => ids.has(r.employeeId) && r.integrityFlag && /short/i.test(r.integrityFlag)).length;
                    if (flags) signals.push({ source: "CASH", count: flags, text: `${flags} cash shortage${flags === 1 ? "" : "s"} flagged` });
                }
                const failed = recs.filter((r) => r.assessedAt && r.assessmentPassed === false && r.assessedAt > now - 90 * DAY_MS).length;
                const assessed = recs.filter((r) => r.assessedAt);
                const signedOff = recs.filter((r) => r.authorizedAt);
                const issuesAfter = c.key === "safe_riding" ? signedOff.reduce((t, r) => { const u = emp(r.employeeId).userId; return t + fleetState.incidents.filter((i: any) => i.riderId === u && i.at > r.authorizedAt!).length; }, 0) : 0;
                out.push({
                    competency: c.key, officeId, officeName: officeName(officeId), needed: need.length,
                    notSignedOff: st.filter((x) => !["AUTHORISED", "REFRESHER_DUE"].includes(x)).length,
                    refresherDue: st.filter((x) => x === "REFRESHER_DUE" || x === "LAPSED").length,
                    failedAssessments: failed, signals,
                    plannedSessions: S.sessions.filter((s) => s.competency === c.key && s.date > now && (!s.officeId || s.officeId === officeId)).length,
                    firstTimePassRate: assessed.length ? assessed.filter((r) => r.assessmentPassed).length / assessed.length : null,
                    issuesAfterSignOff: issuesAfter,
                });
            }
        }
        return out;
    });
    on("post", new RegExp(`${P}/training/sessions/([^/]+)/attendance$`), ({ body, match, config }) => {
        const s = S.sessions.find((x) => x.id === match[2]) ?? fail(404, "Session not found");
        if (s.date > Date.now() + 36e5) fail(400, "Record attendance on or after the session day");
        const attended: string[] = body?.attended ?? [];
        s.attendees.forEach((a) => {
            a.attended = attended.includes(a.employeeId);
            if (!a.attended) return;
            const r = recordFor(emp(a.employeeId), s.competency);
            r.explainedAt = r.explainedAt ?? s.date;
            if (body.demonstrated) r.demonstratedAt = r.demonstratedAt ?? s.date + 36e5;
            r.trainerName = s.trainerName;
            log(a.employeeId, `Attended training: ${s.title}`, whoFrom(config).name);
        });
        return s;
    });

    // ── Probation ───────────────────────────────────────────────
    on("get", new RegExp(`${P}/probations$`), ({ params, match }) => {
        const o = scopedOffice(params, match);
        return S.probations.map((p) => ({ p, e: emp(p.employeeId) })).filter(({ e }) => !o || e.officeId === o)
            .map(({ p, e }) => ({ ...p, employeeName: e.name, officeName: officeName(e.officeId), role: e.role }));
    });
    on("put", new RegExp(`${P}/employees/([^/]+)/probation/targets$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const p = S.probations.find((x) => x.employeeId === e.id) ?? fail(404, "No probation for this person");
        if (p.decision && p.decision !== "EXTEND") fail(400, "Probation is already decided");
        const err: Record<string, string> = {};
        if (!String(body?.phase1Targets ?? "").trim()) err.phase1Targets = "Write what they should be able to do by the end of week 4";
        if (!String(body?.phase2Targets ?? "").trim()) err.phase2Targets = "Write the independent-work targets for months 2–3";
        if (Object.keys(err).length) fail(400, "Check the highlighted fields", err);
        const changed = p.phase1Targets || p.phase2Targets;
        p.phase1Targets = body.phase1Targets.trim(); p.phase2Targets = body.phase2Targets.trim(); p.targetsUpdatedAt = Date.now(); p.targetsByName = whoFrom(config).name;
        log(e.id, changed ? "Probation targets changed" : "Probation targets set", whoFrom(config).name);
        return p;
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/end-assessment$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        if (!DEVELOPMENTAL_TYPES.includes(e.employmentType)) fail(400, "End-of-assignment assessments are for temporary, intern and national service staff");
        problems(endAssessmentProblems(body ?? {}, e.objectives));
        e.endAssessment = { outcome: body.outcome, objectivesMet: body.objectivesMet, note: body.note.trim(), at: Date.now(), byName: whoFrom(config).name };
        log(e.id, `End-of-assignment assessment: ${END_ASSESSMENT_LABEL[e.endAssessment.outcome].toLowerCase()}`, whoFrom(config).name);
        return withSummary(e, match, config);
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/probation/check-ins$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const p = S.probations.find((x) => x.employeeId === e.id) ?? fail(404, "No probation for this person");
        if (p.decision && p.decision !== "EXTEND") fail(400, "Probation is already decided");
        if (!PROBATION_CHECKPOINTS.some((c) => c.key === body?.key)) fail(400, "Unknown check-in");
        const tp = probationTargetProblem(p, body.key); if (tp) fail(400, tp);
        if (!body?.notes?.trim()) fail(400, "Check the highlighted fields", { notes: "Write what you observed and agreed" });
        const concerns = Object.entries(body.ratings ?? {}).filter(([, v]) => v === "CONCERN").map(([k]) => k);
        if (concerns.length && !/coach|plan|support|train|action/i.test(body.notes)) fail(400, "Check the highlighted fields", { notes: `You marked a concern (${concerns.join(", ")}): write the coaching or action agreed` });
        p.checkIns = p.checkIns.filter((c) => c.key !== body.key).concat({ key: body.key, at: Number(body.at) || Date.now(), ratings: body.ratings ?? {}, notes: body.notes, byName: whoFrom(config).name });
        log(e.id, `Probation check-in: ${PROBATION_CHECKPOINTS.find((c) => c.key === body.key)!.label}`, whoFrom(config).name);
        return p;
    });
    on("post", new RegExp(`${P}/employees/([^/]+)/probation/decision$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const p = S.probations.find((x) => x.employeeId === e.id) ?? fail(404, "No probation for this person");
        const decision = body?.decision;
        if (decision === "SEPARATE" && isManager(match)) fail(403, "Ending employment at probation needs HQ approval; recommend it and HQ decides.");
        problems(probationDecisionProblems(p, decision, String(body?.note ?? "")));
        if (decision === "EXTEND") {
            if (!body.extendedTo || body.extendedTo <= (p.extendedTo ?? p.endOn)) fail(400, "Choose the new end date (after the current one)");
            if (p.extendedTo) fail(400, "Probation has already been extended once");
            p.extendedTo = body.extendedTo; p.checkIns = p.checkIns.filter((c) => c.key !== "m3");
        } else {
            p.decision = decision; p.decidedAt = Date.now(); p.decidedByName = whoFrom(config).name;
            if (decision === "CONFIRM") e.status = "CONFIRMED";
            if (decision === "SEPARATE") { e.status = "NOTICE"; S.exits.push({ id: id("exit"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, officeName: officeName(e.officeId), type: "TERMINATION", noticeOn: Date.now(), finalDay: Date.now() + 14 * DAY_MS, reason: `Not confirmed at probation: ${body.note}`, accountability: accountability(e), clearance: {}, waived: {}, status: "OPEN", createdAt: Date.now() }); }
        }
        p.decisionNote = body.note;
        log(e.id, `Probation: ${decision === "EXTEND" ? "extended" : String(decision).toLowerCase()} — ${body.note}`, whoFrom(config).name);
        if (decision === "EXTEND" || decision === "SEPARATE") watchIf(e, "PROBATION", `${decision === "EXTEND" ? "Extended" : "Separation"}: ${body.note}`, whoFrom(config).name);
        return p;
    });

    // ── Attendance ──────────────────────────────────────────────
    on("get", new RegExp(`${P}/attendance$`), ({ params, match }) => {
        const date = params.get("date") || today;
        const staff = inScope(S.employees, params, match).filter((e) => WORKING_STATUSES.includes(e.status) && e.role !== "ADMIN" && e.startDate <= at(date, "23:59"));
        return staff.map((e) => {
            const row = S.attendance.find((a) => a.employeeId === e.id && a.date === date);
            const shift = e.shiftStart ?? S.settings.defaultShiftStart;
            const base = row ?? { id: `att-${e.id}-${date}`, employeeId: e.id, date, shiftStart: shift, status: leaveOn(e.id, date) ? "ON_LEAVE" : date < today || Date.now() > at(date, shift, S.settings.lateGraceMinutes) ? "ABSENT" : "OFF" } as AttendanceRow;
            return { ...base, status: leaveOn(e.id, date) ? "ON_LEAVE" : base.status, reported: reportOf(e.id, date), employeeName: e.name, role: e.role };
        });
    });
    on("get", new RegExp(`${P}/attendance/range$`), ({ params, match }) => {
        const from = params.get("from") ?? iso(Date.now() - 30 * DAY_MS), to = params.get("to") ?? today;
        const ids = new Set(inScope(S.employees, params, match).map((e) => e.id));
        return S.attendance.filter((a) => ids.has(a.employeeId) && a.date >= from && a.date <= to && (!params.get("employeeId") || a.employeeId === params.get("employeeId")));
    });
    on("put", new RegExp(`${P}/attendance/([^/]+)/(\\d{4}-\\d{2}-\\d{2})$`), ({ body, match, config }) => {
        const e = emp(match[2], match);
        const date = match[3];
        if (!String(body?.reason ?? "").trim()) fail(400, "Check the highlighted fields", { reason: "Give the reason for the change (it's kept with the record)" });
        if (date > today) fail(400, "You can't record attendance for a future day");
        if (date < iso(Date.now() - 31 * DAY_MS) && isManager(match)) fail(403, "Records older than a month are corrected by HQ (payroll may be closed).");
        if (body.status === "ON_LEAVE" && !leaveOn(e.id, date)) fail(400, "Record the leave first; attendance shows it automatically.");
        let row = S.attendance.find((a) => a.employeeId === e.id && a.date === date);
        if (!row) { row = { id: id("att"), employeeId: e.id, date, shiftStart: e.shiftStart ?? S.settings.defaultShiftStart, status: "ABSENT" }; S.attendance.push(row); }
        const before = `${row.status}${row.clockInAt ? ` ${new Date(row.clockInAt).toTimeString().slice(0, 5)}` : ""}`;
        row.clockInAt = body.clockInAt ?? row.clockInAt ?? null; row.clockOutAt = body.clockOutAt ?? row.clockOutAt ?? null;
        row.status = body.status === "PRESENT" && row.clockInAt ? attendanceStatusOf(date, row.shiftStart, row.clockInAt, S.settings.lateGraceMinutes, false) : body.status;
        row.reason = body.reason; row.source = "CORRECTION"; row.correctedByName = whoFrom(config).name;
        log(e.id, `Attendance ${date}: ${before.toLowerCase()} → ${row.status.toLowerCase()} (${body.reason})`, whoFrom(config).name);
        return row;
    });

    // ── Leave ───────────────────────────────────────────────────
    on("get", new RegExp(`${P}/leave$`), ({ params, match }) => inScope(S.leave, params, match).filter((l) => !params.get("status") || l.status === params.get("status")).sort((a, b) => (a.from < b.from ? 1 : -1)));
    const createLeave = (e: Employee, b: any, byManager: boolean, who: string) => {
        const days = workingDays(b.from, b.to, { workSaturday: S.settings.workSaturday, holidays: S.settings.publicHolidays });
        const bal = balanceOf(e);
        const p = leaveProblems({ type: b.type, from: b.from, to: b.to, days, coverEmployeeId: b.coverEmployeeId, reason: b.reason }, bal.left, byManager && b.retroactive ? -9999 : S.settings.leaveNoticeDays, today)
            .filter((x) => !(byManager && b.retroactive && /past|notice/.test(x)));
        if (byManager && b.retroactive && !String(b.reason ?? "").trim()) p.push("Give the reason for recording leave after the fact");
        if (S.leave.some((l) => l.employeeId === e.id && ["PENDING", "APPROVED"].includes(l.status) && overlaps(l, b))) p.push("These dates overlap another leave request");
        if (b.coverEmployeeId && S.leave.some((l) => l.employeeId === b.coverEmployeeId && ["APPROVED", "TAKEN"].includes(l.status) && overlaps(l, b))) p.push("The person covering is on leave then");
        problems(p);
        const cover = b.coverEmployeeId ? S.employees.find((x) => x.id === b.coverEmployeeId) : null;
        const l: LeaveRequest = { id: id("lv"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, type: b.type, from: b.from, to: b.to, days, reason: b.reason ?? null, coverEmployeeId: cover?.id ?? null, coverName: cover?.name ?? null, handoverNote: b.handoverNote ?? null, attachmentUrl: b.attachmentUrl ?? null, status: byManager ? "APPROVED" : "PENDING", requestedAt: Date.now(), retroactive: !!b.retroactive, decidedByName: byManager ? who : null, decidedAt: byManager ? Date.now() : null };
        S.leave.unshift(l);
        log(e.id, `${byManager ? "Leave recorded" : "Leave requested"}: ${l.type.toLowerCase()} ${l.from} to ${l.to} (${l.days} day${l.days === 1 ? "" : "s"})`, who);
        return l;
    };
    on("post", new RegExp(`${P}/leave$`), ({ body, match, config }) => createLeave(emp(body?.employeeId, match), body, true, whoFrom(config).name));
    on("post", new RegExp(`${P}/leave/([^/]+)/decision$`), ({ body, match, config }) => {
        const l = S.leave.find((x) => x.id === match[2]) ?? fail(404, "Leave request not found");
        const e = emp(l.employeeId, match);
        if (l.status !== "PENDING") fail(400, "This request has already been decided");
        if (whoFrom(config).self.id === e.id) fail(403, "You can't approve your own leave");
        if (!body?.approve && !String(body?.note ?? "").trim()) fail(400, "Give the reason for declining (e.g. coverage), so it isn't ignored");
        if (body.approve && l.type === "ANNUAL" && l.days > balanceOf(e).left + l.days) fail(400, "Not enough annual leave left");
        l.status = body.approve ? "APPROVED" : "DECLINED"; l.decidedAt = Date.now(); l.decidedByName = whoFrom(config).name; l.decisionNote = body.note ?? null;
        log(e.id, `Leave ${body.approve ? "approved" : "declined"}: ${l.from} to ${l.to}${body.note ? ` (${body.note})` : ""}`, whoFrom(config).name);
        return l;
    });
    on("post", new RegExp(`${P}/leave/([^/]+)/cancel$`), ({ body, match }) => {
        const l = S.leave.find((x) => x.id === match[2]) ?? fail(404, "Leave request not found");
        emp(l.employeeId, match);
        if (l.status === "TAKEN" || l.from < today) fail(400, "Leave that has started can't be cancelled; correct the attendance instead");
        l.status = "CANCELLED"; l.decisionNote = body?.reason ?? null;
        return l;
    });

    // ── Reviews and recognition ─────────────────────────────────
    on("get", new RegExp(`${P}/reviews$`), ({ params, match }) => inScope(S.reviews, params, match).filter((r) => (!params.get("period") || r.period === params.get("period")) && (!params.get("role") || r.role === params.get("role"))).sort((a, b) => b.createdAt - a.createdAt));
    /** Scores ParcelFlow can work out for the period (riders), so the manager starts from evidence. */
    const suggest = (e: Employee, period: string): Record<string, { points: number | null; evidence: string }> => {
        const [y, qOrM] = period.split("-");
        const from = qOrM.startsWith("Q") ? new Date(Number(y), (Number(qOrM.slice(1)) - 1) * 3, 1).getTime() : new Date(Number(y), Number(qOrM) - 1, 1).getTime();
        const to = qOrM.startsWith("Q") ? addMonths(from, 3) : addMonths(from, 1);
        const card = scorecardFor(e.role, S.settings.scorecards)!;
        const w = (k: string) => card.dimensions.find((d) => d.key === k)?.weight ?? 0;
        const att = attendanceSummary(S.attendance.filter((a) => a.employeeId === e.id && at(a.date, "12:00") >= from && at(a.date, "12:00") < to));
        const out: Record<string, { points: number | null; evidence: string }> = {
            attendance: { points: att.attendanceRate == null ? null : pointsFrom((att.attendanceRate + (att.punctualityRate ?? 1)) / 2, w("attendance")), evidence: att.expected ? `${att.present}/${att.expected} days present, ${att.late} late` : "No attendance records" },
        };
        if (e.role === "RIDER" && e.userId) {
            const mine = ctx.assignments.filter((a) => a.riderId === e.userId && (a.completedAt ?? 0) >= from && (a.completedAt ?? 0) < to);
            const delivered = mine.filter((a) => a.status === "DELIVERED").length;
            const done = mine.length;
            const obs = fleetState.observations.filter((o) => o.riderId === e.userId && o.at >= from && o.at < to);
            const accidents = fleetState.incidents.filter((i: any) => i.riderId === e.userId && i.type === "ACCIDENT" && i.at >= from && i.at < to).length;
            out.delivery = { points: pointsFrom(done ? delivered / done : null, w("delivery")), evidence: done ? `${delivered}/${done} delivered` : "No deliveries in the period" };
            out.on_time = { points: pointsFrom(done ? 0.92 : null, w("on_time")), evidence: done ? "92% delivered on the promised day" : "No deliveries" };
            out.cash = { points: pointsFrom(1, w("cash")), evidence: "No shortages recorded" };
            out.safety = { points: pointsFrom(1 - accidents * 0.5 - obs.length * 0.2, w("safety")), evidence: `${accidents} accident${accidents === 1 ? "" : "s"}, ${obs.length} risky-habit record${obs.length === 1 ? "" : "s"}` };
            out.pod = { points: pointsFrom(done ? 0.95 : null, w("pod")), evidence: done ? "95% with confirmation code or photo" : "No deliveries" };
        }
        return out;
    };
    on("post", new RegExp(`${P}/reviews$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        if (!/^\d{4}-(Q[1-4]|\d{2})$/.test(String(body?.period ?? ""))) fail(400, "Choose a period like 2026-Q4 or 2026-11");
        if (S.reviews.some((r) => r.employeeId === e.id && r.period === body.period)) fail(409, `${e.name} already has a review for ${body.period}`);
        const card = scorecardFor(e.role, S.settings.scorecards) ?? fail(400, `There's no scorecard for ${e.role.toLowerCase()}s yet; add one under Rules`);
        const plan = S.kpiPlans.find((k) => k.employeeId === e.id && k.period === body.period);
        problems(reviewStartProblems(!!plan, body.noPlanReason));
        const sug = suggest(e, body.period);
        const r: Review = { id: id("rev"), employeeId: e.id, employeeName: e.name, role: e.role, officeId: e.officeId, period: body.period, scorecardVersion: card.version, scores: card.dimensions.map((d) => ({ key: d.key, score: sug[d.key]?.points ?? null, suggested: sug[d.key]?.points ?? null, evidence: sug[d.key]?.evidence ?? "" })), status: "DRAFT", reviewerName: whoFrom(config).name, createdAt: Date.now(), kpiPlanId: plan?.id ?? null, noPlanReason: plan ? null : String(body.noPlanReason).trim() };
        const openDisc = S.cases.find((c) => c.employeeId === e.id && c.kind === "DISCIPLINARY" && c.status !== "CLOSED");
        if (openDisc) r.integrityFlag = `Open disciplinary case ${openDisc.ref}`;
        S.reviews.unshift(r);
        return r;
    });
    on("put", new RegExp(`${P}/reviews/([^/]+)$`), ({ body, match, config }) => {
        const r = S.reviews.find((x) => x.id === match[2]) ?? fail(404, "Review not found");
        emp(r.employeeId, match);
        if (r.status === "FINAL") fail(400, "A final review can't be changed; add a note to the file instead");
        const card = S.settings.scorecards.find((c) => c.role === r.role)!;
        Object.assign(r, { scores: body.scores ?? r.scores, strengths: body.strengths ?? r.strengths, gaps: body.gaps ?? r.gaps, actions: body.actions ?? r.actions, integrityFlag: body.integrityFlag ?? r.integrityFlag });
        if (body.status === "FINAL") {
            problems(reviewProblems(card, r));
            if (r.status !== "DISCUSSED") fail(400, "Discuss the review with the employee before making it final");
            if (!r.actions?.trim()) fail(400, "Agree the development or corrective actions");
            r.finalisedAt = Date.now();
            log(r.employeeId, `Review ${r.period} final: ${reviewTotal(card, r.scores).total}/100`, whoFrom(config).name);
            if (reviewTotal(card, r.scores).total < 70) watchIf(emp(r.employeeId), "LOW_REVIEW", `${r.period}: ${reviewTotal(card, r.scores).total}/100`, whoFrom(config).name);
        }
        r.status = body.status ?? r.status;
        return r;
    });
    // KPI plans (HR-015 step 1)
    on("get", new RegExp(`${P}/kpi-plans$`), ({ params, match }) => inScope(S.kpiPlans, params, match).filter((k) => (!params.get("period") || k.period === params.get("period")) && (!params.get("employeeId") || k.employeeId === params.get("employeeId"))));
    on("post", new RegExp(`${P}/kpi-plans$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        const card = scorecardFor(e.role, S.settings.scorecards) ?? fail(400, "There's no scorecard for this role yet");
        const targets = (body.targets ?? []) as { key: string; target: string }[];
        problems(kpiPlanProblems(card, { period: String(body.period ?? ""), targets }));
        const old = S.kpiPlans.find((k) => k.employeeId === e.id && k.period === body.period);
        if (old && S.reviews.some((r) => r.employeeId === e.id && r.period === body.period)) fail(400, "The review for this period has started; the KPIs can't change now");
        const plan: KpiPlan = { id: old?.id ?? id("kpi"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, role: e.role, period: body.period, scorecardVersion: card.version, targets: card.dimensions.map((d) => ({ key: d.key, target: targets.find((t) => t.key === d.key)!.target.trim() })), note: body.note ?? null, agreedAt: Date.now(), agreedByName: whoFrom(config).name, acknowledgedAt: null };
        S.kpiPlans = S.kpiPlans.filter((k) => k.id !== plan.id).concat(plan);
        log(e.id, `KPIs ${old ? "changed" : "agreed"} for ${plan.period}`, whoFrom(config).name);
        return plan;
    });
    // Retaliation watch (HR-024 step 7): HQ only
    on("get", new RegExp(`${P}/retaliation-watch$`), ({ params, match, config }) => { guardAdmin(match, config, "see the retaliation watch"); return inScope(S.watch, params, match).filter((w) => !params.get("status") || w.status === params.get("status")); });
    on("post", new RegExp(`${P}/retaliation-watch/([^/]+)$`), ({ body, match, config }) => {
        guardAdmin(match, config, "review a fairness check");
        const w = S.watch.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        if (!["CLEARED", "CONCERN"].includes(body?.status)) fail(400, "Choose fair or a concern");
        if (!String(body?.note ?? "").trim()) fail(400, "Check the highlighted fields", { note: "Say what you checked (evidence, timing, who raised it)" });
        Object.assign(w, { status: body.status, reviewNote: body.note.trim(), reviewedByName: whoFrom(config).name, reviewedAt: Date.now() });
        log(w.employeeId, `Fairness check on "${WATCHED_ACTION_LABEL[w.action].toLowerCase()}": ${body.status === "CLEARED" ? "fair" : "concern raised"}`, whoFrom(config).name);
        return w;
    });
    /** HR-019 step 7: what happened after a reward, so incentives that encourage shortcuts are noticed. */
    on("get", new RegExp(`${P}/recognitions$`), ({ params, match }) => inScope(S.recognitions, params, match).map((x) => {
        const e = S.employees.find((y) => y.id === x.employeeId);
        const laterIssues = [
            ...S.cases.filter((c) => c.employeeId === x.employeeId && c.kind === "DISCIPLINARY" && c.openedAt > x.at).map((c) => `disciplinary case ${c.ref}`),
            ...(e?.userId ? fleetState.incidents.filter((i: any) => i.riderId === e.userId && i.at > x.at).map((i: any) => String(i.type ?? "incident").toLowerCase().replace(/_/g, " ")) : []),
            ...(e?.userId ? [fleetState.observations.filter((o) => o.riderId === e.userId && o.at > x.at).length].filter((n) => n > 0).map((n) => `${n} risky-riding record${n === 1 ? "" : "s"}`) : []),
        ];
        return { ...x, laterIssues };
    }));
    on("post", new RegExp(`${P}/recognitions$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        const r = body.reviewId ? S.reviews.find((x) => x.id === body.reviewId) : S.reviews.filter((x) => x.employeeId === e.id && x.status === "FINAL").sort((a, b) => b.createdAt - a.createdAt)[0];
        if (!r || r.status !== "FINAL") fail(400, "Recognition is based on a final review: finish one first");
        const card = S.settings.scorecards.find((c) => c.role === r!.role)!;
        problems(recognitionProblems({ total: reviewTotal(card, r!.scores).total, minScore: S.settings.recognitionMinScore, integrityFlag: r!.integrityFlag, openCases: S.cases.filter((c) => c.employeeId === e.id), card, scores: r!.scores }));
        if (body.amount && isManager(match)) fail(403, "Cash rewards are approved by HQ; recognise without an amount or ask HQ.");
        if (!String(body?.reason ?? "").trim()) fail(400, "Say what result or behaviour is being recognised");
        const rec = { id: id("rec"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, title: body.title || "Recognition", reason: body.reason, amount: body.amount ?? null, at: Date.now(), byName: whoFrom(config).name };
        S.recognitions.unshift(rec);
        log(e.id, `Recognised: ${rec.title}`, rec.byName);
        return rec;
    });

    // ── Cases ───────────────────────────────────────────────────
    on("get", new RegExp(`${P}/cases$`), ({ params, match }) => inScope(S.cases, params, match).filter((c) => visibleCase(c, match) && (!params.get("kind") || c.kind === params.get("kind")) && (!params.get("status") || c.status === params.get("status")) && (!params.get("employeeId") || c.employeeId === params.get("employeeId"))).sort((a, b) => b.openedAt - a.openedAt));
    const kase = (cid: string, m: RegExpMatchArray) => { const c = S.cases.find((x) => x.id === cid) ?? fail(404, "Case not found"); emp(c.employeeId, m); if (!visibleCase(c, m)) fail(403, "This concern is handled by HQ."); return c; };
    on("post", new RegExp(`${P}/cases$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        const who = whoFrom(config).name;
        const ref = caseRef(body.kind);
        const c: HrCase = { id: id("case"), ref, kind: body.kind, employeeId: e.id, employeeName: e.name, officeId: e.officeId, status: "OPEN", openedAt: Date.now(), openedByName: who, summary: String(body.summary ?? ""), notes: [] };
        if (body.kind === "PIP") { Object.assign(c, { standard: body.standard, support: body.support, checkpoints: body.checkpoints ?? [] }); problems(pipProblems(c)); }
        else if (body.kind === "DISCIPLINARY") {
            if (!String(body.allegation ?? "").trim() || !c.summary.trim()) fail(400, "Record what is alleged and the facts known so far");
            if (body.interimAction === "SUSPENDED_WITH_PAY" && isManager(match)) fail(403, "Suspension is decided by HQ");
            Object.assign(c, { allegation: body.allegation, interimAction: body.interimAction ?? "NONE", status: "AWAITING_RESPONSE" });
            if (body.interimAction === "SUSPENDED_WITH_PAY") e.status = "SUSPENDED";
        } else if (body.kind === "GRIEVANCE") {
            if (!c.summary.trim()) fail(400, "Describe the concern");
            Object.assign(c, { category: body.category ?? "OTHER", confidential: !!body.confidential, routedTo: HQ_GRIEVANCES.includes(body.category) || body.confidential ? "HQ" : "BRANCH" });
        } else fail(400, "Unknown case type");
        S.cases.unshift(c);
        log(e.id, `${c.kind === "PIP" ? "Performance plan" : c.kind === "DISCIPLINARY" ? "Disciplinary case" : "Concern"} ${ref} opened`, who);
        if (c.kind !== "GRIEVANCE") watchIf(e, c.kind, `${ref}: ${c.summary}`, who);
        return c;
    });
    on("post", new RegExp(`${P}/cases/([^/]+)/notes$`), ({ body, match, config }) => {
        const c = kase(match[2], match);
        if (c.status === "CLOSED") fail(400, "The case is closed");
        if (!String(body?.text ?? "").trim()) fail(400, "Write the note");
        c.notes.push({ at: Date.now(), byName: whoFrom(config).name, kind: body.kind ?? "NOTE", text: body.text + (body.url ? ` (${body.url})` : "") });
        return c;
    });
    on("post", new RegExp(`${P}/cases/([^/]+)/response$`), ({ body, match, config }) => {
        const c = kase(match[2], match);
        if (!String(body?.response ?? "").trim()) fail(400, "Write the employee's response");
        c.employeeResponse = body.response; c.respondedAt = Date.now(); c.status = "UNDER_REVIEW";
        c.notes.push({ at: Date.now(), byName: whoFrom(config).name, kind: "RESPONSE", text: body.response });
        return c;
    });
    on("post", new RegExp(`${P}/cases/([^/]+)/checkpoints/(\\d+)$`), ({ body, match, config }) => {
        const c = kase(match[2], match);
        const k = c.checkpoints?.[Number(match[3])] ?? fail(404, "Checkpoint not found");
        if (!body?.result || !String(body?.note ?? "").trim()) fail(400, "Record the result and what you saw");
        k.result = body.result; k.note = body.note;
        c.notes.push({ at: Date.now(), byName: whoFrom(config).name, kind: "CHECKPOINT", text: `${k.target}: ${String(body.result).toLowerCase().replace("_", " ")} — ${body.note}` });
        return c;
    });
    on("post", new RegExp(`${P}/cases/([^/]+)/decision$`), ({ body, match, config }) => {
        const c = kase(match[2], match);
        const who = whoFrom(config);
        if (!String(body?.decision ?? "").trim()) fail(400, "Write the decision and the reasons");
        if (c.kind === "DISCIPLINARY") {
            problems(disciplinaryDecisionProblems(c, body.outcome, body.decision, !isManager(match) && who.isAdmin, body.responseWaived));
            if (body.responseWaived && !c.employeeResponse) c.notes.push({ at: Date.now(), byName: who.name, kind: "NOTE", text: `No response: ${body.responseWaived}` });
            c.outcome = body.outcome;
            const e = emp(c.employeeId);
            if (body.outcome === "SUSPENSION") e.status = "SUSPENDED";
            if (body.outcome === "DISMISSAL") { e.status = "NOTICE"; S.exits.push({ id: id("exit"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, officeName: officeName(e.officeId), type: "DISMISSAL", noticeOn: Date.now(), finalDay: Date.now(), reason: `${c.ref}: ${body.decision}`, accountability: accountability(e), clearance: {}, waived: {}, status: "OPEN", createdAt: Date.now() }); }
            else if (e.status === "SUSPENDED" && body.outcome !== "SUSPENSION") e.status = "CONFIRMED";
            c.appealBy = Date.now() + (Number(body.appealDays) || 7) * DAY_MS;
            log(e.id, `${c.ref} decided: ${OUTCOME_LABEL[body.outcome as keyof typeof OUTCOME_LABEL]}`, who.name);
        } else if (c.kind === "PIP") {
            problems(pipCloseProblems(c, body.pipOutcome, body.decision, { newCheckpoint: body.newCheckpoint, now: Date.now() }));
            c.pipOutcome = body.pipOutcome;
            if (body.pipOutcome === "EXTENDED") {
                c.checkpoints = [...(c.checkpoints ?? []), { dueOn: Number(body.newCheckpoint.dueOn), target: body.newCheckpoint.target, result: null }];
                c.notes.push({ at: Date.now(), byName: who.name, kind: "DECISION", text: `Extended: ${body.decision}` });
                log(c.employeeId, `${c.ref} extended to ${new Date(Number(body.newCheckpoint.dueOn)).toDateString()}`, who.name);
                return c;
            }
            log(c.employeeId, `${c.ref} closed: ${PIP_OUTCOME_LABEL[body.pipOutcome as keyof typeof PIP_OUTCOME_LABEL].toLowerCase()}`, who.name);
        }
        if (c.kind === "GRIEVANCE" && c.routedTo === "HQ" && (isManager(match) || !who.isAdmin)) fail(403, "This concern is decided by HQ");
        if (ADMIN_ONLY_OUTCOMES.includes(body.outcome) && isManager(match)) fail(403, "Needs HQ");
        c.decision = body.decision; c.decidedAt = Date.now(); c.decidedByName = who.name; c.status = c.kind === "DISCIPLINARY" ? "DECIDED" : "CLOSED";
        if (c.status === "CLOSED") c.closedAt = Date.now();
        c.notes.push({ at: Date.now(), byName: who.name, kind: "DECISION", text: body.decision });
        return c;
    });
    on("post", new RegExp(`${P}/cases/([^/]+)/status$`), ({ body, match, config }) => {
        const c = kase(match[2], match);
        if (!String(body?.note ?? "").trim()) fail(400, "Add a note");
        if (body.status === "CLOSED" && c.kind === "DISCIPLINARY" && c.status !== "DECIDED" && c.status !== "APPEAL") fail(400, "Decide the case before closing it");
        if (body.status === "CLOSED" && c.appealBy && c.appealBy > Date.now() && c.status === "DECIDED" && !/no appeal|waive/i.test(body.note)) fail(400, "The appeal period hasn't ended; note that the employee won't appeal, or wait");
        c.status = body.status;
        if (body.status === "CLOSED") c.closedAt = Date.now();
        c.notes.push({ at: Date.now(), byName: whoFrom(config).name, kind: body.status === "APPEAL" ? "APPEAL" : "NOTE", text: body.note });
        return c;
    });

    // ── Moves ───────────────────────────────────────────────────
    const moveOut = (m: Movement) => { const e = emp(m.employeeId); const a = accountability(e); return { ...m, accountability: a, clearance: { ...m.clearance, ...(m.status === "COMPLETED" ? {} : autoClearance(a, !!m.clearance.access)) } }; };
    on("get", new RegExp(`${P}/movements$`), ({ params, match }) => {
        const o = scopedOffice(params, match);
        return S.movements.filter((m) => (!o || m.fromOfficeId === o || m.toOfficeId === o) && (!params.get("status") || m.status === params.get("status"))).map(moveOut).sort((a, b) => b.effectiveOn - a.effectiveOn);
    });
    on("post", new RegExp(`${P}/movements$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        if (!String(body?.reason ?? "").trim() || !body?.effectiveOn) fail(400, "Give the reason and the effective date");
        if (body.kind === "ACTING" && !body.endsOn) fail(400, "An acting appointment needs an end date");
        if (body.newSalary != null && isManager(match)) fail(403, "Pay changes are proposed by HQ");
        if (S.movements.some((m) => m.employeeId === e.id && ["PROPOSED", "APPROVED"].includes(m.status))) fail(409, `${e.name} already has a move in progress`);
        const m: Movement = { id: id("mv"), employeeId: e.id, employeeName: e.name, kind: body.kind, fromOfficeId: e.officeId, fromOfficeName: officeName(e.officeId), toOfficeId: body.toOfficeId || e.officeId, toOfficeName: officeName(body.toOfficeId || e.officeId), fromRole: e.role, toRole: body.toRole || e.role, newJobTitle: body.newJobTitle ?? null, effectiveOn: body.effectiveOn, endsOn: body.endsOn ?? null, reason: body.reason, newSalary: body.newSalary ?? null, status: "PROPOSED", proposedByName: whoFrom(config).name, clearance: {}, waived: {} };
        if (body.kind === "TRANSFER" && m.toOfficeId === m.fromOfficeId) fail(400, "Choose the new station");
        if (body.kind !== "TRANSFER" && m.toRole === m.fromRole && !m.newJobTitle) fail(400, "Choose the new role or title");
        S.movements.unshift(m);
        log(e.id, `${m.kind.toLowerCase()} proposed: ${m.fromOfficeName} ${m.fromRole.toLowerCase()} → ${m.toOfficeName} ${m.toRole.toLowerCase()}`, m.proposedByName);
        if (m.kind === "TRANSFER") watchIf(e, "TRANSFER", `${m.fromOfficeName} → ${m.toOfficeName}: ${m.reason}`, m.proposedByName ?? "");
        return moveOut(m);
    });
    on("post", new RegExp(`${P}/movements/([^/]+)/decision$`), ({ body, match, config }) => {
        guardAdmin(match, config, "approve transfers, promotions and acting appointments");
        const m = S.movements.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        if (m.status !== "PROPOSED") fail(400, "Already decided");
        m.status = body?.approve ? "APPROVED" : "CANCELLED"; m.approvedByName = whoFrom(config).name; m.approvedAt = Date.now();
        log(m.employeeId, `${m.kind.toLowerCase()} ${body?.approve ? "approved" : "not approved"}${body?.note ? `: ${body.note}` : ""}`, m.approvedByName);
        return moveOut(m);
    });
    const tick = (target: { clearance: Partial<Record<string, boolean>>; waived: Partial<Record<string, string>> }, body: any, m: RegExpMatchArray, config: any) => {
        const item = CLEARANCE_ITEMS.find((i) => i.key === body?.key) ?? fail(400, "Unknown clearance item");
        if (body.waiveReason !== undefined) {
            guardAdmin(m, config, "waive a clearance item");
            if (!String(body.waiveReason).trim()) fail(400, "Give the reason for waiving it (e.g. police report for a stolen phone)");
            target.waived[item.key] = body.waiveReason;
            return;
        }
        if (item.auto && item.key !== "access") fail(400, `"${item.label}" is checked from ParcelFlow records; settle it there (or HQ can waive it)`);
        target.clearance[item.key] = !!body.done;
    };
    on("post", new RegExp(`${P}/movements/([^/]+)/clearance$`), ({ body, match, config }) => {
        const mv = S.movements.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        emp(mv.employeeId, match);
        tick(mv, body, match, config);
        return moveOut(mv);
    });
    on("post", new RegExp(`${P}/movements/([^/]+)/complete$`), ({ body, match, config }) => {
        const mv = S.movements.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        const e = emp(mv.employeeId, match);
        if (mv.status !== "APPROVED") fail(400, "The move must be approved by HQ first");
        if (mv.effectiveOn > Date.now() + DAY_MS) fail(400, "The move takes effect on the effective date");
        if (!String(body?.handoverNote ?? "").trim()) fail(400, "Record the handover (what was handed to whom)");
        const out = moveOut(mv);
        const left = clearanceOutstanding({ ...out.clearance, access: true }, mv.waived, false);
        if (left.length) fail(400, `Not cleared yet: ${left.map((i) => i.label.toLowerCase()).join("; ")}. ${accountabilityText(out.accountability).join("; ")}`.trim());
        // "Transfer does not erase unresolved accountability from the previous role."
        e.officeId = mv.toOfficeId; e.officeName = officeName(mv.toOfficeId); e.role = mv.toRole; if (mv.newJobTitle) e.jobTitle = mv.newJobTitle;
        if (mv.kind === "ACTING") e.status = "ACTING";
        if (mv.kind === "PROMOTION" && mv.newSalary != null) { S.salary.push({ id: id("sal"), employeeId: e.id, at: Date.now(), effectiveOn: mv.effectiveOn, from: e.monthlySalary ?? null, to: mv.newSalary, reason: `Promotion to ${mv.newJobTitle ?? mv.toRole}`, approvedByName: mv.approvedByName ?? undefined }); e.monthlySalary = mv.newSalary; }
        mv.clearance.access = true; mv.handoverNote = body.handoverNote; mv.status = "COMPLETED"; mv.completedAt = Date.now(); mv.reviewOn = mv.kind === "PROMOTION" ? addMonths(Date.now(), 3) : mv.endsOn ?? null;
        log(e.id, `${mv.kind.toLowerCase()} completed: now ${e.jobTitle} at ${e.officeName}; ParcelFlow access updated`, whoFrom(config).name);
        // HR-026 step 5: an acting appointment by a named backup is a real test of the backup.
        if (mv.kind === "ACTING") S.critical.filter((c) => c.backupId === e.id).forEach((c) => { c.lastTestedAt = Date.now(); c.lastTest = { result: "READY", note: `Acting ${mv.newJobTitle ?? mv.toRole.toLowerCase()} from ${iso(mv.effectiveOn)}${mv.endsOn ? ` to ${iso(mv.endsOn)}` : ""}. Confirm the result after the review.`, byName: whoFrom(config).name, movementId: mv.id }; });
        return moveOut(mv);
    });
    on("post", new RegExp(`${P}/movements/([^/]+)/orientation$`), ({ body, match, config }) => {
        const mv = S.movements.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        emp(mv.employeeId, match);
        if (mv.status !== "COMPLETED") fail(400, "Orientation is recorded once the move is complete");
        if (!String(body?.note ?? "").trim()) fail(400, "Check the highlighted fields", { note: "Say what was covered: team, routes, local procedures, keys and access" });
        mv.orientation = { at: Date.now(), byName: whoFrom(config).name, note: body.note.trim() };
        log(mv.employeeId, `Orientation at ${mv.toOfficeName ?? officeName(mv.toOfficeId)} done`, whoFrom(config).name);
        return moveOut(mv);
    });

    // ── Exits ───────────────────────────────────────────────────
    const exitOut = (x: Exit) => { const e = emp(x.employeeId); const a = x.status === "CLOSED" ? x.accountability : accountability(e); return { ...x, officeName: officeName(x.officeId), accountability: a, clearance: { ...x.clearance, ...(x.status === "CLOSED" ? {} : autoClearance(a, !e.accessActive)) } }; };
    on("get", new RegExp(`${P}/exits$`), ({ params, match }) => inScope(S.exits, params, match).filter((x) => !params.get("status") || x.status === params.get("status")).map(exitOut).sort((a, b) => a.finalDay - b.finalDay));
    on("post", new RegExp(`${P}/exits$`), ({ body, match, config }) => {
        const e = emp(body?.employeeId, match);
        if (S.exits.some((x) => x.employeeId === e.id && x.status === "OPEN")) fail(409, `${e.name} already has an exit in progress`);
        if (["TERMINATION", "DISMISSAL"].includes(body?.type) && isManager(match)) fail(403, "Termination and dismissal are decided by HQ (dismissal through a disciplinary case).");
        if (!body?.finalDay || !body?.noticeOn) fail(400, "Give the notice date and the final working day");
        if (body.finalDay < body.noticeOn) fail(400, "The final day can't be before the notice date");
        const x: Exit = { id: id("exit"), employeeId: e.id, employeeName: e.name, officeId: e.officeId, officeName: officeName(e.officeId), type: body.type, noticeOn: body.noticeOn, finalDay: body.finalDay, reason: body.reason ?? null, documentUrl: body.documentUrl ?? null, accountability: accountability(e), clearance: {}, waived: {}, status: "OPEN", createdAt: Date.now() };
        S.exits.unshift(x);
        e.status = "NOTICE";
        // Taken off future schedules and new assignments (HR-025 step 4): the leave they had booked after the final day is cancelled.
        S.leave.filter((l) => l.employeeId === e.id && l.status !== "TAKEN" && l.from > iso(x.finalDay)).forEach((l) => { l.status = "CANCELLED"; l.decisionNote = "Leaving before these dates"; });
        log(e.id, `Exit started: ${x.type.toLowerCase().replace(/_/g, " ")}, final day ${iso(x.finalDay)}`, whoFrom(config).name);
        if (!["RESIGNATION", "END_OF_ASSIGNMENT", "RETIREMENT", "DEATH"].includes(x.type)) watchIf(e, "EXIT", `${x.type.toLowerCase().replace(/_/g, " ")}: ${x.reason ?? ""}`, whoFrom(config).name);
        return exitOut(x);
    });
    on("post", new RegExp(`${P}/exits/([^/]+)/clearance$`), ({ body, match, config }) => {
        const x = S.exits.find((y) => y.id === match[2]) ?? fail(404, "Not found");
        emp(x.employeeId, match);
        if (body?.key === "access" && body.waiveReason === undefined) fail(400, "Use Remove access now (or it's removed automatically after the final day)");
        if (body?.key === "final_pay" && body.done && x.finalPayAmount == null) fail(400, "Enter the final pay amount first");
        tick(x, body, match, config);
        return exitOut(x);
    });
    on("put", new RegExp(`${P}/exits/([^/]+)$`), ({ body, match }) => {
        const x = S.exits.find((y) => y.id === match[2]) ?? fail(404, "Not found");
        emp(x.employeeId, match);
        if (body?.finalPayAmount !== undefined && isManager(match)) fail(403, "Final pay is worked out by HQ / finance");
        Object.assign(x, body);
        return exitOut(x);
    });
    on("post", new RegExp(`${P}/exits/([^/]+)/remove-access$`), ({ match, config }) => {
        const x = S.exits.find((y) => y.id === match[2]) ?? fail(404, "Not found");
        const e = emp(x.employeeId, match);
        e.accessActive = false; x.accessRemovedAt = Date.now();
        log(e.id, "ParcelFlow access removed", whoFrom(config).name);
        return exitOut(x);
    });
    on("post", new RegExp(`${P}/exits/([^/]+)/close$`), ({ match, config }) => {
        const x = S.exits.find((y) => y.id === match[2]) ?? fail(404, "Not found");
        const e = emp(x.employeeId, match);
        const out = exitOut(x);
        const left = clearanceOutstanding(out.clearance, x.waived, true);
        if (left.length) fail(400, `Not cleared yet: ${left.map((i) => i.label.toLowerCase()).join("; ")}.${accountabilityText(out.accountability).length ? ` ${accountabilityText(out.accountability).join("; ")}.` : ""} "Separation does not cancel unresolved accountability."`);
        if (x.finalDay > Date.now() + DAY_MS) fail(400, "Close the exit after the final working day");
        if (DEVELOPMENTAL_TYPES.includes(e.employmentType) && !e.endAssessment) fail(400, "Record the end-of-assignment assessment first (HR-023 step 7).");
        x.accountability = out.accountability; x.clearance = out.clearance; x.status = "CLOSED"; x.closedAt = Date.now(); x.closedByName = whoFrom(config).name;
        e.status = "SEPARATED"; e.accessActive = false;
        log(e.id, "Separated; record kept", x.closedByName);
        return exitOut(x);
    });

    // ── Succession ──────────────────────────────────────────────
    on("get", new RegExp(`${P}/critical-roles$`), ({ params, match }) => { refreshCritical(); return inScope(S.critical, params, match); });
    const saveCrit = ({ body, match, config }: any) => {
        const holder = emp(body?.holderId, match);
        if (!String(body?.title ?? "").trim() || !String(body?.criticalTasks ?? "").trim()) fail(400, "Name the role and its critical tasks");
        if (body.backupId && body.backupId === body.holderId) fail(400, "The backup must be someone else");
        let c = body.id ? S.critical.find((x) => x.id === body.id) : undefined;
        if (body.id && !c) fail(404, "Not found");
        if (!c) { c = { id: id("crit"), officeId: holder.officeId, title: "", holderId: "", holderRole: holder.role, readiness: "NONE", criticalTasks: "" }; S.critical.push(c); }
        Object.assign(c, { title: body.title, holderId: holder.id, holderRole: holder.role, backupId: body.backupId || null, criticalTasks: body.criticalTasks, officeId: holder.officeId, officeName: officeName(holder.officeId), lastReviewedAt: Date.now() });
        refreshCritical();
        void config;
        return c;
    };
    on("post", new RegExp(`${P}/critical-roles$`), saveCrit);
    on("put", new RegExp(`${P}/critical-roles/([^/]+)$`), (x) => saveCrit({ ...x, body: { ...x.body, id: x.match[2] } }));
    on("post", new RegExp(`${P}/critical-roles/([^/]+)/test$`), ({ body, match, config }) => {
        const c = inScope(S.critical, new URLSearchParams(), match).find((x) => x.id === match[2]) ?? fail(404, "Not found");
        if (!c.backupId) fail(400, "Name a backup first");
        if (!["READY", "NEEDS_WORK"].includes(body?.result)) fail(400, "Say how the test went");
        if (!String(body?.note ?? "").trim()) fail(400, "Check the highlighted fields", { note: "Say what they covered and how it went" });
        c.lastTestedAt = Number(body.at) || Date.now();
        c.lastTest = { result: body.result, note: body.note.trim(), byName: whoFrom(config).name, movementId: body.movementId ?? null };
        log(c.backupId!, `Backup test for ${c.title}: ${body.result === "READY" ? "ready" : "needs more work"}`, whoFrom(config).name);
        return c;
    });
    on("post", new RegExp(`${P}/critical-roles/([^/]+)/review$`), ({ match }) => { const c = S.critical.find((x) => x.id === match[2]) ?? fail(404, "Not found"); c.lastReviewedAt = Date.now(); refreshCritical(); return c; });

    // ── Payroll input ───────────────────────────────────────────
    on("post", new RegExp(`${P}/payroll-adjustments$`), ({ body, match, config }) => {
        guardAdmin(match, config, "record pay adjustments");
        const e = emp(body?.employeeId);
        const { errors } = payAdjustmentProblems(body ?? {}, e.monthlySalary);
        if (Object.keys(errors).length) fail(400, "Check the highlighted fields", errors);
        const a: PayAdjustment = { id: id("adj"), employeeId: e.id, month: body.month, kind: body.kind, amount: Number(body.amount), hours: body.kind === "OVERTIME" ? Number(body.hours) : null, reason: body.reason.trim(), evidenceUrl: body.evidenceUrl ?? null, approvedByName: whoFrom(config).name, at: Date.now() };
        S.payAdjustments.push(a);
        log(e.id, `${PAY_ADJUSTMENT_LABEL[a.kind]} for ${a.month}: GHS ${a.amount.toFixed(2)} (${a.reason})`, a.approvedByName);
        return a;
    });
    on("delete", new RegExp(`${P}/payroll-adjustments/([^/]+)$`), ({ match, config }) => {
        guardAdmin(match, config, "remove pay adjustments");
        const a = S.payAdjustments.find((x) => x.id === match[2]) ?? fail(404, "Not found");
        S.payAdjustments = S.payAdjustments.filter((x) => x.id !== a.id);
        log(a.employeeId, `${PAY_ADJUSTMENT_LABEL[a.kind]} for ${a.month} removed`, whoFrom(config).name);
        return { ok: true };
    });
    on("get", new RegExp(`${P}/payroll-input$`), ({ params, match, config }) => {
        guardAdmin(match, config, "see payroll input");
        const month = params.get("month") ?? today.slice(0, 7);
        const from = `${month}-01`, to = iso(addMonths(new Date(`${from}T00:00:00`).getTime(), 1) - DAY_MS);
        const mStart = new Date(`${from}T00:00:00`).getTime(), mEnd = new Date(`${to}T23:59:59`).getTime();
        return inScope(S.employees, params, match).filter((e) => e.startDate <= mEnd && (!["SEPARATED", "ARCHIVED"].includes(e.status) || (S.exits.find((x) => x.employeeId === e.id)?.finalDay ?? 0) >= mStart)).map((e): PayrollInputRow => {
            const adjustments = S.payAdjustments.filter((a) => a.employeeId === e.id && a.month === month);
            const sumOf = (k: PayAdjustment["kind"]) => adjustments.filter((a) => a.kind === k).reduce((t, a) => t + a.amount, 0);
            const att = S.attendance.filter((a) => a.employeeId === e.id && a.date >= from && a.date <= to);
            const sum = attendanceSummary(att);
            const unpaid = S.leave.filter((l) => l.employeeId === e.id && l.type === "UNPAID" && ["APPROVED", "TAKEN"].includes(l.status) && overlaps(l, { from, to })).reduce((t, l) => t + l.days, 0);
            const changes = S.salary.filter((s) => s.employeeId === e.id && s.effectiveOn >= mStart && s.effectiveOn <= mEnd).map((s) => `${s.from == null ? "Starting salary" : `Salary GHS ${s.from} → ${s.to}`} (${s.reason}; approved by ${s.approvedByName ?? "?"})`);
            const ex = S.exits.find((x) => x.employeeId === e.id);
            const flags = [
                e.startDate >= mStart ? "New hire this month: check the first pay is pro-rated" : null,
                ex && ex.finalDay <= mEnd ? `Leaving ${iso(ex.finalDay)}: final pay only; remove from next month` : null,
                e.status === "SUSPENDED" ? "Suspended: check pay status with HR" : null,
                !e.accessActive && !["SEPARATED", "ARCHIVED"].includes(e.status) && e.status !== "PRE_START" && e.status !== "ONBOARDING" ? "No ParcelFlow access but on payroll: confirm still employed" : null,
                sum.absent >= 3 ? `${sum.absent} unexplained absences: confirm before paying` : null,
                S.recognitions.some((r) => r.employeeId === e.id && r.amount && r.at >= mStart && r.at <= mEnd) ? "Recognition reward to pay" : null,
            ].filter((x): x is string => !!x);
            return { employeeId: e.id, staffNo: e.staffNo, name: e.name, officeName: officeName(e.officeId), status: e.status, monthlySalary: e.monthlySalary ?? null, allowances: e.allowances ?? null, daysExpected: sum.expected, daysWorked: sum.present, unpaidLeaveDays: unpaid, absences: sum.absent, changes, flags: e.monthlySalary && sumOf("DEDUCTION") > e.monthlySalary / 3 ? [...flags, "Deductions over a third of salary: confirm with the employee"] : flags, adjustments, overtime: sumOf("OVERTIME"), variablePay: sumOf("VARIABLE"), deductions: sumOf("DEDUCTION") };
        });
    });

    // ── Self-service ────────────────────────────────────────────
    const ME = "^/api-(rider|frontdesk|call-center|admin)/people/me";
    const me = (config: any) => whoFrom(config).self;
    on("get", new RegExp(`${ME}$`), ({ config }) => {
        const e = me(config);
        return {
            employee: { ...withSummary(e), monthlySalary: e.monthlySalary, allowances: e.allowances },
            training: recordsOf(e.id), attendance: S.attendance.filter((a) => a.employeeId === e.id && a.date >= iso(Date.now() - 14 * DAY_MS)).map(withReport).sort((x, y) => (x.date < y.date ? 1 : -1)),
            reports: S.reports.filter((r) => r.employeeId === e.id && r.date >= today),
            kpiPlans: S.kpiPlans.filter((k) => k.employeeId === e.id).sort((a, b) => (a.period < b.period ? 1 : -1)),
            leave: S.leave.filter((l) => l.employeeId === e.id), leaveBalance: balanceOf(e),
            reviews: S.reviews.filter((r) => r.employeeId === e.id && r.status !== "DRAFT"),
            concerns: S.cases.filter((c) => c.employeeId === e.id && (c.kind === "GRIEVANCE" || c.kind === "DISCIPLINARY" || c.kind === "PIP")).map((c) => (c.kind === "GRIEVANCE" ? c : { ...c, notes: c.notes.filter((n) => n.kind !== "NOTE") })),
            probation: S.probations.find((p) => p.employeeId === e.id && !p.decision) ?? null,
            colleagues: S.employees.filter((x) => x.officeId === e.officeId && x.id !== e.id && WORKING_STATUSES.includes(x.status)).map((x) => ({ id: x.id, name: x.name })),
        };
    });
    on("post", new RegExp(`${ME}/leave$`), ({ body, config }) => createLeave(me(config), body, false, me(config).name));
    on("post", new RegExp(`${ME}/leave/([^/]+)/cancel$`), ({ match, config }) => {
        const l = S.leave.find((x) => x.id === match[2] && x.employeeId === me(config).id) ?? fail(404, "Not found");
        if (!["PENDING", "APPROVED"].includes(l.status) || l.from <= today) fail(400, "Only future leave can be cancelled");
        l.status = "CANCELLED";
        return l;
    });
    on("post", new RegExp(`${ME}/concerns$`), ({ body, config }) => {
        const e = me(config);
        if (!String(body?.summary ?? "").trim()) fail(400, "Check the highlighted fields", { summary: "Describe what happened, when and who was involved" });
        const c: HrCase = { id: id("case"), ref: caseRef("GRIEVANCE"), kind: "GRIEVANCE", employeeId: e.id, employeeName: e.name, officeId: e.officeId, status: "OPEN", openedAt: Date.now(), openedByName: e.name, summary: body.summary, category: body.category ?? "OTHER", confidential: !!body.confidential, routedTo: HQ_GRIEVANCES.includes(body.category) || body.confidential ? "HQ" : "BRANCH", notes: [] };
        S.cases.unshift(c);
        return c;
    });
    on("post", new RegExp(`${ME}/cases/([^/]+)/response$`), ({ body, match, config }) => {
        const c = S.cases.find((x) => x.id === match[2] && x.employeeId === me(config).id) ?? fail(404, "Not found");
        if (c.kind !== "DISCIPLINARY" || c.status !== "AWAITING_RESPONSE") fail(400, "This case isn't waiting for your response");
        if (!String(body?.response ?? "").trim()) fail(400, "Write your response");
        c.employeeResponse = body.response; c.respondedAt = Date.now(); c.status = "UNDER_REVIEW";
        c.notes.push({ at: Date.now(), byName: me(config).name, kind: "RESPONSE", text: body.response });
        return c;
    });
    on("post", new RegExp(`${ME}/kpi-plans/([^/]+)/acknowledge$`), ({ body, match, config }) => {
        const k = S.kpiPlans.find((x) => x.id === match[2] && x.employeeId === me(config).id) ?? fail(404, "Not found");
        k.acknowledgedAt = Date.now(); k.employeeNote = String(body?.note ?? "").trim() || null;
        log(k.employeeId, `Read and acknowledged the KPIs for ${k.period}`, me(config).name);
        return k;
    });
    on("post", new RegExp(`${ME}/reviews/([^/]+)/comment$`), ({ body, match, config }) => {
        const r = S.reviews.find((x) => x.id === match[2] && x.employeeId === me(config).id) ?? fail(404, "Not found");
        r.employeeComment = String(body?.comment ?? "").trim() || null;
        return r;
    });
    on("post", new RegExp(`${ME}/attendance/report$`), ({ body, config }) => {
        const e = me(config);
        const b = { date: String(body?.date ?? today), kind: String(body?.kind ?? ""), reason: String(body?.reason ?? ""), expectedAt: body?.expectedAt ?? null };
        problems(attendanceReportProblems(b, today));
        if (leaveOn(e.id, b.date)) fail(400, "You're on approved leave that day");
        const row = S.attendance.find((a) => a.employeeId === e.id && a.date === b.date);
        if (row?.clockInAt) fail(400, "You've already clocked in that day");
        S.reports = S.reports.filter((r) => !(r.employeeId === e.id && r.date === b.date));
        const r = { id: id("rep"), employeeId: e.id, date: b.date, kind: b.kind as "LATE" | "ABSENT", reason: b.reason.trim(), expectedAt: b.kind === "LATE" ? b.expectedAt : null, at: Date.now() };
        S.reports.push(r);
        log(e.id, `Reported ${r.kind === "LATE" ? `late (expects ${r.expectedAt})` : "absent"} for ${b.date}: ${r.reason}`, e.name);
        return r;
    });
    on("delete", new RegExp(`${ME}/attendance/report/(\\d{4}-\\d{2}-\\d{2})$`), ({ match, config }) => {
        const e = me(config);
        S.reports = S.reports.filter((r) => !(r.employeeId === e.id && r.date === match[2]));
        return { ok: true };
    });
    on("post", new RegExp(`${ME}/clock-(in|out)$`), ({ match, config }) => {
        const e = me(config);
        const shift = e.shiftStart ?? S.settings.defaultShiftStart;
        let row = S.attendance.find((a) => a.employeeId === e.id && a.date === today);
        if (match[2] === "in") {
            if (row?.clockInAt) fail(409, `You clocked in at ${new Date(row.clockInAt).toTimeString().slice(0, 5)}`);
            if (!row) { row = { id: id("att"), employeeId: e.id, date: today, shiftStart: shift, status: "PRESENT" }; S.attendance.push(row); }
            row.clockInAt = Date.now(); row.source = e.role === "RIDER" ? "RIDER_ONLINE" : "STAFF_LOGIN";
            row.status = attendanceStatusOf(today, shift, row.clockInAt, S.settings.lateGraceMinutes, false);
        } else {
            if (!row?.clockInAt) return fail(400, "You haven't clocked in today");
            row.clockOutAt = Date.now();
        }
        return row;
    });
};
