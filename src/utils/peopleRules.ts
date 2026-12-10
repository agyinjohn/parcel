/**
 * People, HR & training (SOP Volume 9): the rules the screens and the backend share.
 * Pure functions only, so they can be tested and copied to the server.
 */

export const DAY_MS = 864e5;

// ── Employees (HR-007, HR-008, Appendix F) ─────────────────────────
export type EmploymentType = "PERMANENT" | "FIXED_TERM" | "TEMPORARY" | "INTERN" | "NATIONAL_SERVICE" | "CASUAL";
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
    PERMANENT: "Permanent", FIXED_TERM: "Fixed term", TEMPORARY: "Temporary", INTERN: "Intern", NATIONAL_SERVICE: "National service", CASUAL: "Casual",
};
/** Temporary, intern and national service staff must have an end date and a named supervisor (HR-023). */
export const DEVELOPMENTAL_TYPES: EmploymentType[] = ["TEMPORARY", "INTERN", "NATIONAL_SERVICE"];

export type EmployeeStatus =
    | "PRE_START" | "ONBOARDING" | "PROBATION" | "CONFIRMED" | "ACTING" | "ON_LEAVE" | "SUSPENDED" | "NOTICE" | "EXIT_CLEARANCE" | "SEPARATED" | "ARCHIVED";
export const EMPLOYEE_STATUS_LABEL: Record<EmployeeStatus, string> = {
    PRE_START: "Pre-start", ONBOARDING: "Onboarding", PROBATION: "Probation", CONFIRMED: "Confirmed", ACTING: "Acting", ON_LEAVE: "On leave",
    SUSPENDED: "Suspended", NOTICE: "Serving notice", EXIT_CLEARANCE: "Exit clearance", SEPARATED: "Separated", ARCHIVED: "Archived",
};
/** Statuses that count as working staff (on schedules, expected at work). */
export const WORKING_STATUSES: EmployeeStatus[] = ["ONBOARDING", "PROBATION", "CONFIRMED", "ACTING", "NOTICE"];

export type StaffRole = "RIDER" | "FRONTDESK" | "MANAGER" | "CALLER" | "ADMIN";
export const ROLE_LABEL: Record<StaffRole, string> = { RIDER: "Rider", FRONTDESK: "Front desk", MANAGER: "Branch manager", CALLER: "Call centre", ADMIN: "Admin / HQ" };

// ── Personnel file checklist (Appendix A) ─────────────────────────
export type FileDocType =
    | "CV" | "OFFER" | "CONTRACT" | "JOB_DESCRIPTION" | "GHANA_CARD" | "DRIVING_LICENCE" | "GUARANTOR" | "POLICY_ACK" | "BANK_MOMO" | "SSNIT" | "ASSIGNMENT_LETTER" | "OTHER";
export const FILE_DOC_LABEL: Record<FileDocType, string> = {
    CV: "Application / CV", OFFER: "Offer letter", CONTRACT: "Signed contract", JOB_DESCRIPTION: "Job description", GHANA_CARD: "Ghana Card (ID)",
    DRIVING_LICENCE: "Driving licence", GUARANTOR: "Guarantor form", POLICY_ACK: "Policy acknowledgement (conduct, cash, parcels, data)",
    BANK_MOMO: "Bank / MoMo pay details", SSNIT: "SSNIT number", ASSIGNMENT_LETTER: "Assignment letter", OTHER: "Other",
};
/** Documents every file needs, plus extras by role and employment type. */
export const requiredFileDocs = (role: StaffRole, type: EmploymentType): FileDocType[] => {
    const docs: FileDocType[] = ["CV", "CONTRACT", "JOB_DESCRIPTION", "GHANA_CARD", "POLICY_ACK", "BANK_MOMO"];
    if (type === "PERMANENT" || type === "FIXED_TERM") docs.push("SSNIT");
    if (DEVELOPMENTAL_TYPES.includes(type)) docs.splice(docs.indexOf("CONTRACT"), 1, "ASSIGNMENT_LETTER");
    if (role === "RIDER") docs.push("DRIVING_LICENCE", "GUARANTOR");
    return docs;
};
export interface FileDoc { id: string; employeeId: string; type: FileDocType; url?: string | null; number?: string | null; expiresOn?: number | null; addedAt: number; addedByName?: string }
export const fileCompleteness = (role: StaffRole, type: EmploymentType, docs: Pick<FileDoc, "type" | "expiresOn">[], now: number) => {
    const required = requiredFileDocs(role, type);
    const missing = required.filter((t) => !docs.some((d) => d.type === t && (!d.expiresOn || d.expiresOn > now)));
    return { required: required.length, have: required.length - missing.length, missing, complete: missing.length === 0 };
};

// ── Onboarding (HR-009) ───────────────────────────────────────────
export const ONBOARDING_ITEMS: { key: string; label: string }[] = [
    { key: "terms", label: "Employment terms confirmed with the employee" },
    { key: "intro", label: "M&M purpose, service promise and structure explained" },
    { key: "schedule", label: "Reporting line, work schedule and communication channels explained" },
    { key: "kit", label: "Uniform, staff ID and equipment issued" },
    { key: "access", label: "ParcelFlow account created with the right role and station" },
    { key: "obligations", label: "Conduct, safety, parcel, cash and customer-data rules explained" },
    { key: "policy_ack", label: "Policy acknowledgement signed" },
    { key: "sops", label: "Relevant SOP volumes introduced" },
    { key: "trainer", label: "Trainer / supervisor assigned" },
];

// ── Training-first authorisation (HR-010, Appendix G) ─────────────
export interface Competency {
    key: string;
    label: string;
    roles: StaffRole[];
    /** Cash, parcel custody, fleet safety or system control: no independent work until authorised. */
    controlled: boolean;
    sop: string;
}
export const COMPETENCIES: Competency[] = [
    { key: "parcel_custody", label: "Parcel custody, scanning and handover", roles: ["RIDER", "FRONTDESK", "MANAGER"], controlled: true, sop: "Vol. 2–4" },
    { key: "pod", label: "Delivery confirmation (POD) and failed-delivery reasons", roles: ["RIDER"], controlled: true, sop: "Vol. 4" },
    { key: "cash_collection", label: "Collecting cash/MoMo and handing it in", roles: ["RIDER"], controlled: true, sop: "Vol. 5" },
    { key: "safe_riding", label: "Daily inspection and safe riding", roles: ["RIDER"], controlled: true, sop: "Vol. 7" },
    { key: "rider_app", label: "Using the ParcelFlow rider app", roles: ["RIDER"], controlled: false, sop: "App guide" },
    { key: "intake", label: "Parcel intake, labelling and shelving", roles: ["FRONTDESK", "MANAGER"], controlled: true, sop: "Vol. 2" },
    { key: "counter_cash", label: "Counter cash, receipts and daily cash-up", roles: ["FRONTDESK", "MANAGER"], controlled: true, sop: "Vol. 5" },
    { key: "customer_service", label: "Customer service and complaints", roles: ["FRONTDESK", "CALLER", "RIDER"], controlled: false, sop: "Vol. 6" },
    { key: "data_privacy", label: "Customer data and privacy", roles: ["FRONTDESK", "CALLER", "MANAGER", "RIDER"], controlled: true, sop: "Vol. 8" },
    { key: "call_handling", label: "Call handling and escalation", roles: ["CALLER"], controlled: false, sop: "Vol. 6" },
    { key: "dispatch", label: "Assigning parcels and route planning", roles: ["MANAGER"], controlled: true, sop: "Vol. 4" },
    { key: "reconciliation", label: "Rider and branch reconciliation", roles: ["MANAGER"], controlled: true, sop: "Vol. 5" },
    { key: "fleet_control", label: "Fleet control: inspections, check-out, defects", roles: ["MANAGER"], controlled: true, sop: "Vol. 7" },
    { key: "people_mgmt", label: "Managing people: attendance, leave, probation, discipline", roles: ["MANAGER"], controlled: false, sop: "Vol. 9" },
];
export const competency = (key: string) => COMPETENCIES.find((c) => c.key === key);
export const competenciesFor = (role: StaffRole) => COMPETENCIES.filter((c) => c.roles.includes(role));

/** Appendix G: the training record for one person and one competency. */
export interface TrainingRecord {
    id: string;
    employeeId: string;
    competency: string;
    explainedAt?: number | null;
    demonstratedAt?: number | null;
    supervisedPracticeAt?: number | null;
    assessedAt?: number | null;
    /** 0–100 on the practical checklist/test. */
    assessmentScore?: number | null;
    assessmentPassed?: boolean | null;
    gaps?: string | null;
    authorizedAt?: number | null;
    authorizedByName?: string | null;
    trainerName?: string | null;
    refresherDueOn?: number | null;
}
export type TrainingState = "NOT_STARTED" | "IN_TRAINING" | "RETRAIN" | "READY_TO_AUTHORISE" | "AUTHORISED" | "REFRESHER_DUE" | "LAPSED";
export const TRAINING_STATE_LABEL: Record<TrainingState, string> = {
    NOT_STARTED: "Not started", IN_TRAINING: "In training", RETRAIN: "Retrain", READY_TO_AUTHORISE: "Ready to sign off",
    AUTHORISED: "Signed off", REFRESHER_DUE: "Refresher due", LAPSED: "Refresher overdue",
};
export const TRAINING_STEPS: { key: keyof TrainingRecord; label: string }[] = [
    { key: "explainedAt", label: "Explained" },
    { key: "demonstratedAt", label: "Demonstrated" },
    { key: "supervisedPracticeAt", label: "Supervised practice" },
    { key: "assessedAt", label: "Assessed" },
    { key: "authorizedAt", label: "Signed off" },
];

export const trainingState = (r: TrainingRecord | undefined, now: number, refresherWarnDays = 30): TrainingState => {
    if (!r) return "NOT_STARTED";
    if (r.authorizedAt) {
        if (r.refresherDueOn && r.refresherDueOn < now) return "LAPSED";
        if (r.refresherDueOn && r.refresherDueOn - now <= refresherWarnDays * DAY_MS) return "REFRESHER_DUE";
        return "AUTHORISED";
    }
    if (r.assessedAt && r.assessmentPassed === false) return "RETRAIN";
    if (r.assessedAt && r.assessmentPassed) return "READY_TO_AUTHORISE";
    if (r.explainedAt || r.demonstratedAt || r.supervisedPracticeAt) return "IN_TRAINING";
    return "NOT_STARTED";
};

/**
 * Whether sign-off is allowed: every step must be done, in order, and the assessment passed.
 * "Attendance at training is not proof of competence."
 */
export const signOffProblems = (r: TrainingRecord, passMark: number): string[] => {
    const p: string[] = [];
    if (!r.explainedAt) p.push("Explain the process first");
    if (!r.demonstratedAt) p.push("Demonstrate the task");
    if (!r.supervisedPracticeAt) p.push("Record supervised practice");
    if (!r.assessedAt || r.assessmentScore == null) p.push("Record the practical assessment");
    else if (r.assessmentScore < passMark) p.push(`Assessment below the pass mark (${r.assessmentScore} < ${passMark}): retrain first`);
    const order = [r.explainedAt, r.demonstratedAt, r.supervisedPracticeAt, r.assessedAt].filter((x): x is number => !!x);
    if (order.some((t, i) => i > 0 && t < order[i - 1])) p.push("Steps are out of order (explain → demonstrate → supervise → assess)");
    return p;
};

/** Controlled competencies this person still can't do alone. Empty = cleared for independent work. */
export const untrainedControlled = (role: StaffRole, records: TrainingRecord[], now: number): Competency[] =>
    competenciesFor(role).filter((c) => c.controlled && !["AUTHORISED", "REFRESHER_DUE"].includes(trainingState(records.find((r) => r.competency === c.key), now)));

// ── Probation (HR-011, Appendix B) ────────────────────────────────
export type ProbationDecision = "CONFIRM" | "EXTEND" | "REDEPLOY" | "SEPARATE";
export const PROBATION_DECISION_LABEL: Record<ProbationDecision, string> = { CONFIRM: "Confirm", EXTEND: "Extend", REDEPLOY: "Redeploy", SEPARATE: "Separate" };
export const PROBATION_CHECKPOINTS: { key: string; label: string; dayOffset: number; focus: string; evidence: string }[] = [
    { key: "w2", label: "End of week 2", dayOffset: 14, focus: "Orientation, SOP understanding, supervised practice", evidence: "Training checklist; trainer assessment" },
    { key: "w4", label: "End of week 4", dayOffset: 28, focus: "Basic task execution, punctuality, customer treatment", evidence: "Supervisor observation; error log" },
    { key: "m2", label: "End of month 2", dayOffset: 60, focus: "Increasing independence, accuracy, initiative, following instructions", evidence: "KPI/quality evidence; coaching" },
    { key: "m3", label: "End of month 3 (final)", dayOffset: 90, focus: "Reliable independent work, integrity, teamwork, accountability", evidence: "Final scorecard; manager recommendation" },
];
export const PROBATION_RATINGS = ["Attendance", "Learning speed", "Initiative", "Following instructions", "Customer treatment", "Integrity", "Role outputs"] as const;
export type CheckInRating = "MEETS" | "DEVELOPING" | "CONCERN";
export interface ProbationCheckIn { key: string; at: number; ratings: Record<string, CheckInRating>; notes: string; byName?: string }
export interface Probation {
    employeeId: string;
    startOn: number;
    endOn: number;
    checkIns: ProbationCheckIn[];
    decision?: ProbationDecision | null;
    decisionNote?: string | null;
    decidedAt?: number | null;
    decidedByName?: string | null;
    extendedTo?: number | null;
    /** HR-011 steps 1–2: what "good" looks like in weeks 1–4 (learning, supervised work). */
    phase1Targets?: string | null;
    /** HR-011 step 5: independent-performance targets for months 2–3. */
    phase2Targets?: string | null;
    targetsUpdatedAt?: number | null;
    targetsByName?: string | null;
}
/** Targets must be written down before the check-ins that judge them (HR-011: "probation is not passive waiting"). */
export const probationTargetProblem = (p: Pick<Probation, "phase1Targets" | "phase2Targets">, checkInKey: string): string | null => {
    if ((checkInKey === "w2" || checkInKey === "w4") && !p.phase1Targets?.trim()) return "Set the Phase 1 targets (weeks 1–4) first, so the check-in has something to measure against";
    if ((checkInKey === "m2" || checkInKey === "m3") && !p.phase2Targets?.trim()) return "Set the Phase 2 targets (months 2–3, independent work) first";
    return null;
};
export const addMonths = (t: number, months: number) => { const d = new Date(t); d.setMonth(d.getMonth() + months); return d.getTime(); };
export type CheckpointState = "DONE" | "DUE" | "OVERDUE" | "UPCOMING";
export const probationSchedule = (p: Probation, now: number, graceDays = 3) =>
    PROBATION_CHECKPOINTS.map((c) => {
        const dueOn = c.key === "m3" ? (p.extendedTo ?? p.endOn) : p.startOn + c.dayOffset * DAY_MS;
        const done = p.checkIns.find((x) => x.key === c.key);
        const state: CheckpointState = done ? "DONE" : now > dueOn + graceDays * DAY_MS ? "OVERDUE" : now >= dueOn - graceDays * DAY_MS ? "DUE" : "UPCOMING";
        return { ...c, dueOn, done, state };
    });
/** "Do not wait until the final probation day to reveal known performance problems." */
export const probationDecisionProblems = (p: Probation, decision: ProbationDecision, note: string): string[] => {
    const out: string[] = [];
    if (!p.phase1Targets?.trim() || !p.phase2Targets?.trim()) out.push("Record the Phase 1 and Phase 2 targets: the decision is judged against them");
    const sched = probationSchedule(p, Date.now());
    const missing = sched.filter((c) => c.key !== "m3" && !c.done);
    if (missing.length) out.push(`Record the earlier check-ins first: ${missing.map((m) => m.label.toLowerCase()).join(", ")}`);
    if (!note.trim()) out.push("Give the reasons and evidence for the decision");
    if (decision === "SEPARATE") {
        const flagged = p.checkIns.some((c) => Object.values(c.ratings).includes("CONCERN"));
        if (!flagged) out.push("No check-in recorded a concern: separation would be a surprise to the employee. Record the concern and coaching first");
    }
    return out;
};

// ── Attendance (HR-012) ───────────────────────────────────────────
export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "EXCUSED" | "OFF";
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { PRESENT: "Present", LATE: "Late", ABSENT: "Absent", ON_LEAVE: "On leave", EXCUSED: "Excused", OFF: "Day off" };
export interface AttendanceRow {
    id: string;
    employeeId: string;
    date: string; // yyyy-mm-dd, station local date
    shiftStart: string; // "07:30"
    clockInAt?: number | null;
    clockOutAt?: number | null;
    source?: "RIDER_ONLINE" | "STAFF_LOGIN" | "REGISTER" | "CORRECTION" | null;
    status: AttendanceStatus;
    reason?: string | null;
    correctedByName?: string | null;
    /** The employee's own advance notice (HR-012 step 2), attached by the server. */
    reported?: AttendanceReport | null;
}
/** Staff tell their manager before the shift that they'll be late or can't come. It doesn't excuse the day: the manager decides. */
export interface AttendanceReport { kind: "LATE" | "ABSENT"; reason: string; expectedAt?: string | null; at: number }
export const attendanceReportProblems = (r: { date: string; kind: string; reason: string; expectedAt?: string | null }, today: string): string[] => {
    const p: string[] = [];
    const max = new Date(`${today}T12:00:00`); max.setDate(max.getDate() + 7);
    if (r.date < today) p.push("You can only report today or a coming day. Ask your manager to correct a past day");
    if (r.date > max.toISOString().slice(0, 10)) p.push("More than a week ahead? Request leave instead");
    if (r.kind !== "LATE" && r.kind !== "ABSENT") p.push("Say whether you'll be late or absent");
    if (!r.reason.trim()) p.push("Give the reason");
    if (r.kind === "LATE" && !/^\d{2}:\d{2}$/.test(r.expectedAt ?? "")) p.push("Say what time you expect to arrive");
    return p;
};
/** Repeated attendance problems in a period (HR-012 step 4): absences nobody explained, and late arrivals. */
export const attendanceConcern = (rows: Pick<AttendanceRow, "status" | "reported" | "reason">[], limits: { absences: number; lates: number }) => {
    const unexplained = rows.filter((r) => r.status === "ABSENT" && !r.reported && !r.reason).length;
    const absences = rows.filter((r) => r.status === "ABSENT").length;
    const lates = rows.filter((r) => r.status === "LATE").length;
    return { unexplained, absences, lates, flagged: unexplained >= limits.absences || lates >= limits.lates };
};
/** Minutes after shift start. */
export const minutesLate = (date: string, shiftStart: string, clockInAt: number) => {
    const [h, m] = shiftStart.split(":").map(Number);
    const start = new Date(`${date}T00:00:00`);
    start.setHours(h, m, 0, 0);
    return Math.round((clockInAt - start.getTime()) / 60000);
};
export const attendanceStatusOf = (date: string, shiftStart: string, clockInAt: number | null | undefined, graceMinutes: number, onLeave: boolean): AttendanceStatus => {
    if (onLeave) return "ON_LEAVE";
    if (!clockInAt) return "ABSENT";
    return minutesLate(date, shiftStart, clockInAt) > graceMinutes ? "LATE" : "PRESENT";
};
export const attendanceSummary = (rows: Pick<AttendanceRow, "status">[]) => {
    const expected = rows.filter((r) => !["OFF", "ON_LEAVE", "EXCUSED"].includes(r.status)).length;
    const present = rows.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;
    const late = rows.filter((r) => r.status === "LATE").length;
    const absent = rows.filter((r) => r.status === "ABSENT").length;
    return {
        expected, present, late, absent,
        attendanceRate: expected ? present / expected : null,
        punctualityRate: present ? (present - late) / present : null,
    };
};

// ── Leave (HR-013) ────────────────────────────────────────────────
export type LeaveType = "ANNUAL" | "SICK" | "MATERNITY" | "PATERNITY" | "COMPASSIONATE" | "STUDY" | "UNPAID";
export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
    ANNUAL: "Annual", SICK: "Sick", MATERNITY: "Maternity", PATERNITY: "Paternity", COMPASSIONATE: "Compassionate", STUDY: "Study", UNPAID: "Unpaid",
};
/** Only annual leave comes off the balance; sick leave needs a medical note after the allowed days. */
export const BALANCE_LEAVE: LeaveType[] = ["ANNUAL"];
export type LeaveStatus = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED" | "TAKEN";
export interface LeaveRequest {
    id: string;
    employeeId: string;
    employeeName?: string;
    officeId?: string;
    type: LeaveType;
    from: string; // yyyy-mm-dd
    to: string;
    days: number;
    reason?: string | null;
    coverEmployeeId?: string | null;
    coverName?: string | null;
    handoverNote?: string | null;
    attachmentUrl?: string | null;
    status: LeaveStatus;
    requestedAt: number;
    decidedByName?: string | null;
    decidedAt?: number | null;
    decisionNote?: string | null;
    /** Recorded after the fact by a manager (sickness, emergency); needs a reason. */
    retroactive?: boolean;
}
/** Working days (Mon–Sat by default; riders and counters open Saturdays) between two dates, minus public holidays. */
export const workingDays = (from: string, to: string, opts: { workSaturday?: boolean; holidays?: string[] } = {}) => {
    const a = new Date(`${from}T00:00:00`);
    const b = new Date(`${to}T00:00:00`);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0;
    let n = 0;
    for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) {
        const dow = d.getDay();
        if (dow === 0 || (dow === 6 && !opts.workSaturday)) continue;
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (opts.holidays?.includes(iso)) continue;
        n++;
    }
    return n;
};
export const leaveBalance = (entitlement: number, carriedOver: number, requests: Pick<LeaveRequest, "type" | "status" | "days">[]) => {
    const used = requests.filter((r) => BALANCE_LEAVE.includes(r.type) && (r.status === "APPROVED" || r.status === "TAKEN")).reduce((t, r) => t + r.days, 0);
    const pending = requests.filter((r) => BALANCE_LEAVE.includes(r.type) && r.status === "PENDING").reduce((t, r) => t + r.days, 0);
    return { entitlement, carriedOver, used, pending, left: entitlement + carriedOver - used };
};
export const overlaps = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from <= b.to && b.from <= a.to;
export const leaveProblems = (r: Pick<LeaveRequest, "type" | "from" | "to" | "days" | "coverEmployeeId" | "reason">, balanceLeft: number, minNoticeDays: number, today: string): string[] => {
    const p: string[] = [];
    if (!r.from || !r.to || r.to < r.from) p.push("Choose a start and end date");
    if (r.days <= 0) p.push("The dates contain no working days");
    if (BALANCE_LEAVE.includes(r.type) && r.days > balanceLeft) p.push(`Only ${balanceLeft} day${balanceLeft === 1 ? "" : "s"} of annual leave left`);
    if (r.type === "ANNUAL" && r.from && r.from < today) p.push("Annual leave can't start in the past");
    if (r.type === "ANNUAL" && r.from && daysBetween(today, r.from) < minNoticeDays) p.push(`Annual leave needs ${minNoticeDays} days' notice`);
    if (r.type === "ANNUAL" && r.days >= 3 && !r.coverEmployeeId) p.push("Name who covers your work");
    return p;
};
export const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / DAY_MS);

// ── Scorecards (HR-015, HR-016, Appendices C–E) ───────────────────
export interface ScoreDimension { key: string; label: string; weight: number; source: string }
export interface Scorecard { role: StaffRole; version: number; approvedAt?: number | null; dimensions: ScoreDimension[]; proposed?: boolean }
export const DEFAULT_SCORECARDS: Scorecard[] = [
    {
        role: "MANAGER", version: 1, dimensions: [
            { key: "revenue", label: "Revenue growth / target performance", weight: 20, source: "Revenue vs target (financial dashboard)" },
            { key: "profit", label: "Branch profitability / cost control", weight: 20, source: "Branch costs and margin" },
            { key: "reconciliation", label: "Parcel & financial reconciliation accuracy", weight: 20, source: "Reconciliation variances, cash-up shortages" },
            { key: "staff", label: "Staff management / attendance / development", weight: 15, source: "Team attendance, training sign-offs, probation check-ins on time" },
            { key: "complaints", label: "Complaint resolution / customer service", weight: 10, source: "Manager assessment until complaints are recorded" },
            { key: "compliance", label: "Operational compliance / reporting", weight: 10, source: "Inspections verified, reports on time" },
            { key: "safety", label: "Safety / fleet / asset control", weight: 5, source: "Fleet KPIs, incidents, key register" },
        ],
    },
    {
        role: "RIDER", version: 1, dimensions: [
            { key: "delivery", label: "Delivery success", weight: 25, source: "Delivered ÷ assigned" },
            { key: "on_time", label: "On-time performance", weight: 20, source: "Delivered on the promised day" },
            { key: "cash", label: "Cash reconciliation", weight: 20, source: "Shortages ÷ cash collected" },
            { key: "customer", label: "Customer ratings / service", weight: 15, source: "Manager assessment until ratings are recorded" },
            { key: "safety", label: "Safety & compliance", weight: 10, source: "Fleet: accidents, risky habits, inspections" },
            { key: "attendance", label: "Attendance & punctuality", weight: 5, source: "Attendance register" },
            { key: "pod", label: "POD / data accuracy", weight: 5, source: "Deliveries with confirmation code or photo" },
        ],
    },
    {
        role: "CALLER", version: 1, dimensions: [
            { key: "accuracy", label: "Accuracy / information quality", weight: 25, source: "Supervisor call review" },
            { key: "resolution", label: "Issue resolution", weight: 20, source: "Calls resolved without repeat contact" },
            { key: "satisfaction", label: "Customer satisfaction / professionalism", weight: 15, source: "Supervisor assessment" },
            { key: "data", label: "Record / data quality", weight: 15, source: "Call outcomes recorded in ParcelFlow" },
            { key: "productivity", label: "Response time / productivity", weight: 10, source: "Calls per day, time to first call" },
            { key: "escalation", label: "Escalation discipline", weight: 5, source: "Supervisor assessment" },
            { key: "attendance", label: "Attendance / punctuality", weight: 5, source: "Attendance register" },
            { key: "privacy", label: "Privacy / compliance", weight: 5, source: "Supervisor assessment, data incidents" },
        ],
    },
    {
        // Not in the SOP appendices: proposed for the client to confirm.
        role: "FRONTDESK", version: 1, proposed: true, dimensions: [
            { key: "intake", label: "Parcel intake accuracy", weight: 25, source: "Parcels edited after intake, wrong-pin overrides" },
            { key: "cash", label: "Counter cash accuracy", weight: 25, source: "Cash-up variances" },
            { key: "customer", label: "Customer service", weight: 20, source: "Manager assessment" },
            { key: "custody", label: "Shelf / parcel custody", weight: 15, source: "Parcels missing from shelf audits" },
            { key: "attendance", label: "Attendance & punctuality", weight: 10, source: "Attendance register" },
            { key: "data", label: "Data & privacy", weight: 5, source: "Manager assessment" },
        ],
    },
];
export const scorecardFor = (role: StaffRole, cards: Scorecard[] = DEFAULT_SCORECARDS) => cards.find((c) => c.role === role) ?? null;
export const scorecardProblems = (c: Scorecard): string[] => {
    const p: string[] = [];
    const total = c.dimensions.reduce((t, d) => t + (Number(d.weight) || 0), 0);
    if (total !== 100) p.push(`Weights add up to ${total}; they must total 100`);
    if (c.dimensions.some((d) => !(d.weight > 0))) p.push("Every dimension needs a weight above 0");
    if (c.dimensions.some((d) => !d.label.trim())) p.push("Every dimension needs a name");
    return p;
};
export type ReviewStatus = "DRAFT" | "DISCUSSED" | "FINAL";
export interface ReviewScore { key: string; score: number | null; evidence: string; suggested?: number | null }
export interface Review {
    id: string;
    employeeId: string;
    employeeName?: string;
    role: StaffRole;
    officeId?: string;
    period: string; // "2026-Q4" or "2026-11"
    scorecardVersion: number;
    scores: ReviewScore[];
    strengths?: string;
    gaps?: string;
    actions?: string;
    employeeComment?: string | null;
    /** Integrity, safety or conduct failure in the period: can't be rewarded, whatever the score. */
    integrityFlag?: string | null;
    status: ReviewStatus;
    reviewerName?: string;
    createdAt: number;
    finalisedAt?: number | null;
    /** HR-015 step 1: the KPI plan agreed at the start of the period, or why there wasn't one. */
    kpiPlanId?: string | null;
    noPlanReason?: string | null;
}
export const reviewTotal = (card: Scorecard, scores: ReviewScore[]) => {
    let total = 0;
    let missing = 0;
    for (const d of card.dimensions) {
        const s = scores.find((x) => x.key === d.key)?.score;
        if (s == null) missing++;
        else total += Math.max(0, Math.min(d.weight, s));
    }
    const rounded = Math.round(total * 10) / 10;
    const band = rounded >= 85 ? "Excellent" : rounded >= 70 ? "Good" : rounded >= 55 ? "Needs improvement" : "Unsatisfactory";
    return { total: rounded, missing, band };
};
export const reviewProblems = (card: Scorecard, r: Pick<Review, "scores">): string[] => {
    const p: string[] = [];
    for (const d of card.dimensions) {
        const s = r.scores.find((x) => x.key === d.key);
        if (s?.score == null) p.push(`Score "${d.label}"`);
        else if (s.score < 0 || s.score > d.weight) p.push(`"${d.label}" must be between 0 and ${d.weight}`);
        else if (s.score < d.weight * 0.5 && !s.evidence.trim()) p.push(`Give the evidence for the low score on "${d.label}"`);
    }
    return p;
};
/** Turns a fraction (0–1) from system data into points for a dimension. */
export const pointsFrom = (frac: number | null | undefined, weight: number) => (frac == null || Number.isNaN(frac) ? null : Math.round(Math.max(0, Math.min(1, frac)) * weight * 10) / 10);

// ── Recognition (HR-019) ──────────────────────────────────────────
export const recognitionProblems = (o: { total: number; minScore: number; integrityFlag?: string | null; openCases: { kind: CaseKind; status: CaseStatus }[]; card?: Scorecard; scores?: ReviewScore[] }): string[] => {
    const p: string[] = [];
    // HR-019: "Never reward delivery volume in a way that encourages unsafe riding or false statuses."
    for (const d of o.card?.dimensions ?? []) {
        if (!RISK_DIMENSIONS.includes(d.key)) continue;
        const sc = o.scores?.find((x) => x.key === d.key)?.score;
        if (sc != null && sc < d.weight * 0.8) p.push(`${d.label} scored ${sc}/${d.weight}: a high total can't make up for that (HR-019)`);
    }
    if (o.total < o.minScore) p.push(`Score ${o.total} is below the ${o.minScore} needed for recognition`);
    if (o.integrityFlag) p.push(`Integrity/safety issue in the period: ${o.integrityFlag}`);
    if (o.openCases.some((c) => c.kind === "DISCIPLINARY" && c.status !== "CLOSED")) p.push("An open disciplinary case must be closed first");
    return p;
};

/** Dimensions where a weak score blocks a reward, whatever the total: safety, cash and data/POD integrity. */
export const RISK_DIMENSIONS = ["safety", "cash", "pod", "privacy", "data", "reconciliation"];

// ── KPI plans: agreed at the start of the period (HR-015 step 1) ──
export interface KpiPlan {
    id: string; employeeId: string; employeeName?: string; officeId?: string; role: StaffRole; period: string; scorecardVersion: number;
    targets: { key: string; target: string }[]; note?: string | null;
    agreedAt: number; agreedByName?: string; acknowledgedAt?: number | null; employeeNote?: string | null;
}
export const kpiPlanProblems = (card: Scorecard, plan: { period: string; targets: { key: string; target: string }[] }): string[] => {
    const p: string[] = [];
    if (!/^\d{4}-(Q[1-4]|\d{2})$/.test(plan.period)) p.push("Choose the period");
    const missing = card.dimensions.filter((d) => !plan.targets.find((t) => t.key === d.key)?.target.trim());
    if (missing.length) p.push(`Write the target for: ${missing.map((d) => d.label.toLowerCase()).join("; ")}`);
    return p;
};
/** A review should measure against KPIs agreed at the start; without a plan the reviewer says why. */
export const reviewStartProblems = (hasPlan: boolean, noPlanReason?: string | null): string[] =>
    hasPlan || noPlanReason?.trim() ? [] : ["No KPIs were agreed for this period. Agree them first, or say why (e.g. new starter mid-quarter)"];

// ── Calibration: similar roles scored consistently across stations (HR-015 step 8) ──
export const calibration = (rows: { role: StaffRole; officeId: string; officeName: string; total: number }[], gap = 10) => {
    const roles = [...new Set(rows.map((r) => r.role))];
    return roles.map((role) => {
        const mine = rows.filter((r) => r.role === role);
        const avg = mine.reduce((t, r) => t + r.total, 0) / mine.length;
        const stations = [...new Set(mine.map((r) => r.officeId))].map((officeId) => {
            const st = mine.filter((r) => r.officeId === officeId);
            const a = st.reduce((t, r) => t + r.total, 0) / st.length;
            const totals = st.map((r) => r.total);
            return { officeId, officeName: st[0].officeName, count: st.length, avg: Math.round(a * 10) / 10, min: Math.min(...totals), max: Math.max(...totals), diff: Math.round((a - avg) * 10) / 10, outlier: mine.length > st.length && Math.abs(a - avg) >= gap };
        }).sort((a, b) => b.avg - a.avg);
        return { role, count: mine.length, avg: Math.round(avg * 10) / 10, stations };
    });
};

// ── Performance plan endings (HR-017 step 8) ─────────────────────
export type PipOutcome = "MET" | "EXTENDED" | "ESCALATED";
export const PIP_OUTCOME_LABEL: Record<PipOutcome, string> = { MET: "Standard met: plan closed", EXTENDED: "Extended: more time, justified", ESCALATED: "Escalated to HR action" };
export const pipCloseProblems = (c: { checkpoints?: PipCheckpoint[]; notes?: CaseNote[] }, outcome: PipOutcome | undefined, note: string, extra: { newCheckpoint?: { dueOn?: number | null; target?: string } | null; now: number }): string[] => {
    const p: string[] = [];
    if (!outcome) p.push("Choose how the plan ends");
    const open = (c.checkpoints ?? []).filter((k) => !k.result && k.dueOn <= extra.now);
    if (outcome && outcome !== "EXTENDED" && (c.checkpoints ?? []).some((k) => !k.result)) p.push("Record the result of every checkpoint first");
    if (outcome === "EXTENDED") {
        if (open.length) p.push("Record the checkpoints already due before extending");
        if (!extra.newCheckpoint?.dueOn || !extra.newCheckpoint.target?.trim()) p.push("Add the new checkpoint: a date and a measurable target");
        if ((c.notes ?? []).filter((n) => n.kind === "DECISION" && /extended/i.test(n.text)).length >= 1) p.push("The plan has already been extended once: close it or escalate");
    }
    if (!note.trim()) p.push(outcome === "ESCALATED" ? "Say what happens next (e.g. disciplinary process) and why" : "Summarise the evidence for the outcome");
    return p;
};

// ── Retaliation watch (HR-024 step 7) ─────────────────────────────
/** Actions taken against someone who raised a concern in the last 12 months are reviewed by HQ. */
export type WatchedAction = "DISCIPLINARY" | "PIP" | "LOW_REVIEW" | "TRANSFER" | "EXIT" | "PROBATION";
export const WATCHED_ACTION_LABEL: Record<WatchedAction, string> = {
    DISCIPLINARY: "Disciplinary case opened", PIP: "Performance plan opened", LOW_REVIEW: "Low review score", TRANSFER: "Transfer proposed", EXIT: "Exit started", PROBATION: "Probation extended or ended",
};
export interface RetaliationWatch {
    id: string; employeeId: string; employeeName?: string; officeId?: string; action: WatchedAction; detail: string; byName?: string; at: number;
    grievanceRef: string; grievanceAt: number; status: "OPEN" | "CLEARED" | "CONCERN"; reviewNote?: string | null; reviewedByName?: string | null; reviewedAt?: number | null;
}
export const recentGrievance = (cases: Pick<HrCase, "kind" | "employeeId" | "openedAt" | "ref">[], employeeId: string, now: number) =>
    cases.filter((c) => c.kind === "GRIEVANCE" && c.employeeId === employeeId && c.openedAt > now - 365 * DAY_MS).sort((a, b) => b.openedAt - a.openedAt)[0] ?? null;

// ── Cases: coaching/PIP, discipline, grievance (HR-017, 018, 024) ─
export type CaseKind = "PIP" | "DISCIPLINARY" | "GRIEVANCE";
export const CASE_KIND_LABEL: Record<CaseKind, string> = { PIP: "Performance plan", DISCIPLINARY: "Disciplinary", GRIEVANCE: "Grievance / concern" };
export type CaseStatus = "OPEN" | "AWAITING_RESPONSE" | "UNDER_REVIEW" | "DECIDED" | "APPEAL" | "CLOSED";
export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
    OPEN: "Open", AWAITING_RESPONSE: "Awaiting employee response", UNDER_REVIEW: "Under review", DECIDED: "Decided", APPEAL: "Appeal", CLOSED: "Closed",
};
export type DisciplinaryOutcome = "NO_CASE" | "COUNSELLING" | "VERBAL_WARNING" | "WRITTEN_WARNING" | "FINAL_WARNING" | "SUSPENSION" | "DISMISSAL";
export const OUTCOME_LABEL: Record<DisciplinaryOutcome, string> = {
    NO_CASE: "No case to answer", COUNSELLING: "Counselling", VERBAL_WARNING: "Verbal warning", WRITTEN_WARNING: "Written warning",
    FINAL_WARNING: "Final written warning", SUSPENSION: "Suspension", DISMISSAL: "Dismissal",
};
/** Outcomes that a branch manager can't decide alone. */
export const ADMIN_ONLY_OUTCOMES: DisciplinaryOutcome[] = ["SUSPENSION", "DISMISSAL"];
export type GrievanceCategory = "PAY" | "SAFETY" | "HARASSMENT" | "MANAGEMENT" | "WORKLOAD" | "OPERATIONAL" | "OTHER";
export const GRIEVANCE_LABEL: Record<GrievanceCategory, string> = {
    PAY: "Pay / payroll", SAFETY: "Safety", HARASSMENT: "Harassment / discrimination", MANAGEMENT: "My manager", WORKLOAD: "Workload / schedule", OPERATIONAL: "Operations", OTHER: "Other",
};
/** Concerns about the manager themselves, harassment and safety go to HQ, not the branch manager. */
export const HQ_GRIEVANCES: GrievanceCategory[] = ["HARASSMENT", "MANAGEMENT", "SAFETY"];
export interface CaseNote { at: number; byName?: string; text: string; kind: "NOTE" | "EVIDENCE" | "RESPONSE" | "CHECKPOINT" | "DECISION" | "APPEAL" }
export interface PipCheckpoint { dueOn: number; target: string; result?: "MET" | "PARTLY" | "NOT_MET" | null; note?: string | null }
export interface HrCase {
    id: string;
    ref: string;
    kind: CaseKind;
    employeeId: string;
    employeeName?: string;
    officeId?: string;
    status: CaseStatus;
    openedAt: number;
    openedByName?: string;
    summary: string;
    // PIP
    standard?: string | null;
    support?: string | null;
    checkpoints?: PipCheckpoint[];
    // Disciplinary
    allegation?: string | null;
    interimAction?: "NONE" | "SUSPENDED_WITH_PAY" | "REMOVED_FROM_CASH" | "REMOVED_FROM_DISPATCH" | null;
    employeeResponse?: string | null;
    respondedAt?: number | null;
    outcome?: DisciplinaryOutcome | null;
    // Grievance
    category?: GrievanceCategory | null;
    confidential?: boolean;
    routedTo?: "BRANCH" | "HQ";
    /** How a performance plan ended (HR-017 step 8). */
    pipOutcome?: PipOutcome | null;
    // Common
    decision?: string | null;
    decidedAt?: number | null;
    decidedByName?: string | null;
    appealBy?: number | null;
    closedAt?: number | null;
    notes: CaseNote[];
}
/** "Allegation is not proof": a decision needs the employee's response, evidence and reasons. */
export const disciplinaryDecisionProblems = (c: Pick<HrCase, "employeeResponse" | "notes">, outcome: DisciplinaryOutcome, reasons: string, isAdmin: boolean, responseWaived?: string): string[] => {
    const p: string[] = [];
    if (!c.employeeResponse?.trim() && !responseWaived?.trim()) p.push("Record the employee's response (or why they didn't give one) before deciding");
    if (outcome !== "NO_CASE" && !c.notes.some((n) => n.kind === "EVIDENCE")) p.push("Attach or describe the evidence");
    if (!reasons.trim()) p.push("Give the reasons for the decision");
    if (ADMIN_ONLY_OUTCOMES.includes(outcome) && !isAdmin) p.push(`${OUTCOME_LABEL[outcome]} needs HQ (admin) approval`);
    return p;
};
export const pipProblems = (c: Pick<HrCase, "summary" | "standard" | "support" | "checkpoints">): string[] => {
    const p: string[] = [];
    if (!c.summary.trim()) p.push("Describe the specific gap, with examples");
    if (!c.standard?.trim()) p.push("State the standard required");
    if (!c.support?.trim()) p.push("Say what support or training will be given");
    if (!c.checkpoints?.length) p.push("Add at least one checkpoint with a date and a measurable target");
    if (c.checkpoints?.some((k) => !k.target.trim())) p.push("Every checkpoint needs a measurable target");
    return p;
};

// ── Transfers, promotions, acting (HR-021, HR-022) ────────────────
export type MovementKind = "TRANSFER" | "PROMOTION" | "ACTING" | "ROLE_CHANGE";
export const MOVEMENT_LABEL: Record<MovementKind, string> = { TRANSFER: "Transfer", PROMOTION: "Promotion", ACTING: "Acting appointment", ROLE_CHANGE: "Role change" };
export type MovementStatus = "PROPOSED" | "APPROVED" | "COMPLETED" | "CANCELLED";

// ── Clearance for transfers and exits (HR-021, HR-025) ────────────
export interface Accountability {
    openParcels: number;
    cashOutstanding: number;
    vehicleOut: string | null;
    keysOut: number;
    openFuelAdvances: number;
}
export type ClearanceKey = "parcels" | "cash" | "vehicle" | "keys" | "fuel" | "uniform" | "devices" | "access" | "final_pay" | "exit_interview";
export const CLEARANCE_ITEMS: { key: ClearanceKey; label: string; auto: boolean; exitOnly?: boolean; optional?: boolean }[] = [
    { key: "parcels", label: "No parcels in their hands", auto: true },
    { key: "cash", label: "All cash and MoMo handed in", auto: true },
    { key: "vehicle", label: "Vehicle checked in", auto: true },
    { key: "keys", label: "Keys returned", auto: true },
    { key: "fuel", label: "Fuel advances settled", auto: true },
    { key: "uniform", label: "Uniform and staff ID returned", auto: false, exitOnly: true },
    { key: "devices", label: "Phone, scanner, POS or other devices returned", auto: false },
    { key: "access", label: "ParcelFlow access removed / changed", auto: true },
    { key: "final_pay", label: "Final pay worked out and approved by finance", auto: false, exitOnly: true },
    { key: "exit_interview", label: "Exit interview held", auto: false, exitOnly: true, optional: true },
];
export const autoClearance = (a: Accountability, accessRemoved: boolean): Partial<Record<ClearanceKey, boolean>> => ({
    parcels: a.openParcels === 0,
    cash: a.cashOutstanding <= 0,
    vehicle: !a.vehicleOut,
    keys: a.keysOut === 0,
    fuel: a.openFuelAdvances === 0,
    access: accessRemoved,
});
export const accountabilityText = (a: Accountability) => [
    a.openParcels ? `${a.openParcels} parcel${a.openParcels === 1 ? "" : "s"} still assigned` : null,
    a.cashOutstanding > 0 ? `GHS ${a.cashOutstanding.toFixed(2)} not handed in` : null,
    a.vehicleOut ? `vehicle ${a.vehicleOut} still checked out` : null,
    a.keysOut ? `${a.keysOut} key${a.keysOut === 1 ? "" : "s"} not returned` : null,
    a.openFuelAdvances ? `${a.openFuelAdvances} fuel advance${a.openFuelAdvances === 1 ? "" : "s"} open` : null,
].filter((x): x is string => !!x);
/** What still blocks closing a transfer or exit. Waivers need an admin and a reason. */
export const clearanceOutstanding = (done: Partial<Record<ClearanceKey, boolean>>, waived: Partial<Record<ClearanceKey, string>>, forExit: boolean) =>
    CLEARANCE_ITEMS.filter((i) => (forExit || !i.exitOnly) && !i.optional && !done[i.key] && !waived[i.key]?.trim());

export type SeparationType = "RESIGNATION" | "END_OF_CONTRACT" | "TERMINATION" | "DISMISSAL" | "MUTUAL" | "RETIREMENT" | "DEATH" | "END_OF_ASSIGNMENT";
export const SEPARATION_LABEL: Record<SeparationType, string> = {
    RESIGNATION: "Resignation", END_OF_CONTRACT: "End of contract", TERMINATION: "Termination", DISMISSAL: "Dismissal", MUTUAL: "Mutual agreement",
    RETIREMENT: "Retirement", DEATH: "Death in service", END_OF_ASSIGNMENT: "End of assignment (intern / NSS / temp)",
};

// ── Succession (HR-026) ───────────────────────────────────────────
export type Readiness = "READY" | "DEVELOPING" | "NONE";
export const backupReadiness = (holderRole: StaffRole, backupRecords: TrainingRecord[] | null, now: number): Readiness => {
    if (!backupRecords) return "NONE";
    const needed = competenciesFor(holderRole).filter((c) => c.controlled);
    const done = needed.filter((c) => ["AUTHORISED", "REFRESHER_DUE"].includes(trainingState(backupRecords.find((r) => r.competency === c.key), now)));
    return done.length === needed.length ? "READY" : "DEVELOPING";
};

// ── Settings ──────────────────────────────────────────────────────
export interface PeopleSettings {
    /** BLOCK: untrained staff can't take parcels / open cash-up. WARN: manager sees a warning and gives a reason. */
    trainingPolicy: "BLOCK" | "WARN";
    trainingPassMark: number;
    refresherMonths: number;
    probationMonths: number;
    lateGraceMinutes: number;
    defaultShiftStart: string;
    workSaturday: boolean;
    annualLeaveDays: number;
    maxCarryOverDays: number;
    leaveNoticeDays: number;
    recognitionMinScore: number;
    /** Flag someone for a conversation after this many unexplained absences / late arrivals in 30 days (HR-012). */
    absenceAlertCount: number;
    lateAlertCount: number;
    /** Keep a leaver's file this many years after the final day (Appendix F: archive; HR-025 step 9). */
    recordRetentionYears: number;
    publicHolidays: string[];
    scorecards: Scorecard[];
}
export const DEFAULT_PEOPLE_SETTINGS: PeopleSettings = {
    trainingPolicy: "BLOCK",
    trainingPassMark: 80,
    refresherMonths: 12,
    probationMonths: 3,
    lateGraceMinutes: 10,
    defaultShiftStart: "07:30",
    workSaturday: true,
    annualLeaveDays: 15,
    maxCarryOverDays: 5,
    leaveNoticeDays: 7,
    recognitionMinScore: 85,
    absenceAlertCount: 3,
    lateAlertCount: 4,
    recordRetentionYears: 6,
    publicHolidays: ["2026-12-04", "2026-12-25", "2026-12-26", "2027-01-01", "2027-01-07", "2027-03-06"],
    scorecards: DEFAULT_SCORECARDS,
};

// ── Who can be given work today (HR-013, HR-025) ──────────────────
/**
 * Why someone can't be given parcels today, or null if they can. Applies whatever the training policy is:
 * leave, suspension and separation always block; training is checked separately.
 */
export const availabilityProblem = (
    e: { name: string; status: EmployeeStatus; accessActive: boolean },
    ctx: { today: string; leave: Pick<LeaveRequest, "from" | "to" | "status" | "type">[]; finalDay?: string | null },
): string | null => {
    if (e.status === "SEPARATED" || e.status === "ARCHIVED" || e.status === "EXIT_CLEARANCE") return `${e.name} has left M&M and can't be given work.`;
    if (e.status === "SUSPENDED") return `${e.name} is suspended and can't be given work until HQ lifts the suspension.`;
    if (e.status === "PRE_START") return `${e.name} hasn't started yet.`;
    if (ctx.finalDay && ctx.today > ctx.finalDay) return `${e.name}'s final day was ${ctx.finalDay}. Close the exit instead.`;
    const away = ctx.leave.find((l) => (l.status === "APPROVED" || l.status === "TAKEN") && l.from <= ctx.today && l.to >= ctx.today);
    if (away) return `${e.name} is on ${LEAVE_TYPE_LABEL[away.type].toLowerCase()} leave until ${away.to}. Choose someone else, or cancel the leave first.`;
    if (e.status === "ON_LEAVE") return `${e.name} is marked on leave.`;
    if (!e.accessActive) return `${e.name}'s ParcelFlow access is off.`;
    return null;
};

// ── Temporary, intern and national service staff (HR-023) ─────────
export type EndAssessmentOutcome = "SUITABLE" | "EXTEND" | "NOT_SUITABLE";
export const END_ASSESSMENT_LABEL: Record<EndAssessmentOutcome, string> = {
    SUITABLE: "Suitable for further engagement", EXTEND: "Extend the assignment", NOT_SUITABLE: "Not suitable for further engagement",
};
export interface EndAssessment { outcome: EndAssessmentOutcome; objectivesMet: "MET" | "PARTLY" | "NOT_MET"; note: string; at: number; byName?: string }
export const endAssessmentProblems = (a: { outcome?: string; objectivesMet?: string; note?: string }, objectives?: string | null): string[] => {
    const p: string[] = [];
    if (!objectives?.trim()) p.push("Record the learning and performance objectives first (HR-023 step 4)");
    if (!a.objectivesMet) p.push("Say whether the objectives were met");
    if (!a.outcome) p.push("Choose the recommendation");
    if (!a.note?.trim()) p.push("Give the evidence: what they did well and where they fell short");
    return p;
};

// ── Training needs analysis (HR-020) ──────────────────────────────
/** Which skill a weak scorecard dimension points to, so poor results turn into planned training. */
export const DIMENSION_SKILL: Record<string, string> = {
    cash: "cash_collection", safety: "safe_riding", pod: "pod", customer: "customer_service", delivery: "parcel_custody",
    counter_cash: "counter_cash", intake: "intake", custody: "parcel_custody", privacy: "data_privacy", data: "data_privacy",
    accuracy: "call_handling", resolution: "call_handling", escalation: "call_handling", reconciliation: "reconciliation",
};
export interface TrainingNeedSignal { source: "INCIDENTS" | "REVIEWS" | "ASSESSMENTS" | "DISCIPLINE" | "CASH" | "COMPLAINTS" | "AUDIT"; count: number; text: string }
export interface TrainingNeed {
    competency: string; officeId: string; officeName?: string;
    needed: number; notSignedOff: number; refresherDue: number; failedAssessments: number;
    signals: TrainingNeedSignal[];
    plannedSessions: number;
    /** After sign-off: first-time pass rate and problems seen in people already signed off (training effectiveness). */
    firstTimePassRate: number | null; issuesAfterSignOff: number;
}
export type NeedPriority = "HIGH" | "MEDIUM" | "LOW";
/** Controlled skills with people working unsigned or problems in the field come first (HR-020 step 3). */
export const needPriority = (n: Pick<TrainingNeed, "competency" | "notSignedOff" | "refresherDue" | "failedAssessments" | "signals" | "issuesAfterSignOff">): NeedPriority => {
    const controlled = !!competency(n.competency)?.controlled;
    const signals = n.signals.reduce((t, x) => t + x.count, 0);
    if (controlled && (n.notSignedOff > 0 || n.refresherDue > 0 || signals > 0)) return "HIGH";
    if (signals > 0 || n.failedAssessments > 0 || n.issuesAfterSignOff > 0 || n.notSignedOff > 0) return "MEDIUM";
    return "LOW";
};

// ── Payroll adjustments (HR-014 step 2) ───────────────────────────
export type PayAdjustmentKind = "OVERTIME" | "VARIABLE" | "DEDUCTION";
export const PAY_ADJUSTMENT_LABEL: Record<PayAdjustmentKind, string> = { OVERTIME: "Overtime", VARIABLE: "Variable pay / bonus", DEDUCTION: "Deduction" };
export interface PayAdjustment { id: string; employeeId: string; month: string; kind: PayAdjustmentKind; amount: number; hours?: number | null; reason: string; evidenceUrl?: string | null; approvedByName?: string; at: number }
export const payAdjustmentProblems = (a: { kind?: string; amount?: number; hours?: number | null; reason?: string; month?: string }, monthlySalary?: number | null): { errors: Record<string, string>; warnings: string[] } => {
    const errors: Record<string, string> = {};
    const warnings: string[] = [];
    if (!a.kind) errors.kind = "Choose the type";
    if (!(Number(a.amount) > 0)) errors.amount = "Enter the amount";
    if (a.kind === "OVERTIME" && !(Number(a.hours) > 0)) errors.hours = "Enter the hours worked";
    if (!a.reason?.trim()) errors.reason = a.kind === "DEDUCTION" ? "Say what it's for and the agreement or evidence (no deduction without authority)" : "Say what it's for and who approved it";
    if (!/^\d{4}-\d{2}$/.test(a.month ?? "")) errors.month = "Choose the month";
    if (a.kind === "DEDUCTION" && monthlySalary && Number(a.amount) > monthlySalary / 3) warnings.push("Large deduction (over a third of salary): check it's agreed in writing and lawful");
    return { errors, warnings };
};

// ── Critical-role backup tests (HR-026 step 5) ────────────────────
export const backupTestDue = (lastTestedAt: number | null | undefined, now: number, months = 12) => !lastTestedAt || lastTestedAt < addMonths(now, -months);
