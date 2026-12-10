/**
 * People, HR & training (SOP Volume 9). Endpoints are proposed in docs/PEOPLE_BACKEND_SPEC.md:
 *   MANAGER          /api-frontdesk/people/…   (their own station's staff)
 *   ADMIN/SUPERADMIN /api-admin/people/…       (every station; optional ?officeId=)
 *   Every staff member: …/people/me/…           (self-service, under their own API base)
 * Manager and admin endpoints have the same shapes, so the screens use one client per scope.
 */
import axios, { AxiosInstance } from "axios";
import authService from "./authService";
import { API_ENDPOINTS } from "../config/api";
import type { Result } from "./fleetService";
import { datesToMillis, employeeIdsIn, normalizeCriticalRole, normalizeExit, normalizeMovement, normalizeSession, type NameLookup } from "./peopleNormalize";
import type {
    Accountability, AttendanceReport, EndAssessment, KpiPlan, PayAdjustment, PayAdjustmentKind, TrainingNeed, PipOutcome, RetaliationWatch, AttendanceRow, AttendanceStatus, CaseKind, CaseNote, CaseStatus, ClearanceKey, DisciplinaryOutcome, EmployeeStatus, EmploymentType,
    FileDoc, FileDocType, GrievanceCategory, HrCase, LeaveRequest, LeaveType, MovementKind, MovementStatus, PeopleSettings, PipCheckpoint, Probation,
    ProbationCheckIn, ProbationDecision, Readiness, Review, ReviewScore, SeparationType, StaffRole, TrainingRecord,
} from "../utils/peopleRules";

export type { Result };

// ── Shapes ──────────────────────────────────────────────────────
export interface Employee {
    id: string;
    /** The ParcelFlow login, once the account exists. */
    userId?: string | null;
    staffNo: string;
    name: string;
    phoneNumber: string;
    email?: string | null;
    role: StaffRole;
    jobTitle: string;
    officeId: string;
    officeName?: string;
    employmentType: EmploymentType;
    status: EmployeeStatus;
    startDate: number;
    /** Fixed term, temporary, intern and national service. */
    endDate?: number | null;
    supervisorId?: string | null;
    supervisorName?: string | null;
    shiftStart?: string | null;
    emergencyContact?: string | null;
    /** Admin only; managers receive null. */
    monthlySalary?: number | null;
    allowances?: number | null;
    onboarding: Record<string, { at: number; byName?: string }>;
    /** Is the ParcelFlow account active? */
    accessActive: boolean;
    /** Temporary, intern and national service (HR-023): learning and performance objectives, and the end-of-assignment assessment. */
    objectives?: string | null;
    endAssessment?: EndAssessment | null;
    // Worked out by the server for lists:
    fileHave?: number;
    fileRequired?: number;
    untrainedControlled?: string[];
    probationEndOn?: number | null;
    nextCheckInOn?: number | null;
    openCases?: number;
    createdAt?: number;
}
export type EmployeeInput = Pick<Employee, "name" | "phoneNumber" | "email" | "role" | "jobTitle" | "officeId" | "employmentType" | "startDate" | "endDate" | "supervisorId" | "shiftStart" | "emergencyContact" | "monthlySalary" | "allowances" | "objectives"> & {
    /** Link to an existing ParcelFlow user instead of creating one. */
    userId?: string | null;
    /** Create the login now (role, station); otherwise it's created when onboarding reaches "access". */
    createAccess?: boolean;
};

export interface SalaryChange { id: string; at: number; effectiveOn: number; from: number | null; to: number; allowancesFrom?: number | null; allowancesTo?: number | null; reason: string; approvedByName?: string }

export interface Movement {
    id: string;
    employeeId: string;
    employeeName?: string;
    kind: MovementKind;
    fromOfficeId: string;
    fromOfficeName?: string;
    toOfficeId: string;
    toOfficeName?: string;
    fromRole: StaffRole;
    toRole: StaffRole;
    newJobTitle?: string | null;
    effectiveOn: number;
    /** Acting appointments end on this date. */
    endsOn?: number | null;
    reason: string;
    newSalary?: number | null;
    status: MovementStatus;
    proposedByName?: string;
    approvedByName?: string | null;
    approvedAt?: number | null;
    handoverNote?: string | null;
    accountability?: Accountability;
    clearance: Partial<Record<ClearanceKey, boolean>>;
    waived: Partial<Record<ClearanceKey, string>>;
    completedAt?: number | null;
    reviewOn?: number | null;
    /** HR-021 step 7: the receiving manager's orientation at the new station or role. */
    orientation?: { at: number; byName?: string; note: string } | null;
}

export interface Exit {
    id: string;
    employeeId: string;
    employeeName?: string;
    officeId?: string;
    officeName?: string;
    type: SeparationType;
    noticeOn: number;
    finalDay: number;
    reason?: string | null;
    documentUrl?: string | null;
    accountability: Accountability;
    clearance: Partial<Record<ClearanceKey, boolean>>;
    waived: Partial<Record<ClearanceKey, string>>;
    finalPayAmount?: number | null;
    exitInterviewNote?: string | null;
    accessRemovedAt?: number | null;
    status: "OPEN" | "CLOSED";
    closedAt?: number | null;
    closedByName?: string | null;
    createdAt: number;
}

export interface TrainingSession {
    id: string;
    title: string;
    competency: string;
    date: number;
    trainerName: string;
    officeId?: string;
    officeName?: string;
    attendees: { employeeId: string; name: string; attended: boolean | null }[];
    notes?: string | null;
}

export interface CriticalRole {
    id: string;
    officeId: string;
    officeName?: string;
    title: string;
    holderId: string;
    holderName?: string;
    holderRole: StaffRole;
    backupId?: string | null;
    backupName?: string | null;
    readiness: Readiness;
    criticalTasks: string;
    lastReviewedAt?: number | null;
    /** HR-026 step 5: the backup last tested by actually covering (acting) or a supervised run. */
    lastTestedAt?: number | null;
    lastTest?: { result: "READY" | "NEEDS_WORK"; note: string; byName?: string; movementId?: string | null } | null;
}

export interface PeopleOverview {
    headcount: number;
    byStatus: Partial<Record<EmployeeStatus, number>>;
    byRole: Partial<Record<StaffRole, number>>;
    attendance30: { attendanceRate: number | null; punctualityRate: number | null; absences: number; lates: number };
    training: { required: number; authorised: number; assessed: number; passed: number };
    exitsLast12Months: number;
    /** Figures for the dashboard charts. */
    charts?: {
        /** One row per working day in the last 30 days (days off left out). */
        attendanceByDay: { date: string; onTime: number; late: number; absent: number; onLeave: number }[];
        /** Staff who need each skill (working staff only), by where they are with it. */
        trainingBySkill: { competency: string; signedOff: number; inProgress: number; refresherDue: number; notStarted: number }[];
        /** Approved or taken leave starting in the last 90 days. */
        leaveByType: { type: LeaveType; days: number; requests: number }[];
        /** Latest final review per person, by band. */
        reviewBands: { band: "Unsatisfactory" | "Needs improvement" | "Good" | "Excellent"; count: number }[];
    };
    attention: {
        checkInsDue: { employeeId: string; name: string; label: string; dueOn: number; overdue: boolean }[];
        readyToSignOff: { employeeId: string; name: string; competency: string }[];
        refreshersDue: { employeeId: string; name: string; competency: string; dueOn: number }[];
        untrainedWorking: { employeeId: string; name: string; competencies: string[] }[];
        leavePending: number;
        openCases: number;
        exitsOpen: { id: string; name: string; finalDay: number; outstanding: number }[];
        filesIncomplete: number;
        contractsEnding: { employeeId: string; name: string; endDate: number }[];
        lateToday: number;
        absentToday: number;
        backupsMissing: number;
        /** Repeated unexplained absences or lateness in 30 days (HR-012 step 4). */
        attendanceConcerns?: { employeeId: string; name: string; unexplained: number; lates: number }[];
        /** Staff who told the manager in advance they'll be late or absent today. */
        reportedToday?: number;
        /** HQ only: actions against people who raised a concern, waiting for a fairness check. */
        watchOpen?: number;
    };
}

export interface EmployeeDetail {
    employee: Employee;
    documents: FileDoc[];
    training: TrainingRecord[];
    probation: Probation | null;
    attendance: AttendanceRow[];
    leave: LeaveRequest[];
    leaveBalance: { entitlement: number; carriedOver: number; used: number; pending: number; left: number };
    reviews: Review[];
    kpiPlans?: KpiPlan[];
    /** Grievances about the manager are left out for that manager. */
    cases: HrCase[];
    movements: Movement[];
    exit: Exit | null;
    salaryHistory?: SalaryChange[];
    accountability: Accountability;
    timeline: { at: number; text: string; byName?: string }[];
}

export interface Me {
    employee: Employee;
    training: TrainingRecord[];
    attendance: AttendanceRow[];
    leave: LeaveRequest[];
    leaveBalance: EmployeeDetail["leaveBalance"];
    reviews: Review[];
    concerns: HrCase[];
    probation: Probation | null;
    colleagues: { id: string; name: string }[];
    /** Advance notices for today and coming days. */
    reports?: (AttendanceReport & { date: string })[];
    kpiPlans?: KpiPlan[];
}

export interface PayrollInputRow {
    employeeId: string;
    staffNo: string;
    name: string;
    officeName: string;
    status: EmployeeStatus;
    monthlySalary: number | null;
    allowances: number | null;
    daysExpected: number;
    daysWorked: number;
    unpaidLeaveDays: number;
    absences: number;
    changes: string[];
    flags: string[];
    /** HR-014 step 2: approved overtime, variable pay and deductions for the month. */
    adjustments?: PayAdjustment[];
    overtime?: number;
    variablePay?: number;
    deductions?: number;
}

export type PeopleScope = "admin" | "manager";

// ── Client ──────────────────────────────────────────────────────
const ADMIN_ROLES = ["ADMIN", "SUPER_ADMIN", "SUPERADMIN"];
export const peopleScopeOf = (role?: string | null): PeopleScope => (ADMIN_ROLES.includes((role ?? "").toUpperCase()) ? "admin" : "manager");
/** Self-service lives under each person's own API. */
const meBase = (role?: string | null) => {
    const r = (role ?? "").toUpperCase();
    if (r === "RIDER") return API_ENDPOINTS.RIDER;
    if (r === "CALLER" || r === "CALLCENTER") return API_ENDPOINTS.CALL_CENTER;
    if (ADMIN_ROLES.includes(r)) return API_ENDPOINTS.ADMIN;
    return API_ENDPOINTS.FRONTDESK;
};

const make = (baseURL: string) => {
    const c = axios.create({ baseURL, headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" }, timeout: 30000 });
    c.interceptors.request.use((config) => {
        const token = authService.getToken();
        if (token) config.headers.Authorization = `Bearer ${token}`;
        return config;
    });
    return c;
};

const failure = (e: any): Result<never> => {
    const status = e?.response?.status;
    const body = e?.response?.data;
    if (!e?.response) return { success: false, message: "Couldn't reach the server. Check your connection and try again." };
    if (status === 401) {
        authService.logout();
        return { success: false, status, message: "Your session has expired. Please log in again." };
    }
    if (status === 403) return { success: false, status, message: body?.message || "You don't have permission to do that." };
    if (status === 404) return { success: false, status, message: body?.message || "People records aren't available on the server yet." };
    const fieldErrors = status === 400 && body?.data && typeof body.data === "object" ? (body.data as Record<string, string>) : undefined;
    return { success: false, status, message: body?.message || "Something went wrong.", fieldErrors };
};

class PeopleService {
    private clients: Record<PeopleScope, AxiosInstance> = {
        admin: make(`${API_ENDPOINTS.ADMIN}/people`),
        manager: make(`${API_ENDPOINTS.FRONTDESK}/people`),
    };
    private meClients = new Map<string, AxiosInstance>();

    private client(me: boolean): AxiosInstance {
        const role = authService.getUser()?.role;
        if (!me) return this.clients[peopleScopeOf(role)];
        const base = `${meBase(role)}/people/me`;
        if (!this.meClients.has(base)) this.meClients.set(base, make(base));
        return this.meClients.get(base)!;
    }

    private async call<T>(method: "get" | "post" | "put" | "delete", path: string, body?: unknown, params?: Record<string, unknown>, me = false): Promise<Result<T>> {
        try {
            const c = this.client(me);
            const clean = params ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")) : undefined;
            const r = method === "get" || method === "delete" ? await c[method]<T>(path, { params: clean }) : await c[method]<T>(path, body, { params: clean });
            const d: any = r.data;
            return { success: true, data: datesToMillis((d && typeof d === "object" && !Array.isArray(d) && "data" in d && ("message" in d || "success" in d) ? d.data : d) as T) };
        } catch (e) {
            return failure(e);
        }
    }

    // The server may leave out display names (staff, station) on some records; fill them in (see peopleNormalize.ts).
    private staffNames = new Map<string, string>();
    private staffNamesAt = 0;
    private rememberStaff(list: Employee[]) { list.forEach((e) => e?.id && e.name && this.staffNames.set(e.id, e.name)); }
    private async names(records: unknown[]): Promise<NameLookup> {
        const ids = records.flatMap(employeeIdsIn);
        if (ids.some((id) => !this.staffNames.has(id)) && Date.now() - this.staffNamesAt > 60_000) {
            this.staffNamesAt = Date.now();
            const r = await this.call<Employee[]>("get", "/employees", undefined, { includeSeparated: true });
            if (r.success && Array.isArray(r.data)) this.rememberStaff(r.data);
        }
        let offices: { id: string; name: string }[] = [];
        try { offices = JSON.parse(localStorage.getItem("cached_stations") || "[]"); } catch { /* no cached stations */ }
        return {
            employee: (id) => (id ? this.staffNames.get(id) : undefined),
            office: (id) => (id ? offices.find((o) => o?.id === id)?.name : undefined),
        };
    }
    private async fix<T>(p: Promise<Result<any>>, f: (x: any, n: NameLookup) => T): Promise<Result<T>>;
    private async fix<T>(p: Promise<Result<any>>, f: (x: any, n: NameLookup) => T, list: true): Promise<Result<T[]>>;
    private async fix<T>(p: Promise<Result<any>>, f: (x: any, n: NameLookup) => T, list = false): Promise<Result<T | T[]>> {
        const r = await p;
        if (!r.success) return r;
        const items = list ? (Array.isArray(r.data) ? r.data : []) : [r.data];
        const n = await this.names(items);
        return { success: true, data: list ? items.map((x) => f(x, n)) : f(r.data, n) };
    }

    async upload(file: File, me = false): Promise<Result<{ url: string }>> {
        try {
            const form = new FormData();
            form.append("file", file);
            const r = await this.client(me).post<{ url: string }>("/uploads", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60000 });
            return { success: true, data: r.data };
        } catch (e) {
            return failure(e);
        }
    }

    // Settings
    getSettings = () => this.call<PeopleSettings>("get", "/settings");
    saveSettings = (s: PeopleSettings) => this.call<PeopleSettings>("put", "/settings", s);

    // Overview
    overview = (p: { officeId?: string } = {}) => this.call<PeopleOverview>("get", "/overview", undefined, p);

    // Employees and personnel files (HR-007, 008, 009)
    listEmployees = async (p: { officeId?: string; status?: string; role?: string; q?: string; includeSeparated?: boolean } = {}) => {
        const r = await this.call<Employee[]>("get", "/employees", undefined, p);
        if (r.success && Array.isArray(r.data)) this.rememberStaff(r.data);
        return r;
    };
    getEmployee = (id: string) => this.fix(this.call<EmployeeDetail>("get", `/employees/${id}`), (d: EmployeeDetail, n) => (d && typeof d === "object" ? { ...d, movements: (d.movements ?? []).map((m) => normalizeMovement(m, n)), exit: d.exit ? normalizeExit(d.exit, n) : null } : d));
    createEmployee = (e: EmployeeInput) => this.call<Employee>("post", "/employees", e);
    updateEmployee = (id: string, e: Partial<EmployeeInput>) => this.call<Employee>("put", `/employees/${id}`, e);
    changeSalary = (id: string, c: { monthlySalary: number; allowances?: number | null; effectiveOn: number; reason: string }) => this.call<SalaryChange>("post", `/employees/${id}/salary`, c);
    setStatus = (id: string, status: EmployeeStatus, reason: string) => this.call<Employee>("post", `/employees/${id}/status`, { status, reason });
    tickOnboarding = (id: string, key: string, done: boolean) => this.call<Employee>("post", `/employees/${id}/onboarding`, { key, done });
    addDocument = (id: string, d: { type: FileDocType; url?: string | null; number?: string | null; expiresOn?: number | null }) => this.call<FileDoc>("post", `/employees/${id}/documents`, d);

    // Training (HR-010, 020)
    listTraining = (p: { officeId?: string; competency?: string } = {}) => this.call<{ employees: Employee[]; records: TrainingRecord[] }>("get", "/training", undefined, p);
    /** Records one step (explained, demonstrated, supervised practice, assessment). */
    trainingStep = (employeeId: string, competency: string, s: { step: "explained" | "demonstrated" | "supervised" | "assessed"; at: number; score?: number; gaps?: string; trainerName?: string }) =>
        this.call<TrainingRecord>("post", `/employees/${employeeId}/training/${competency}/steps`, s);
    signOff = (employeeId: string, competency: string) => this.call<TrainingRecord>("post", `/employees/${employeeId}/training/${competency}/authorise`, {});
    revokeTraining = (employeeId: string, competency: string, reason: string) => this.call<TrainingRecord>("post", `/employees/${employeeId}/training/${competency}/revoke`, { reason });
    /** HR-020: gaps and field signals per skill and station, with how well past training worked. */
    trainingNeeds = (p: { officeId?: string } = {}) => this.call<TrainingNeed[]>("get", "/training/needs", undefined, p);
    listSessions = (p: { officeId?: string; from?: number; to?: number } = {}) => this.fix(this.call<TrainingSession[]>("get", "/training/sessions", undefined, p), normalizeSession, true);
    createSession = (s: Omit<TrainingSession, "id" | "officeName" | "attendees"> & { employeeIds: string[] }) => this.fix(this.call<TrainingSession>("post", "/training/sessions", s), normalizeSession);
    /** Marks attendance; attended people get "explained" (and "demonstrated" if ticked) on their record. Not a sign-off. */
    recordSession = (id: string, r: { attended: string[]; demonstrated: boolean }) => this.fix(this.call<TrainingSession>("post", `/training/sessions/${id}/attendance`, r), normalizeSession);

    // Probation (HR-011)
    listProbations = (p: { officeId?: string } = {}) => this.call<(Probation & { employeeName: string; officeName?: string; role: StaffRole })[]>("get", "/probations", undefined, p);
    setProbationTargets = (employeeId: string, t: { phase1Targets: string; phase2Targets: string }) => this.call<Probation>("put", `/employees/${employeeId}/probation/targets`, t);
    endAssessment = (employeeId: string, a: Omit<EndAssessment, "at" | "byName">) => this.call<Employee>("post", `/employees/${employeeId}/end-assessment`, a);
    checkIn = (employeeId: string, c: Omit<ProbationCheckIn, "byName">) => this.call<Probation>("post", `/employees/${employeeId}/probation/check-ins`, c);
    decideProbation = (employeeId: string, d: { decision: ProbationDecision; note: string; extendedTo?: number | null }) => this.call<Probation>("post", `/employees/${employeeId}/probation/decision`, d);

    // Attendance (HR-012)
    attendance = (p: { date: string; officeId?: string }) => this.call<(AttendanceRow & { employeeName: string; role: StaffRole })[]>("get", "/attendance", undefined, p);
    attendanceRange = (p: { from: string; to: string; officeId?: string; employeeId?: string }) => this.call<AttendanceRow[]>("get", "/attendance/range", undefined, p);
    /** Manager marks the register or corrects a record; always with a reason. */
    correctAttendance = (employeeId: string, c: { date: string; status: AttendanceStatus; clockInAt?: number | null; clockOutAt?: number | null; reason: string }) =>
        this.call<AttendanceRow>("put", `/attendance/${employeeId}/${c.date}`, c);

    // Leave (HR-013)
    listLeave = (p: { status?: string; officeId?: string; from?: string; to?: string } = {}) => this.call<LeaveRequest[]>("get", "/leave", undefined, p);
    recordLeave = (l: Pick<LeaveRequest, "employeeId" | "type" | "from" | "to" | "reason" | "coverEmployeeId" | "handoverNote" | "attachmentUrl"> & { retroactive?: boolean }) => this.call<LeaveRequest>("post", "/leave", l);
    decideLeave = (id: string, approve: boolean, note?: string) => this.call<LeaveRequest>("post", `/leave/${id}/decision`, { approve, note });
    cancelLeave = (id: string, reason: string) => this.call<LeaveRequest>("post", `/leave/${id}/cancel`, { reason });

    // Performance (HR-015, 016, 019)
    listReviews = (p: { period?: string; officeId?: string; role?: string } = {}) => this.call<Review[]>("get", "/reviews", undefined, p);
    /** Starts a review with scores suggested from system data where reliable. */
    startReview = (r: { employeeId: string; period: string; noPlanReason?: string | null }) => this.call<Review>("post", "/reviews", r);
    saveReview = (id: string, r: { scores: ReviewScore[]; strengths?: string; gaps?: string; actions?: string; integrityFlag?: string | null; status: Review["status"] }) =>
        this.call<Review>("put", `/reviews/${id}`, r);
    recognise = (r: { employeeId: string; reviewId?: string; title: string; reason: string; amount?: number | null }) => this.call<{ id: string }>("post", "/recognitions", r);
    // KPI plans agreed at the start of the period (HR-015 step 1)
    listKpiPlans = (p: { officeId?: string; period?: string; employeeId?: string } = {}) => this.call<KpiPlan[]>("get", "/kpi-plans", undefined, p);
    saveKpiPlan = (k: { employeeId: string; period: string; targets: { key: string; target: string }[]; note?: string | null }) => this.call<KpiPlan>("post", "/kpi-plans", k);
    acknowledgeKpis = (id: string, note: string) => this.call<KpiPlan>("post", `/kpi-plans/${id}/acknowledge`, { note }, undefined, true);
    // Retaliation watch (HR-024 step 7), HQ only
    listWatch = (p: { officeId?: string; status?: string } = {}) => this.call<RetaliationWatch[]>("get", "/retaliation-watch", undefined, p);
    reviewWatch = (id: string, r: { status: "CLEARED" | "CONCERN"; note: string }) => this.call<RetaliationWatch>("post", `/retaliation-watch/${id}`, r);
    listRecognitions = (p: { officeId?: string } = {}) => this.call<{ id: string; employeeId: string; employeeName: string; title: string; reason: string; amount?: number | null; at: number; byName?: string; laterIssues?: string[] }[]>("get", "/recognitions", undefined, p);

    // Cases (HR-017, 018, 024)
    listCases = (p: { kind?: CaseKind; status?: string; officeId?: string; employeeId?: string } = {}) => this.call<HrCase[]>("get", "/cases", undefined, p);
    openCase = (c: { kind: CaseKind; employeeId: string; summary: string; standard?: string; support?: string; checkpoints?: PipCheckpoint[]; allegation?: string; interimAction?: HrCase["interimAction"]; category?: GrievanceCategory; confidential?: boolean }) =>
        this.call<HrCase>("post", "/cases", c);
    addCaseNote = (id: string, n: { kind: CaseNote["kind"]; text: string; url?: string }) => this.call<HrCase>("post", `/cases/${id}/notes`, n);
    recordResponse = (id: string, response: string) => this.call<HrCase>("post", `/cases/${id}/response`, { response });
    updateCheckpoint = (id: string, index: number, c: { result: PipCheckpoint["result"]; note: string }) => this.call<HrCase>("post", `/cases/${id}/checkpoints/${index}`, c);
    decideCase = (id: string, d: { decision: string; outcome?: DisciplinaryOutcome; responseWaived?: string; appealDays?: number; pipOutcome?: PipOutcome; newCheckpoint?: { dueOn: number; target: string } | null }) => this.call<HrCase>("post", `/cases/${id}/decision`, d);
    setCaseStatus = (id: string, status: CaseStatus, note: string) => this.call<HrCase>("post", `/cases/${id}/status`, { status, note });

    // Moves (HR-021, 022, 023)
    listMovements = (p: { status?: string; officeId?: string } = {}) => this.fix(this.call<Movement[]>("get", "/movements", undefined, p), normalizeMovement, true);
    proposeMovement = (m: Pick<Movement, "employeeId" | "kind" | "toOfficeId" | "toRole" | "newJobTitle" | "effectiveOn" | "endsOn" | "reason" | "newSalary">) => this.fix(this.call<Movement>("post", "/movements", m), normalizeMovement);
    approveMovement = (id: string, approve: boolean, note?: string) => this.fix(this.call<Movement>("post", `/movements/${id}/decision`, { approve, note }), normalizeMovement);
    tickMovement = (id: string, key: ClearanceKey, done: boolean, waiveReason?: string) => this.fix(this.call<Movement>("post", `/movements/${id}/clearance`, { key, done, waiveReason }), normalizeMovement);
    completeMovement = (id: string, handoverNote: string) => this.fix(this.call<Movement>("post", `/movements/${id}/complete`, { handoverNote }), normalizeMovement);

    // Exits (HR-025)
    listExits = (p: { status?: string; officeId?: string } = {}) => this.fix(this.call<Exit[]>("get", "/exits", undefined, p), normalizeExit, true);
    startExit = (e: { employeeId: string; type: SeparationType; noticeOn: number; finalDay: number; reason?: string; documentUrl?: string | null }) => this.fix(this.call<Exit>("post", "/exits", e), normalizeExit);
    tickExit = (id: string, key: ClearanceKey, done: boolean, waiveReason?: string) => this.fix(this.call<Exit>("post", `/exits/${id}/clearance`, { key, done, waiveReason }), normalizeExit);
    updateExit = (id: string, u: { finalPayAmount?: number | null; exitInterviewNote?: string | null; finalDay?: number }) => this.fix(this.call<Exit>("put", `/exits/${id}`, u), normalizeExit);
    /** Removes ParcelFlow access now (otherwise the server does it at the end of the final day). */
    removeAccess = (id: string) => this.fix(this.call<Exit>("post", `/exits/${id}/remove-access`, {}), normalizeExit);
    closeExit = (id: string) => this.fix(this.call<Exit>("post", `/exits/${id}/close`, {}), normalizeExit);

    // Succession (HR-026)
    listCriticalRoles = (p: { officeId?: string } = {}) => this.fix(this.call<CriticalRole[]>("get", "/critical-roles", undefined, p), normalizeCriticalRole, true);
    saveCriticalRole = (r: Pick<CriticalRole, "officeId" | "title" | "holderId" | "backupId" | "criticalTasks"> & { id?: string }) =>
        this.fix((r.id ? this.call<CriticalRole>("put", `/critical-roles/${r.id}`, r) : this.call<CriticalRole>("post", "/critical-roles", r)), normalizeCriticalRole);
    reviewCriticalRole = (id: string) => this.fix(this.call<CriticalRole>("post", `/critical-roles/${id}/review`, {}), normalizeCriticalRole);

    // Payroll input (HR-014): the HR side; pay is calculated in the payroll system.
    payrollInput = (p: { month: string; officeId?: string }) => this.call<PayrollInputRow[]>("get", "/payroll-input", undefined, p);
    addPayAdjustment = (a: { employeeId: string; month: string; kind: PayAdjustmentKind; amount: number; hours?: number | null; reason: string; evidenceUrl?: string | null }) => this.call<PayAdjustment>("post", "/payroll-adjustments", a);
    removePayAdjustment = (id: string) => this.call<{ ok: true }>("delete", `/payroll-adjustments/${id}`);
    archiveEmployee = (id: string) => this.call<Employee>("post", `/employees/${id}/archive`, {});
    recordOrientation = (id: string, note: string) => this.fix(this.call<Movement>("post", `/movements/${id}/orientation`, { note }), normalizeMovement);
    testBackup = (id: string, t: { result: "READY" | "NEEDS_WORK"; note: string; at: number; movementId?: string | null }) => this.fix(this.call<CriticalRole>("post", `/critical-roles/${id}/test`, t), normalizeCriticalRole);

    // Self-service (every staff member)
    me = () => this.call<Me>("get", "", undefined, undefined, true);
    requestLeave = (l: Pick<LeaveRequest, "type" | "from" | "to" | "reason" | "coverEmployeeId" | "handoverNote" | "attachmentUrl">) => this.call<LeaveRequest>("post", "/leave", l, undefined, true);
    cancelMyLeave = (id: string) => this.call<LeaveRequest>("post", `/leave/${id}/cancel`, { reason: "Cancelled by employee" }, undefined, true);
    raiseConcern = (c: { category: GrievanceCategory; summary: string; confidential: boolean }) => this.call<HrCase>("post", "/concerns", c, undefined, true);
    respondToCase = (id: string, response: string) => this.call<HrCase>("post", `/cases/${id}/response`, { response }, undefined, true);
    commentOnReview = (id: string, comment: string) => this.call<Review>("post", `/reviews/${id}/comment`, { comment }, undefined, true);
    /** Staff without the rider Online switch clock in and out here. */
    /** Tell the manager in advance: late (with expected time) or absent. Doesn't excuse the day. */
    reportAttendance = (r: { date: string; kind: "LATE" | "ABSENT"; reason: string; expectedAt?: string | null }) => this.call<AttendanceReport & { date: string }>("post", "/attendance/report", r, undefined, true);
    withdrawReport = (date: string) => this.call<{ ok: true }>("delete", `/attendance/report/${date}`, undefined, undefined, true);
    clock = (direction: "in" | "out") => this.call<AttendanceRow>("post", `/clock-${direction}`, {}, undefined, true);
}

export const peopleService = new PeopleService();
export default peopleService;
