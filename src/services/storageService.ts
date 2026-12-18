/**
 * Storage Hub API (docs/STORAGE_HUB_BACKEND_SPEC.md). Staff use /api-storage with their login token. The server decides
 * what each user may do from their storage roles and facilities (GET /me), whether the company is a ParcelFlow company
 * with Storage switched on or a storage-only organisation. Students use /api-storage/public/... with the link they were sent.
 */
import axios, { type AxiosInstance } from "axios";
import API_BASE_URL from "../config/api";
import authService from "./authService";
import type { Result } from "./fleetService";
import {
    bookingIn, countIn, customerIn, dashboardIn, incidentIn, itemIn, lookupIn, overrideIn, pageIn, photoIn, publicReceiptIn, receiptIn, releaseOut, reportIn, withCustomerOut,
} from "./storageAdapt";
import type {
    Authorisation, BookingStatus, Condition, Consent, CustodyEvent, CustomerInput, IncidentCategory, IncidentStatus, ItemCategory, ItemStatus,
    LocationKind, OperatingModel, OverrideKind, Payment, PhotoKind, PhotoRef, ReleaseInput, Severity, Size, StorageKpis, StorageLocation, StoragePolicy, StorageRole,
} from "../utils/storageRules";

export type { Result };
export const STORAGE_BASE = `${API_BASE_URL}/api-storage`;

export interface Facility {
    id: string;
    name: string;
    code: string;
    institution?: string | null;
    address?: string | null;
    phone?: string | null;
    openingHours?: string | null;
    operatingModel: OperatingModel;
    timezone: string;
    active: boolean;
    capacity?: number | null;
}
export interface StorageMe {
    userId: string;
    name: string;
    roles: StorageRole[];
    /** Facilities this user works in (all for admins). */
    facilities: Facility[];
    org: { id: string; name: string; products: string[]; logoUrl?: string | null };
    /** Can see full phone numbers and student IDs (SRS 8.5). */
    canSeeContacts: boolean;
}

export interface Customer {
    id: string;
    fullName: string;
    phone: string;
    email?: string | null;
    studentId?: string | null;
    institution?: string | null;
    hostelOrRoom?: string | null;
    phoneVerifiedAt?: number | null;
    createdAt: number;
}

export interface Item {
    id: string;
    ref: string;
    bookingId: string;
    bookingRef: string;
    facilityId: string;
    customerName: string;
    category: ItemCategory;
    description: string;
    size: Size;
    colour?: string | null;
    brand?: string | null;
    sealNumber?: string | null;
    condition: Condition;
    photos: PhotoRef[];
    status: ItemStatus;
    locationId: string | null;
    locationPath?: string | null;
    holdReason?: string | null;
    /** Opaque token printed in the QR. */
    qrToken: string;
    receivedAt?: number | null;
    receivedById?: string | null;
    receivedByName?: string | null;
    releasedAt?: number | null;
    releasedToName?: string | null;
    labelPrintedAt?: number | null;
    dueAt?: number | null;
    openIncidentId?: string | null;
}

export interface Booking {
    id: string;
    ref: string;
    facilityId: string;
    customer: Customer;
    status: BookingStatus;
    itemCount: number;
    heldCount: number;
    releasedCount: number;
    startAt: number;
    dueAt: number;
    createdAt: number;
    createdByName: string;
    consent: Consent;
    feesDue: number;
    paid: number;
    lateFee: number;
    notes?: string | null;
    /** Student's receipt link token (opaque). */
    receiptToken: string;
}
export interface BookingDetail extends Booking {
    items: Item[];
    events: CustodyEvent[];
    authorisations: Authorisation[];
    payments: Payment[];
    incidents: Incident[];
    receipts: Receipt[];
}

export interface Receipt {
    id: string;
    kind: "INTAKE" | "RELEASE";
    bookingRef: string;
    at: number;
    itemRefs: string[];
    byName: string;
    collectorName?: string | null;
    sentTo?: string | null;
}

export interface Incident {
    id: string;
    ref: string;
    facilityId: string;
    category: IncidentCategory;
    severity: Severity;
    status: IncidentStatus;
    description: string;
    bookingId?: string | null;
    bookingRef?: string | null;
    itemIds: string[];
    itemRefs: string[];
    reportedAt: number;
    reportedByName: string;
    assignedToName?: string | null;
    evidence: PhotoRef[];
    actions: { at: number; byName: string; note: string }[];
    resolution?: string | null;
    resolvedAt?: number | null;
    resolvedByName?: string | null;
    closedAt?: number | null;
    closedByName?: string | null;
}

export interface Override {
    id: string;
    kind: OverrideKind;
    status: "PENDING" | "APPROVED" | "REJECTED" | "USED";
    bookingId?: string | null;
    bookingRef?: string | null;
    itemIds: string[];
    reason: string;
    requestedByName: string;
    requestedAt: number;
    decidedByName?: string | null;
    decidedAt?: number | null;
    decisionNote?: string | null;
}

export interface LookupResult {
    match: "ITEM" | "BOOKING" | "CUSTOMER" | "LOCATION" | "NONE";
    bookings: Booking[];
    /** For an ITEM match: the scanned item. */
    item?: Item | null;
    location?: StorageLocation | null;
}

export interface CountSession {
    id: string;
    facilityId: string;
    locationIds: string[];
    locationNames: string[];
    status: "OPEN" | "FINISHED";
    startedAt: number;
    startedByName: string;
    finishedAt?: number | null;
    expected: number;
    scanned: { itemId: string; ref: string; locationId: string; at: number }[];
    report?: CountReport | null;
}
export interface CountReport {
    matched: number;
    /** Paths and status are null when the server doesn't send them (see the backend review). */
    missing: { itemId: string; ref: string; locationPath: string | null }[];
    misplaced: { itemId: string; ref: string; recordedPath: string | null; foundPath: string | null }[];
    unexpected: { itemId: string; ref: string; status?: ItemStatus | null; recordedPath: string | null; foundPath: string | null }[];
}

export interface StaffMember {
    id: string;
    name: string;
    phone: string;
    email?: string | null;
    roles: StorageRole[];
    facilityIds: string[];
    active: boolean;
    mfaEnabled: boolean;
    lastSignInAt?: number | null;
    /** A ParcelFlow staff account given storage roles, or a storage-only account. */
    source: "PARCELFLOW" | "STORAGE";
}

export interface AuditEntry {
    id: string;
    at: number;
    actorName: string;
    action: string;
    target?: string | null;
    detail?: string | null;
    ip?: string | null;
}

export interface Dashboard {
    kpis: StorageKpis;
    byLocation: { locationId: string; path: string; items: number; capacity: number | null }[];
    recentMovements: (CustodyEvent & { itemRef: string })[];
    dueBookings: Booking[];
    incomplete: { itemId: string; ref: string; bookingRef: string; missing: string[] }[];
}

export type ReportKind = "reconciliation" | "custody" | "exceptions" | "occupancy" | "revenue";
export interface ReportResult { columns: string[]; rows: (string | number | null)[][]; summary?: Record<string, string | number> }

export interface NewBooking {
    facilityId: string;
    customerId?: string | null;
    customer: CustomerInput;
    dueAt: number;
    items: {
        category: ItemCategory; description: string; size: Size; colour?: string; brand?: string; sealNumber?: string;
        condition: Condition; photoIds: string[]; locationId?: string | null;
    }[];
    consent: Consent;
    payment?: { amount: number; method: Payment["method"]; reference?: string } | null;
    notes?: string;
    /** Same key for a retried submit, so a double tap or a dropped connection never makes two bookings. */
    idempotencyKey: string;
}

/** What a student sees from their link: no staff names, no locations, nothing about other students. */
export interface PublicReceipt {
    bookingRef: string;
    facility: { name: string; address?: string | null; phone?: string | null; openingHours?: string | null };
    customerFirstName: string;
    status: BookingStatus;
    startAt: number;
    dueAt: number;
    items: { ref: string; category: ItemCategory; description: string; status: ItemStatus; photoUrl?: string | null }[];
    feesDue: number;
    paid: number;
    termsVersion: string;
    acceptedAt: number | null;
    authorisations: { name: string; validUntil: number; revoked: boolean }[];
    collectionNote: string;
}

const make = (baseURL: string, auth = true): AxiosInstance => {
    const c = axios.create({ baseURL, timeout: 30000, headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" } });
    if (auth) c.interceptors.request.use((cfg) => {
        const t = authService.getToken();
        if (t) cfg.headers.Authorization = `Bearer ${t}`;
        return cfg;
    });
    return c;
};

const failure = (e: any, publicCall = false): Result<never> => {
    const status = e?.response?.status;
    const body = e?.response?.data;
    if (!e?.response) return { success: false, message: "Couldn't reach the server. Check your connection and try again." };
    if (status === 401 && !publicCall) {
        authService.logout();
        return { success: false, status, message: "Your session has expired. Please log in again." };
    }
    if (status === 403) return { success: false, status, message: body?.message || "You don't have permission to do that." };
    if (status === 404) return { success: false, status, message: body?.message || (publicCall ? "This link isn't valid or has expired." : "Storage Hub isn't available on the server yet.") };
    if (status === 409) return { success: false, status, message: body?.message || "Someone else changed this just now. Reload and try again." };
    const fieldErrors = status === 400 && body?.data && typeof body.data === "object" ? (body.data as Record<string, string>) : undefined;
    return { success: false, status, message: body?.message || "Something went wrong.", fieldErrors };
};

/** Applies a response translation (storageAdapt) to a successful result. */
const as = <T,>(f: (x: any) => any) => (r: Result<any>): Result<T> => (r.success ? { success: true, data: f(r.data) as T } : r);

const unwrap = (d: any) => (d && typeof d === "object" && !Array.isArray(d) && "data" in d && ("message" in d || "success" in d) ? d.data : d);

class StorageService {
    private c = make(STORAGE_BASE);
    private pub = make(`${STORAGE_BASE}/public`, false);

    private async call<T>(method: "get" | "post" | "put" | "delete", path: string, body?: unknown, params?: Record<string, unknown>): Promise<Result<T>> {
        try {
            const clean = params ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")) : undefined;
            const r = method === "get" || method === "delete" ? await this.c[method]<T>(path, { params: clean }) : await this.c[method]<T>(path, body, { params: clean });
            return { success: true, data: unwrap(r.data) as T };
        } catch (e) {
            return failure(e);
        }
    }

    // Who am I. Cached per login token so the sidebar and the page share one request; fresh=true reloads.
    me = () => this.call<StorageMe>("get", "/me");
    private meCache: { token: string | null; p: Promise<Result<StorageMe>> } | null = null;
    meCached = (fresh = false) => {
        const token = authService.getToken();
        if (fresh || !this.meCache || this.meCache.token !== token) {
            const p = this.me().then((r) => { if (!r.success && this.meCache?.p === p) this.meCache = null; return r; });
            this.meCache = { token, p };
        }
        return this.meCache.p;
    };

    // Dashboard and lookup
    dashboard = (facilityId?: string) => this.call<Dashboard>("get", "/dashboard", undefined, { facilityId }).then(as<Dashboard>(dashboardIn));
    /** Scan or type anything: QR token, item ref, booking ref, phone, student ID or name. */
    lookup = (q: string, facilityId?: string) => this.call<LookupResult>("get", "/lookup", undefined, { q, facilityId }).then(as<LookupResult>(lookupIn));

    // Customers
    findCustomers = (q: string) => this.call<Customer[]>("get", "/customers", undefined, { q }).then(as<Customer[]>((l) => (Array.isArray(l) ? l.map(customerIn) : l)));

    // Bookings
    listBookings = (p: { facilityId?: string; status?: BookingStatus | "OPEN"; due?: "soon" | "overdue" | "abandoned"; q?: string; page?: number } = {}) =>
        this.call<{ items: Booking[]; total: number }>("get", "/bookings", undefined, p).then(as<{ items: Booking[]; total: number }>((x) => pageIn(x, bookingIn)));
    getBooking = (id: string) => this.call<BookingDetail>("get", `/bookings/${id}`).then(as<BookingDetail>(bookingIn));
    createBooking = (b: NewBooking) => this.call<BookingDetail>("post", "/bookings", withCustomerOut(b)).then(as<BookingDetail>(bookingIn));
    updateBooking = (id: string, b: { dueAt?: number; notes?: string; customer?: Partial<CustomerInput> }) => this.call<BookingDetail>("put", `/bookings/${id}`, withCustomerOut(b)).then(as<BookingDetail>(bookingIn));
    cancelBooking = (id: string, reason: string) => this.call<BookingDetail>("post", `/bookings/${id}/cancel`, { reason }).then(as<BookingDetail>(bookingIn));
    resendReceipt = (id: string) => this.call<{ sentTo: string }>("post", `/bookings/${id}/receipt/send`, {});
    addPayment = (id: string, p: { amount: number; method: Payment["method"]; reference?: string; note?: string; overrideId?: string | null }) => this.call<Payment>("post", `/bookings/${id}/payments`, p);

    // Items
    /** size: page size, up to 5000 for exports (default 50). */
    listItems = (p: { facilityId?: string; status?: ItemStatus; locationId?: string; q?: string; incomplete?: boolean; page?: number; size?: number } = {}) =>
        this.call<{ items: Item[]; total: number }>("get", "/items", undefined, p).then(as<{ items: Item[]; total: number }>((x) => pageIn(x, itemIn)));
    getItem = (id: string) => this.call<Item & { events: CustodyEvent[] }>("get", `/items/${id}`).then(as<Item & { events: CustodyEvent[] }>(itemIn));
    /** Receive an EXPECTED item (pre-booked online) at the counter. */
    receiveItem = (id: string, r: { condition: Condition; photoIds: string[]; sealNumber?: string }) => this.call<Item>("post", `/items/${id}/receive`, r).then(as<Item>(itemIn));
    move = (id: string, m: { toLocationId: string; scannedCode?: string; note?: string; countId?: string | null }) => this.call<Item>("post", `/items/${id}/move`, m).then(as<Item>(itemIn));
    setStatus = (id: string, s: { status: ItemStatus; reason: string; overrideId?: string | null }) => this.call<Item>("post", `/items/${id}/status`, s).then(as<Item>(itemIn));
    addItemPhoto = (id: string, photoId: string) => this.call<Item>("post", `/items/${id}/photos`, { photoId }).then(as<Item>(itemIn));
    /** Corrects a wrong event by adding a new one; the original stays (BR-08). */
    correct = (id: string, c: { eventId: string; note: string; locationId?: string | null }) => this.call<CustodyEvent>("post", `/items/${id}/corrections`, c);
    labelsPrinted = (itemIds: string[]) => this.call<{ count: number }>("post", "/labels/printed", { itemIds });

    // Photos: uploaded privately; shown through short-lived links only (SRS 6.2).
    async uploadPhoto(file: File, kind: PhotoKind, onProgress?: (percent: number) => void): Promise<Result<PhotoRef & { url: string }>> {
        try {
            const form = new FormData();
            form.append("file", file, file.name || "photo.jpg");
            // `kind` goes in the query only (as the API docs say). Sent in the form as well, the server reads
            // both values as "OVERALL,OVERALL" and rejects it with "Choose what the photo shows".
            // No Content-Type here: the browser adds multipart/form-data with its boundary.
            const r = await this.c.post("/photos", form, {
                params: { kind }, headers: { "Content-Type": undefined }, timeout: 90000,
                onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)); },
            });
            return { success: true, data: photoIn(unwrap(r.data)) as PhotoRef & { url: string } };
        } catch (e) {
            return failure(e);
        }
    }
    photoLink = (photoId: string) => this.call<{ url: string; expiresAt: number }>("get", `/photos/${photoId}/link`);

    // Collection
    addAuthorisation = (bookingId: string, a: Omit<Authorisation, "id" | "bookingId" | "createdAt" | "createdByName" | "revokedAt">) =>
        this.call<Authorisation>("post", `/bookings/${bookingId}/authorisations`, a);
    revokeAuthorisation = (id: string, reason: string) => this.call<Authorisation>("post", `/authorisations/${id}/revoke`, { reason });
    /** Sends a one-time code to the student's registered phone (never to a number typed at the counter). */
    sendOtp = (bookingId: string) => this.call<{ sentTo: string; expiresAt: number }>("post", `/bookings/${bookingId}/release/otp`, {});
    release = (bookingId: string, r: ReleaseInput) => this.call<{ receipt: Receipt; booking: BookingDetail }>("post", `/bookings/${bookingId}/release`, releaseOut(r)).then(as<{ receipt: Receipt; booking: BookingDetail }>((x) => ({ ...x, receipt: receiptIn(x?.receipt), booking: bookingIn(x?.booking) })));
    reverseRelease = (itemId: string, r: { reason: string; overrideId: string }) => this.call<Item>("post", `/items/${itemId}/reverse-release`, r).then(as<Item>(itemIn));

    // Overrides
    listOverrides = (p: { status?: Override["status"]; facilityId?: string } = {}) => this.call<Override[]>("get", "/overrides", undefined, p).then(as<Override[]>((l) => (Array.isArray(l) ? l.map(overrideIn) : l)));
    requestOverride = (o: { kind: OverrideKind; bookingId?: string | null; itemIds: string[]; reason: string }) => this.call<Override>("post", "/overrides", o).then(as<Override>(overrideIn));
    decideOverride = (id: string, d: { approve: boolean; note: string }) => this.call<Override>("post", `/overrides/${id}/decision`, d).then(as<Override>(overrideIn));

    // Exceptions
    listIncidents = (p: { facilityId?: string; status?: IncidentStatus | "ACTIVE"; category?: IncidentCategory } = {}) => this.call<Incident[]>("get", "/incidents", undefined, p).then(as<Incident[]>((l) => (Array.isArray(l) ? l.map(incidentIn) : l)));
    getIncident = (id: string) => this.call<Incident>("get", `/incidents/${id}`).then(as<Incident>(incidentIn));
    openIncident = (i: { category: IncidentCategory; description: string; itemIds: string[]; bookingId?: string | null; evidencePhotoIds: string[] }) => this.call<Incident>("post", "/incidents", i).then(as<Incident>(incidentIn));
    incidentAction = (id: string, a: { note: string; evidencePhotoIds?: string[]; status?: "INVESTIGATING" }) => this.call<Incident>("post", `/incidents/${id}/actions`, a).then(as<Incident>(incidentIn));
    /** Files a resolved exception away (backend addition: RESOLVED → CLOSED). */
    closeIncident = (id: string) => this.call<Incident>("post", `/incidents/${id}/close`, {}).then(as<Incident>(incidentIn));
    resolveIncident = (id: string, r: { resolution: string; itemStatus: ItemStatus; locationId?: string | null }) => this.call<Incident>("post", `/incidents/${id}/resolve`, r).then(as<Incident>(incidentIn));

    // Stock counts
    listCounts = (facilityId?: string) => this.call<CountSession[]>("get", "/counts", undefined, { facilityId }).then(as<CountSession[]>((l) => (Array.isArray(l) ? l.map(countIn) : l)));
    startCount = (c: { facilityId: string; locationIds: string[] }) => this.call<CountSession>("post", "/counts", c).then(as<CountSession>(countIn));
    getCount = (id: string) => this.call<CountSession>("get", `/counts/${id}`).then(as<CountSession>(countIn));
    countScan = (id: string, s: { code: string; locationId: string }) => this.call<CountSession & { last: { ref: string; note: string | null } }>("post", `/counts/${id}/scan`, s).then(as<CountSession & { last: { ref: string; note: string | null } }>(countIn));
    finishCount = (id: string) => this.call<CountSession>("post", `/counts/${id}/finish`, {}).then(as<CountSession>(countIn));

    // Reports, exports and audit
    report = (kind: ReportKind, p: { facilityId?: string; from: number; to: number }) => this.call<ReportResult>("get", `/reports/${kind}`, undefined, p).then(as<ReportResult>(reportIn));
    /** Records the export in the audit log and checks the user may export; call before downloading. */
    logExport = (e: { report: string; facilityId?: string; from?: number; to?: number; rows: number }) => this.call<{ allowed: boolean }>("post", "/exports", e);
    audit = (p: { from: number; to: number; actor?: string; action?: string; page?: number }) => this.call<{ items: AuditEntry[]; total: number }>("get", "/audit", undefined, p);

    // Setup: facilities, locations, rules, staff
    listFacilities = () => this.call<Facility[]>("get", "/facilities");
    saveFacility = (f: Omit<Facility, "id"> & { id?: string }) => (f.id ? this.call<Facility>("put", `/facilities/${f.id}`, f) : this.call<Facility>("post", "/facilities", f));
    getPolicy = (facilityId: string) => this.call<StoragePolicy>("get", `/facilities/${facilityId}/policy`);
    savePolicy = (facilityId: string, p: StoragePolicy) => this.call<StoragePolicy>("put", `/facilities/${facilityId}/policy`, p);
    listLocations = (facilityId: string) => this.call<StorageLocation[]>("get", `/facilities/${facilityId}/locations`);
    saveLocation = (l: { id?: string; facilityId: string; parentId: string | null; kind: LocationKind; name: string; code: string; capacity: number | null; active?: boolean }) =>
        (l.id ? this.call<StorageLocation>("put", `/locations/${l.id}`, l) : this.call<StorageLocation>("post", "/locations", l));
    listStaff = () => this.call<StaffMember[]>("get", "/staff");
    saveStaff = (s: { id?: string; name: string; phone: string; email?: string; roles: StorageRole[]; facilityIds: string[]; active?: boolean }) =>
        (s.id ? this.call<StaffMember>("put", `/staff/${s.id}`, s) : this.call<StaffMember>("post", "/staff", s));

    // Student link (no login)
    async publicReceipt(token: string): Promise<Result<PublicReceipt>> {
        try {
            const r = await this.pub.get(`/receipts/${encodeURIComponent(token)}`);
            return { success: true, data: publicReceiptIn(unwrap(r.data)) };
        } catch (e) {
            return failure(e, true);
        }
    }
}

const storageService = new StorageService();
export default storageService;
