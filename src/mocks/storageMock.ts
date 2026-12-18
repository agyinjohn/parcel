/**
 * Sample-data answers for Storage Hub (docs/STORAGE_HUB_BACKEND_SPEC.md), at /api-storage. Every rule the backend must
 * enforce is enforced here too, so the screens can be tried end to end. One-time codes in sample mode are always 123456.
 */
import {
    BLOCKED_FOR_RELEASE, DAY_MS, DEFAULT_POLICY, HELD, INCIDENT_ITEM_STATUS, INCIDENT_LABEL, RESOLUTION_ITEM_STATUSES,
    amountPaid, authorisationProblems, authorisationState, baseFeeOf, bookingStatusOf, can, canSetStatus, consentProblems, countDiscrepancies,
    customerProblems, dueStateOf, duplicateSeals, incidentProblems, incidentSeverity, isStorable, itemProblems, itemReleaseBlocks, lateFeeOf,
    locationPath, locationProblems, maskPhone, moveProblems, normPhone, overrideReasonProblem, parseScan, policyProblems, releaseProblems, resolutionProblems,
    statusChangeNeedsSupervisor,
    type Authorisation, type CustodyEvent, type CustodyEventType, type ItemStatus, type Payment, type PhotoKind, type PhotoRef,
    type StorageLocation, type StoragePolicy, type StorageRole,
} from "../utils/storageRules";
import type {
    Booking, BookingDetail, CountSession, Customer, Facility, Incident, Item, Override, Receipt, StaffMember, AuditEntry,
} from "../services/storageService";

type Handler = (ctx: { params: URLSearchParams; body: any; match: RegExpMatchArray; config?: any }) => unknown;
type On = (method: string, pattern: RegExp, handler: Handler) => void;

const fail = (status: number, message: string, data?: Record<string, string>): never => { throw { status, message, data }; };
const fields = (e: Record<string, string>) => { if (Object.keys(e).length) fail(400, "Check the highlighted fields", e); };

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const token = (prefix: string) => `${prefix}_${Array.from({ length: 14 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(rnd() * 31)]).join("")}`;
const oid = (prefix: string) => token(prefix);

/** The one-time code in sample mode. */
export const SAMPLE_OTP = "123456";

/** A placeholder "photo" so the sample data has something to show. */
const samplePhoto = (text: string, colour: string) =>
    `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="${colour}"/><rect x="70" y="50" width="180" height="150" rx="18" fill="rgba(255,255,255,.25)" stroke="#fff" stroke-width="4"/><text x="160" y="135" font-family="sans-serif" font-size="20" fill="#fff" text-anchor="middle">${text}</text></svg>`)}`;

interface StaffRow extends StaffMember { password?: never }
interface BookingRow { id: string; ref: string; facilityId: string; customerId: string; startAt: number; dueAt: number; createdAt: number; createdByName: string; consent: Booking["consent"]; baseFee: number; notes?: string | null; receiptToken: string; cancelled: boolean; idempotencyKey?: string }

export const storageState = {
    facilities: [] as Facility[],
    policies: {} as Record<string, StoragePolicy>,
    locations: [] as StorageLocation[],
    staff: [] as StaffRow[],
    customers: [] as Customer[],
    bookings: [] as BookingRow[],
    items: [] as Item[],
    events: [] as CustodyEvent[],
    auths: [] as Authorisation[],
    payments: {} as Record<string, Payment[]>,
    incidents: [] as Incident[],
    overrides: [] as Override[],
    counts: [] as CountSession[],
    receipts: [] as (Receipt & { bookingId: string })[],
    audit: [] as AuditEntry[],
    photos: {} as Record<string, { url: string; kind: PhotoKind; takenAt: number; takenByName: string }>,
    otps: {} as Record<string, { code: string; expiresAt: number; tries: number }>,
};

export const registerStorage = (on: On) => {
    const S = storageState;
    const NOW = Date.now();
    const BASE = "^/api-storage";
    let bookingNo = 470;
    let incidentNo = 12;

    // ── Who is calling ──────────────────────────────────────────
    S.staff = [
        { id: "user-1", name: "Abena Owusu", phone: "+233200000001", email: "admin@demo.parcelflow", roles: ["ADMIN", "SUPERVISOR"], facilityIds: [], active: true, mfaEnabled: true, lastSignInAt: NOW - 2 * 3600e3, source: "PARCELFLOW" },
        { id: "user-2", name: "Kofi Mensah", phone: "+233200000002", email: "manager@demo.parcelflow", roles: ["SUPERVISOR", "INTAKE", "STOREKEEPER", "RELEASE"], facilityIds: ["fac-legon"], active: true, mfaEnabled: false, lastSignInAt: NOW - 3600e3, source: "PARCELFLOW" },
        { id: "user-3", name: "Akosua Boateng", phone: "+233200000003", email: "frontdesk@demo.parcelflow", roles: ["INTAKE", "RELEASE"], facilityIds: ["fac-legon"], active: true, mfaEnabled: false, lastSignInAt: NOW - 5 * 3600e3, source: "PARCELFLOW" },
        { id: "st-ama", name: "Ama Darko", phone: "+233200000010", email: "admin@campusstore.demo", roles: ["ADMIN", "SUPERVISOR"], facilityIds: [], active: true, mfaEnabled: true, lastSignInAt: NOW - 30 * 60e3, source: "STORAGE" },
        { id: "st-yaw", name: "Yaw Mensah", phone: "+233200000011", email: null, roles: ["INTAKE", "STOREKEEPER", "RELEASE"], facilityIds: ["fac-legon"], active: true, mfaEnabled: false, lastSignInAt: NOW - 20 * 60e3, source: "STORAGE" },
        { id: "st-efua", name: "Efua Sarpong", phone: "+233200000012", email: null, roles: ["AUDITOR"], facilityIds: ["fac-legon", "fac-knust"], active: true, mfaEnabled: true, lastSignInAt: NOW - 3 * DAY_MS, source: "STORAGE" },
        { id: "st-kwesi", name: "Kwesi Appiah", phone: "+233244112233", email: null, roles: ["STOREKEEPER"], facilityIds: ["fac-knust"], active: true, mfaEnabled: false, lastSignInAt: NOW - DAY_MS, source: "STORAGE" },
    ];
    const TOKEN_USER: Record<string, string> = {
        ADMIN: "user-1", SUPERADMIN: "user-1", SUPER_ADMIN: "user-1", MANAGER: "user-2", FRONTDESK: "user-3",
        STOREADMIN: "st-ama", STORAGE: "st-yaw", STOREAUDITOR: "st-efua",
    };
    const whoFrom = (config: any) => {
        const role = String(config?.headers?.Authorization ?? config?.headers?.get?.("Authorization") ?? "").replace(/^Bearer mock-token-/, "").toUpperCase();
        const staff = S.staff.find((s) => s.id === TOKEN_USER[role]);
        if (!staff || !staff.active || !staff.roles.length) fail(403, "You don't have a Storage Hub role. Ask your administrator to add you.");
        const roles = staff!.roles as StorageRole[];
        const allFacilities = roles.includes("ADMIN") || !staff!.facilityIds.length;
        return {
            id: staff!.id, name: staff!.name, roles,
            facilityIds: allFacilities ? S.facilities.map((f) => f.id) : staff!.facilityIds,
            canSeeContacts: roles.includes("ADMIN") || roles.includes("SUPERVISOR"),
            supervisor: roles.includes("SUPERVISOR") || roles.includes("ADMIN"),
        };
    };
    type Who = ReturnType<typeof whoFrom>;
    const need = (who: Who, action: Parameters<typeof can>[1], what: string) => { if (!can(who.roles, action)) fail(403, `Your storage role can't ${what}.`); };
    const facilityOk = (who: Who, fid?: string | null) => { if (fid && !who.facilityIds.includes(fid)) fail(403, "You don't work at that facility."); };
    const scopeFacilities = (who: Who, fid?: string | null) => (fid ? (facilityOk(who, fid), [fid]) : who.facilityIds);
    const audit = (who: { name: string }, action: string, target?: string, detail?: string) =>
        S.audit.unshift({ id: oid("au"), at: Date.now(), actorName: who.name, action, target: target ?? null, detail: detail ?? null, ip: "102.176.0.12" });

    // ── Facilities and locations ────────────────────────────────
    S.facilities = [
        { id: "fac-legon", name: "Legon Hall Storage", code: "LGN", institution: "University of Ghana", address: "Legon Hall annexe, ground floor", phone: "+233302500100", openingHours: "Mon–Sat 8:00–17:00", operatingModel: "JOINT", timezone: "Africa/Accra", active: true },
        { id: "fac-knust", name: "Unity Hall Store", code: "KNU", institution: "KNUST", address: "Unity Hall, block C basement", phone: "+233322060300", openingHours: "Mon–Fri 9:00–16:00", operatingModel: "PROVIDER", timezone: "Africa/Accra", active: true },
    ];
    S.facilities.forEach((f) => { S.policies[f.id] = structuredClone(DEFAULT_POLICY); });
    S.policies["fac-knust"].sealRequired = true;
    S.policies["fac-knust"].feeMode = "FLAT_PER_ITEM";

    const loc = (facilityId: string, parentId: string | null, kind: StorageLocation["kind"], name: string, code: string, capacity: number | null = null) => {
        const l: StorageLocation = { id: oid("lc"), facilityId, parentId, kind, name, code, qrToken: token("sl"), capacity, active: true };
        S.locations.push(l);
        return l;
    };
    const buildTree = (fid: string, prefix: string, zones: number) => {
        for (let z = 0; z < zones; z++) {
            const zl = String.fromCharCode(65 + z);
            const zone = loc(fid, null, "ZONE", `Zone ${zl}`, `${prefix}${zl}`);
            const room = loc(fid, zone.id, "ROOM", `Room ${zl}1`, `${prefix}${zl}1`);
            for (let r = 1; r <= 2; r++) {
                const rack = loc(fid, room.id, "RACK", `Rack ${r}`, `${prefix}${zl}1-R${r}`);
                for (let s = 1; s <= 3; s++) loc(fid, rack.id, "SHELF", `Shelf ${s}`, `${prefix}${zl}1-R${r}-S${s}`, 6);
            }
            loc(fid, room.id, "BAY", "Floor bay", `${prefix}${zl}1-BAY`, 10);
        }
    };
    buildTree("fac-legon", "L", 2);
    buildTree("fac-knust", "K", 1);
    const storable = (fid: string) => S.locations.filter((l) => l.facilityId === fid && isStorable(l));
    const itemsAt = (lid: string) => S.items.filter((i) => i.locationId === lid && HELD.includes(i.status)).length;
    const pathOf = (lid: string | null) => (lid ? locationPath(lid, S.locations) : "");

    // ── Events ──────────────────────────────────────────────────
    const event = (item: Item, type: CustodyEventType, who: { id: string; name: string }, extra: Partial<CustodyEvent> = {}, at = Date.now()) => {
        const e: CustodyEvent = { id: oid("ev"), itemId: item.id, bookingId: item.bookingId, type, at, byId: who.id, byName: who.name, ...extra };
        S.events.push(e);
        return e;
    };
    const setStatus = (item: Item, to: ItemStatus, who: { id: string; name: string }, type: CustodyEventType, note?: string | null, at = Date.now()) => {
        const from = item.status;
        item.status = to;
        event(item, type, who, { fromStatus: from, toStatus: to, note: note ?? null }, at);
    };

    // ── Sample bookings ─────────────────────────────────────────
    const FIRST = ["Kwabena", "Adwoa", "Yaa", "Kojo", "Efua", "Nii", "Akua", "Selorm", "Fiifi", "Esi", "Kweku", "Dede", "Edem", "Abena", "Kofi"];
    const LAST = ["Asare", "Ofori", "Tetteh", "Agyeman", "Quaye", "Nyarko", "Danso", "Amoah", "Lartey", "Fosu", "Owusu", "Boakye", "Adjei", "Mensah"];
    const DESCS: [Item["category"], string, Item["size"], string][] = [
        ["SUITCASE", "Black hard-shell suitcase, red ribbon on handle", "LARGE", "#1f2937"],
        ["SUITCASE", "Blue soft suitcase with wheels", "MEDIUM", "#1d4ed8"],
        ["BOX", "Brown carton taped with name on side", "MEDIUM", "#92400e"],
        ["BAG", "Striped Ghana Must Go bag", "LARGE", "#b91c1c"],
        ["BACKPACK", "Grey backpack, laptop sleeve empty", "SMALL", "#4b5563"],
        ["TRUNK", "Metal chop box, green paint", "XL", "#065f46"],
        ["BUCKET", "Yellow bucket with lid, kitchen items", "SMALL", "#ca8a04"],
        ["MATTRESS", "Single foam mattress in plastic", "XL", "#6d28d9"],
        ["APPLIANCE", "Table fan in original box", "MEDIUM", "#0e7490"],
    ];
    const staffBy = (id: string) => S.staff.find((s) => s.id === id)!;
    const makeBooking = (opts: { fid: string; daysAgo: number; dueInDays: number; items: number; by: string; statuses?: ItemStatus[]; paid?: boolean; studentId?: string }) => {
        const by = staffBy(opts.by);
        const f = S.facilities.find((x) => x.id === opts.fid)!;
        const policy = S.policies[f.id];
        const name = `${pick(FIRST)} ${pick(LAST)}`;
        const phone = `+23324${String(Math.floor(1000000 + rnd() * 8999999))}`;
        const cust: Customer = {
            id: oid("cu"), fullName: name, phone, email: rnd() > 0.5 ? `${name.split(" ")[0].toLowerCase()}@st.ug.edu.gh` : null,
            studentId: opts.studentId ?? String(10900000 + Math.floor(rnd() * 99999)), institution: f.institution, hostelOrRoom: `${f.name.split(" ")[0]} Hall, room ${Math.floor(100 + rnd() * 300)}`,
            phoneVerifiedAt: NOW - opts.daysAgo * DAY_MS, createdAt: NOW - opts.daysAgo * DAY_MS,
        };
        S.customers.push(cust);
        const no = ++bookingNo;
        const at = NOW - opts.daysAgo * DAY_MS - Math.floor(rnd() * 6) * 3600e3;
        const b: BookingRow = {
            id: oid("bk"), ref: `SH-2026-${String(no).padStart(5, "0")}`, facilityId: f.id, customerId: cust.id, startAt: at, dueAt: NOW + opts.dueInDays * DAY_MS,
            createdAt: at, createdByName: by.name, baseFee: 0, receiptToken: token("rc"), cancelled: false,
            consent: { termsVersion: policy.termsVersion, acceptedAt: at, method: "SIGNED_ON_SCREEN", prohibitedDeclared: true, typedName: name },
        };
        S.bookings.push(b);
        const its: Item[] = [];
        for (let k = 0; k < opts.items; k++) {
            const [category, description, size, colour] = pick(DESCS);
            const photoId = oid("ph");
            S.photos[photoId] = { url: samplePhoto(category.toLowerCase(), colour), kind: "OVERALL", takenAt: at, takenByName: by.name };
            const shelf = pick(storable(f.id).filter((l) => itemsAt(l.id) < (l.capacity ?? 99)));
            const item: Item = {
                id: oid("it"), ref: `SH-${f.code}${f.code.length < 5 ? "01" : ""}-${String(no).padStart(6, "0")}-${String(k + 1).padStart(2, "0")}`, bookingId: b.id, bookingRef: b.ref, facilityId: f.id,
                customerName: name, category, description, size, colour: null, brand: null, sealNumber: policy.sealRequired || rnd() > 0.6 ? `TS-${Math.floor(100000 + rnd() * 899999)}` : null,
                condition: { grade: rnd() > 0.8 ? "FAIR" : "GOOD", flags: [], padlocked: rnd() > 0.5, notes: "" },
                photos: [{ photoId, kind: "OVERALL", takenAt: at, takenByName: by.name }], status: "RECEIVED", locationId: null, qrToken: token("sq"),
                receivedAt: at, receivedById: by.id, receivedByName: by.name, labelPrintedAt: at + 60e3, dueAt: b.dueAt,
            };
            S.items.push(item);
            its.push(item);
            event(item, "BOOKED", by, {}, at);
            event(item, "RECEIVED", by, { toStatus: "RECEIVED" }, at + 30e3);
            event(item, "LABEL_PRINTED", by, {}, at + 60e3);
            const want = opts.statuses?.[k] ?? "IN_STORAGE";
            if (want !== "RECEIVED" && want !== "EXPECTED") {
                item.locationId = shelf.id;
                item.status = "IN_STORAGE";
                event(item, "PLACED", staffBy(opts.fid === "fac-knust" ? "st-kwesi" : "st-yaw"), { toLocationId: shelf.id, fromStatus: "RECEIVED", toStatus: "IN_STORAGE" }, at + 3600e3);
            }
            if (want === "EXPECTED") { item.status = "EXPECTED"; item.receivedAt = null; item.receivedById = null; item.receivedByName = null; item.photos = []; }
            if (want === "READY_FOR_COLLECTION") setStatus(item, "READY_FOR_COLLECTION", by, "STATUS_CHANGED", "Student called ahead", NOW - 3600e3);
            if (want === "RELEASED") {
                item.status = "RELEASED";
                item.releasedAt = NOW - Math.floor(rnd() * 3) * DAY_MS - 2 * 3600e3;
                item.releasedToName = name;
                event(item, "RELEASED", staffBy("user-3"), { fromLocationId: item.locationId, fromStatus: "IN_STORAGE", toStatus: "RELEASED", note: "Collected by owner, OTP verified" }, item.releasedAt);
                item.locationId = null;
            }
        }
        b.baseFee = baseFeeOf(its, policy);
        S.payments[b.id] = opts.paid === false ? [] : [{ id: oid("py"), amount: b.baseFee, method: pick(["CASH", "MOMO"] as const), reference: null, at, byName: by.name }];
        return { b, its, cust };
    };

    makeBooking({ fid: "fac-legon", daysAgo: 60, dueInDays: 25, items: 3, by: "user-3" });
    makeBooking({ fid: "fac-legon", daysAgo: 55, dueInDays: 2, items: 2, by: "st-yaw", studentId: "10912345" });
    makeBooking({ fid: "fac-legon", daysAgo: 52, dueInDays: 0, items: 4, by: "st-yaw", statuses: ["READY_FOR_COLLECTION", "READY_FOR_COLLECTION", "IN_STORAGE", "IN_STORAGE"] });
    makeBooking({ fid: "fac-legon", daysAgo: 70, dueInDays: -6, items: 2, by: "user-3", paid: false });
    makeBooking({ fid: "fac-legon", daysAgo: 120, dueInDays: -40, items: 1, by: "user-2" });
    makeBooking({ fid: "fac-legon", daysAgo: 45, dueInDays: 30, items: 3, by: "st-yaw", statuses: ["RELEASED", "IN_STORAGE", "IN_STORAGE"] });
    makeBooking({ fid: "fac-legon", daysAgo: 40, dueInDays: -2, items: 2, by: "st-yaw", statuses: ["RELEASED", "RELEASED"] });
    makeBooking({ fid: "fac-legon", daysAgo: 0, dueInDays: 90, items: 2, by: "st-yaw", statuses: ["RECEIVED", "IN_STORAGE"] });
    makeBooking({ fid: "fac-legon", daysAgo: 0, dueInDays: 90, items: 1, by: "user-3" });
    const withRep = makeBooking({ fid: "fac-legon", daysAgo: 35, dueInDays: 1, items: 2, by: "user-3" });
    const damaged = makeBooking({ fid: "fac-legon", daysAgo: 30, dueInDays: 20, items: 2, by: "st-yaw" });
    const missing = makeBooking({ fid: "fac-legon", daysAgo: 28, dueInDays: 15, items: 1, by: "st-yaw" });
    const held = makeBooking({ fid: "fac-legon", daysAgo: 25, dueInDays: 10, items: 2, by: "user-3" });
    makeBooking({ fid: "fac-legon", daysAgo: -1, dueInDays: 95, items: 2, by: "st-yaw", statuses: ["EXPECTED", "EXPECTED"] });
    makeBooking({ fid: "fac-knust", daysAgo: 50, dueInDays: 5, items: 3, by: "st-kwesi" });
    makeBooking({ fid: "fac-knust", daysAgo: 48, dueInDays: -3, items: 2, by: "st-kwesi" });

    S.auths.push({
        id: oid("au"), bookingId: withRep.b.id, name: "Mavis Agyeman", phone: "+233205551234", idType: "Ghana Card", idLast4: "4821", relationship: "Sister",
        itemIds: [], validFrom: NOW - DAY_MS, validUntil: NOW + 10 * DAY_MS, revokedAt: null, createdByName: "Akosua Boateng", createdAt: NOW - DAY_MS, source: "STAFF_WITH_OWNER",
    });
    const openSample = (category: Incident["category"], items: Item[], description: string, daysAgo: number, by: string, status: Incident["status"] = "OPEN") => {
        const inc: Incident = {
            id: oid("in"), ref: `EX-${String(++incidentNo).padStart(4, "0")}`, facilityId: items[0].facilityId, category, severity: incidentSeverity(category), status,
            description, bookingId: items[0].bookingId, bookingRef: items[0].bookingRef, itemIds: items.map((i) => i.id), itemRefs: items.map((i) => i.ref),
            reportedAt: NOW - daysAgo * DAY_MS, reportedByName: staffBy(by).name, evidence: [], actions: [],
        };
        S.incidents.push(inc);
        items.forEach((i) => {
            const to = INCIDENT_ITEM_STATUS[category];
            if (to) setStatus(i, to, staffBy(by), "EXCEPTION_OPENED", `${INCIDENT_LABEL[category]} · ${inc.ref}`, inc.reportedAt);
            i.holdReason = `${INCIDENT_LABEL[category]} (${inc.ref})`;
            i.openIncidentId = inc.id;
        });
        return inc;
    };
    const dmg = openSample("DAMAGE", [damaged.its[0]], "Water stain along the bottom of the suitcase found during the weekly walk-round. Roof leak above Rack 2.", 2, "st-yaw", "INVESTIGATING");
    dmg.actions.push({ at: NOW - DAY_MS, byName: "Kofi Mensah", note: "Facilities asked to fix the roof. Student to be called." });
    openSample("MISSING", [missing.its[0]], "Not on its shelf during the stock count. Last scanned when put away.", 1, "st-yaw");
    held.its[0].status = "ON_HOLD";
    held.its[0].holdReason = "Student reported their ID card stolen; confirm identity in person";
    event(held.its[0], "STATUS_CHANGED", staffBy("user-2"), { fromStatus: "IN_STORAGE", toStatus: "ON_HOLD", note: held.its[0].holdReason }, NOW - 3 * DAY_MS);
    S.overrides.push({
        id: oid("ov"), kind: "LIFT_HOLD", status: "PENDING", bookingId: held.b.id, bookingRef: held.b.ref, itemIds: [held.its[0].id],
        reason: "Student came in with a police report and passport; identity confirmed by phone with the hall office.", requestedByName: "Yaw Mensah", requestedAt: NOW - 2 * 3600e3,
    });
    [["Abena Owusu", "SIGN_IN"], ["Yaw Mensah", "SIGN_IN"], ["Efua Sarpong", "EXPORT", "custody report"], ["Kofi Mensah", "ITEM_STATUS", "On hold"]].forEach(([n, a, d], i) =>
        S.audit.push({ id: oid("au"), at: NOW - (i + 1) * 5 * 3600e3, actorName: n, action: a, target: null, detail: d ?? null, ip: "102.176.0.12" }));

    // ── Shapes out ──────────────────────────────────────────────
    const customerOut = (c: Customer, who: Who): Customer => (who.canSeeContacts ? c : { ...c, phone: maskPhone(c.phone), email: c.email ? "•••" : null, studentId: c.studentId ? `•••${c.studentId.slice(-3)}` : null });
    const itemOut = (i: Item): Item => ({ ...i, locationPath: pathOf(i.locationId) || null });
    const bookingOut = (b: BookingRow, who: Who, now = Date.now()): Booking => {
        const items = S.items.filter((i) => i.bookingId === b.id);
        const policy = S.policies[b.facilityId];
        const heldCount = items.filter((i) => HELD.includes(i.status)).length;
        const lateFee = heldCount ? lateFeeOf(b.dueAt, now, policy, heldCount) : 0;
        return {
            id: b.id, ref: b.ref, facilityId: b.facilityId, customer: customerOut(S.customers.find((c) => c.id === b.customerId)!, who),
            status: bookingStatusOf(items, b.cancelled), itemCount: items.length, heldCount, releasedCount: items.filter((i) => i.status === "RELEASED").length,
            startAt: b.startAt, dueAt: b.dueAt, createdAt: b.createdAt, createdByName: b.createdByName, consent: b.consent,
            feesDue: b.baseFee + lateFee, paid: amountPaid(S.payments[b.id] ?? []), lateFee, notes: b.notes ?? null, receiptToken: b.receiptToken,
        };
    };
    const detailOut = (b: BookingRow, who: Who): BookingDetail => ({
        ...bookingOut(b, who),
        items: S.items.filter((i) => i.bookingId === b.id).map(itemOut),
        events: S.events.filter((e) => e.bookingId === b.id).sort((x, y) => y.at - x.at),
        authorisations: S.auths.filter((a) => a.bookingId === b.id).map((a) => (who.canSeeContacts ? a : { ...a, phone: maskPhone(a.phone) })),
        payments: S.payments[b.id] ?? [],
        incidents: S.incidents.filter((x) => x.bookingId === b.id),
        receipts: S.receipts.filter((r) => r.bookingId === b.id),
    });
    const findBooking = (id: string) => S.bookings.find((b) => b.id === id) ?? fail(404, "That booking doesn't exist.");
    const findItem = (id: string) => S.items.find((i) => i.id === id) ?? fail(404, "That item doesn't exist.");
    const bookingOk = (who: Who, b: BookingRow) => facilityOk(who, b.facilityId);
    const paging = <T,>(list: T[], params: URLSearchParams, size = 25) => {
        const page = Math.max(0, Number(params.get("page") ?? 0));
        return { items: list.slice(page * size, page * size + size), total: list.length };
    };

    // ── Me and dashboard ────────────────────────────────────────
    on("get", new RegExp(`${BASE}/me$`), ({ config }) => {
        const who = whoFrom(config);
        const storageOnly = ["st-ama", "st-yaw", "st-efua", "st-kwesi"].includes(who.id);
        return {
            userId: who.id, name: who.name, roles: who.roles, canSeeContacts: who.canSeeContacts,
            facilities: S.facilities.filter((f) => who.facilityIds.includes(f.id) && f.active),
            org: storageOnly ? { id: "org-campus", name: "Campus Store Ltd", products: ["STORAGE"] } : { id: "company-demo", name: "M&M Demo", products: ["PARCEL", "STORAGE"] },
        };
    });

    on("get", new RegExp(`${BASE}/dashboard$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        const now = Date.now();
        const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
        const items = S.items.filter((i) => fids.includes(i.facilityId));
        const bookings = S.bookings.filter((b) => fids.includes(b.facilityId)).map((b) => bookingOut(b, who, now)).filter((b) => b.status === "ACTIVE" || b.status === "PART_RELEASED");
        const due = (b: Booking) => dueStateOf(b.dueAt, now, S.policies[b.facilityId]);
        const evToday = S.events.filter((e) => e.at >= startToday.getTime() && items.some((i) => i.id === e.itemId));
        const incomplete = items.filter((i) => HELD.includes(i.status)).map((i) => {
            const missing: string[] = [];
            if (!i.locationId && !["MISSING"].includes(i.status)) missing.push("location");
            if (!i.photos.some((p) => p.kind === "OVERALL")) missing.push("photo");
            if (S.policies[i.facilityId].sealRequired && !i.sealNumber) missing.push("seal number");
            if (!i.labelPrintedAt) missing.push("label");
            return { itemId: i.id, ref: i.ref, bookingRef: i.bookingRef, missing };
        }).filter((x) => x.missing.length);
        const shelves = S.locations.filter((l) => fids.includes(l.facilityId) && isStorable(l));
        return {
            kpis: {
                held: items.filter((i) => HELD.includes(i.status)).length,
                receivedToday: evToday.filter((e) => e.type === "RECEIVED").length,
                releasedToday: evToday.filter((e) => e.type === "RELEASED").length,
                readyForCollection: items.filter((i) => i.status === "READY_FOR_COLLECTION").length,
                dueSoon: bookings.filter((b) => ["DUE_SOON", "DUE"].includes(due(b))).length,
                overdue: bookings.filter((b) => due(b) === "OVERDUE").length,
                uncollected: bookings.filter((b) => due(b) === "ABANDONED").length,
                onHold: items.filter((i) => i.status === "ON_HOLD").length,
                missing: items.filter((i) => i.status === "MISSING").length,
                damaged: items.filter((i) => i.status === "DAMAGED_REVIEW").length,
                incompleteIntake: incomplete.length,
                openExceptions: S.incidents.filter((x) => fids.includes(x.facilityId) && (x.status === "OPEN" || x.status === "INVESTIGATING")).length,
                pendingOverrides: S.overrides.filter((o) => o.status === "PENDING").length,
                capacity: shelves.reduce((s, l) => s + (l.capacity ?? 0), 0) || null,
            },
            byLocation: shelves.map((l) => ({ locationId: l.id, path: pathOf(l.id), items: itemsAt(l.id), capacity: l.capacity })),
            recentMovements: S.events.filter((e) => ["RECEIVED", "PLACED", "MOVED", "RELEASED", "RELEASE_REVERSED"].includes(e.type) && items.some((i) => i.id === e.itemId))
                .sort((a, b) => b.at - a.at).slice(0, 15).map((e) => ({ ...e, itemRef: S.items.find((i) => i.id === e.itemId)!.ref })),
            dueBookings: bookings.filter((b) => due(b) !== "OK").sort((a, b) => a.dueAt - b.dueAt).slice(0, 12),
            incomplete,
        };
    });

    // ── Lookup ─────────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/lookup$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        const raw = params.get("q") ?? "";
        if (raw.trim().length < 3) fail(400, "Type at least 3 characters.", { q: "Type at least 3 characters." });
        const s = parseScan(raw);
        const bookingsFor = (ids: string[]) => S.bookings.filter((b) => ids.includes(b.id) && fids.includes(b.facilityId)).map((b) => bookingOut(b, who));
        const itemByToken = S.items.find((i) => (s.kind === "TOKEN" && i.qrToken === s.value) || (s.kind === "ITEM_REF" && i.ref === s.value));
        if (itemByToken) {
            if (!fids.includes(itemByToken.facilityId)) fail(403, "That item belongs to a facility you don't work at.");
            audit(who, "LOOKUP", itemByToken.ref);
            return { match: "ITEM", item: itemOut(itemByToken), bookings: bookingsFor([itemByToken.bookingId]) };
        }
        const location = S.locations.find((l) => (s.kind === "TOKEN" && l.qrToken === s.value) || l.code.toUpperCase() === raw.trim().toUpperCase());
        if (location && fids.includes(location.facilityId)) return { match: "LOCATION", location: { ...location, itemCount: itemsAt(location.id) }, bookings: [] };
        if (s.kind === "BOOKING_REF") return { match: "BOOKING", bookings: bookingsFor(S.bookings.filter((b) => b.ref === s.value).map((b) => b.id)) };
        if (s.kind === "PHONE") {
            const cs = S.customers.filter((c) => c.phone === s.value).map((c) => c.id);
            audit(who, "LOOKUP_PHONE", maskPhone(s.value));
            return { match: cs.length ? "CUSTOMER" : "NONE", bookings: bookingsFor(S.bookings.filter((b) => cs.includes(b.customerId)).map((b) => b.id)) };
        }
        const q = s.value.toLowerCase();
        const cs = S.customers.filter((c) => c.studentId === s.value || c.fullName.toLowerCase().includes(q)).map((c) => c.id);
        const ids = S.bookings.filter((b) => cs.includes(b.customerId) || b.ref.toLowerCase().includes(q)).map((b) => b.id);
        return { match: ids.length ? "CUSTOMER" : "NONE", bookings: bookingsFor(ids) };
    });

    on("get", new RegExp(`${BASE}/customers$`), ({ params, config }) => {
        const who = whoFrom(config);
        need(who, "intake", "look up students");
        const q = (params.get("q") ?? "").trim();
        const phone = normPhone(q);
        if (!phone && q.length < 5) return [];
        return S.customers.filter((c) => (phone && c.phone === phone) || (c.studentId && c.studentId === q)).slice(0, 5).map((c) => customerOut(c, who));
    });

    /** The real backend takes customer `name`/`hall` and release `collectorType`; map them to the names used here. */
    const fromWire = (body: any) => {
        if (!body || typeof body !== "object") return body;
        const out = { ...body };
        if (body.customer) out.customer = { ...body.customer, fullName: body.customer.fullName ?? body.customer.name, hostelOrRoom: body.customer.hostelOrRoom ?? body.customer.hall };
        if (body.collectorType && !body.collector) out.collector = body.collectorType;
        return out;
    };

    // ── Photos ──────────────────────────────────────────────────
    on("post", new RegExp(`${BASE}/photos$`), ({ body, config }) => {
        const who = whoFrom(config);
        const file = body instanceof FormData ? body.get("file") : null;
        // Like Spring's @RequestParam: a kind in both the query and the form is read as "A,B" and rejected.
        const kinds = [config.params?.kind, body instanceof FormData ? body.get("kind") : null].filter((k) => k != null).map(String);
        const kind = (kinds.length ? kinds.join(",") : "OVERALL") as PhotoKind;
        if (!["OVERALL", "DETAIL", "DAMAGE", "SEAL", "LABEL", "EVIDENCE", "OTHER"].includes(kind)) fail(400, "Choose what the photo shows.");
        if (!(file instanceof Blob)) fail(400, "No photo was sent.");
        if ((file as Blob).size > 8 * 1024 * 1024) fail(400, "Photos must be under 8 MB.");
        if (!/^image\//.test((file as Blob).type)) fail(400, "That isn't a photo.");
        const photoId = oid("ph");
        const url = URL.createObjectURL(file as Blob);
        S.photos[photoId] = { url, kind, takenAt: Date.now(), takenByName: who.name };
        return { photoId, kind, takenAt: Date.now(), takenByName: who.name, url };
    });
    on("get", new RegExp(`${BASE}/photos/([^/]+)/link$`), ({ match, config }) => {
        whoFrom(config);
        const p = S.photos[match[1]] ?? fail(404, "Photo not found.");
        return { url: p!.url, expiresAt: Date.now() + 5 * 60e3 };
    });
    const photoRefs = (ids: string[], who: Who): PhotoRef[] => ids.map((id) => {
        const p = S.photos[id];
        if (!p) fail(400, "A photo didn't finish uploading. Take it again.", { photos: "A photo didn't finish uploading. Take it again." });
        return { photoId: id, kind: p!.kind, takenAt: p!.takenAt, takenByName: p!.takenByName ?? who.name };
    });

    // ── Bookings ────────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/bookings$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        const now = Date.now();
        const status = params.get("status");
        const dueF = params.get("due");
        const q = (params.get("q") ?? "").trim().toLowerCase();
        const list = S.bookings.filter((b) => fids.includes(b.facilityId)).map((b) => bookingOut(b, who, now)).filter((b) => {
            if (status === "OPEN" ? !["DRAFT", "ACTIVE", "PART_RELEASED"].includes(b.status) : status && b.status !== status) return false;
            const d = dueStateOf(b.dueAt, now, S.policies[b.facilityId]);
            if (b.status === "CLOSED" || b.status === "CANCELLED") { if (dueF) return false; }
            else if (dueF === "soon" && !["DUE_SOON", "DUE"].includes(d)) return false;
            else if (dueF === "overdue" && d !== "OVERDUE") return false;
            else if (dueF === "abandoned" && d !== "ABANDONED") return false;
            if (q) {
                const raw = S.bookings.find((x) => x.id === b.id)!;
                const c = S.customers.find((x) => x.id === raw.customerId)!;
                if (![b.ref, c.fullName, c.phone, c.studentId ?? ""].some((v) => v.toLowerCase().includes(q))) return false;
            }
            return true;
        }).sort((a, b) => (dueF ? a.dueAt - b.dueAt : b.createdAt - a.createdAt));
        return paging(list, params);
    });
    on("get", new RegExp(`${BASE}/bookings/([^/]+)$`), ({ match, config }) => {
        const who = whoFrom(config);
        const b = findBooking(match[1]);
        bookingOk(who, b);
        audit(who, "VIEW_BOOKING", b.ref);
        return detailOut(b, who);
    });

    const replays = new Map<string, string>();
    on("post", new RegExp(`${BASE}/bookings$`), ({ body, config }) => {
        body = fromWire(body);
        const who = whoFrom(config);
        need(who, "intake", "register items");
        if (body?.idempotencyKey && replays.has(body.idempotencyKey)) return detailOut(findBooking(replays.get(body.idempotencyKey)!), who);
        const fid = String(body?.facilityId ?? "");
        const f = S.facilities.find((x) => x.id === fid) ?? fail(400, "Choose a facility.", { facilityId: "Choose a facility." });
        facilityOk(who, f!.id);
        const policy = S.policies[f!.id];
        const e: Record<string, string> = {};
        Object.entries(customerProblems(body.customer ?? {})).forEach(([k, v]) => { e[`customer.${k}`] = v; });
        const items: any[] = Array.isArray(body.items) ? body.items : [];
        if (!items.length) e.items = "Add at least one item.";
        if (items.length > 30) e.items = "At most 30 items in one booking.";
        items.forEach((it, idx) => {
            const draft = { key: String(idx), category: it.category, description: it.description ?? "", size: it.size, sealNumber: it.sealNumber, condition: it.condition ?? { grade: "GOOD", flags: [], padlocked: false }, photos: photoRefs(it.photoIds ?? [], who) };
            Object.entries(itemProblems(draft as any, policy)).forEach(([k, v]) => { e[`items.${idx}.${k}`] = v; });
            if (it.locationId) {
                const l = S.locations.find((x) => x.id === it.locationId && x.facilityId === f!.id);
                const p = moveProblems({ status: "RECEIVED", locationId: null }, l, l ? itemsAt(l.id) + items.slice(0, idx).filter((x) => x.locationId === l.id).length : 0);
                if (p) e[`items.${idx}.locationId`] = p;
            }
        });
        duplicateSeals(items).forEach((s) => { e.items = `Seal ${s} is used on more than one item.`; });
        const sealTaken = items.map((i) => (i.sealNumber ?? "").trim().toUpperCase()).filter(Boolean).find((s) => S.items.some((x) => HELD.includes(x.status) && (x.sealNumber ?? "").toUpperCase() === s));
        if (sealTaken) e.items = `Seal ${sealTaken} is already on an item in storage.`;
        if (body.consent?.termsVersion !== policy.termsVersion) e["consent.termsVersion"] = `The terms changed to ${policy.termsVersion}. Show the student the new terms.`;
        Object.entries(consentProblems(body.consent ?? {}, body.customer?.fullName ?? "")).forEach(([k, v]) => { e[`consent.${k}`] = v; });
        const dueAt = Number(body.dueAt);
        if (!(dueAt > Date.now() + 3600e3)) e.dueAt = "The collection date must be in the future.";
        else if (dueAt > Date.now() + 400 * DAY_MS) e.dueAt = "At most 400 days.";
        fields(e);
        const phone = normPhone(body.customer.phone)!;
        let cust = (body.customerId && S.customers.find((c) => c.id === body.customerId)) || S.customers.find((c) => c.phone === phone);
        if (!cust) {
            cust = { id: oid("cu"), fullName: body.customer.fullName.trim(), phone, email: body.customer.email || null, studentId: body.customer.studentId || null, institution: body.customer.institution || f!.institution, hostelOrRoom: body.customer.hostelOrRoom || null, phoneVerifiedAt: null, createdAt: Date.now() };
            S.customers.push(cust);
        } else {
            // A returning student: update what they told us this time.
            Object.assign(cust, { fullName: body.customer.fullName.trim(), email: body.customer.email || cust.email, studentId: body.customer.studentId || cust.studentId, hostelOrRoom: body.customer.hostelOrRoom || cust.hostelOrRoom });
        }
        const no = ++bookingNo;
        const now = Date.now();
        const b: BookingRow = {
            id: oid("bk"), ref: `SH-${new Date().getFullYear()}-${String(no).padStart(5, "0")}`, facilityId: f!.id, customerId: cust.id, startAt: now, dueAt, createdAt: now,
            createdByName: who.name, consent: { ...body.consent, acceptedAt: body.consent.acceptedAt ?? now }, baseFee: baseFeeOf(items, policy), notes: body.notes || null,
            receiptToken: token("rc"), cancelled: false, idempotencyKey: body.idempotencyKey,
        };
        S.bookings.push(b);
        items.forEach((it, idx) => {
            const item: Item = {
                id: oid("it"), ref: `SH-${f!.code}01-${String(no).padStart(6, "0")}-${String(idx + 1).padStart(2, "0")}`, bookingId: b.id, bookingRef: b.ref, facilityId: f!.id, customerName: cust!.fullName,
                category: it.category, description: it.description.trim(), size: it.size, colour: it.colour || null, brand: it.brand || null, sealNumber: (it.sealNumber ?? "").trim().toUpperCase() || null,
                condition: it.condition, photos: photoRefs(it.photoIds, who), status: "RECEIVED", locationId: null, qrToken: token("sq"),
                receivedAt: now, receivedById: who.id, receivedByName: who.name, dueAt,
            };
            S.items.push(item);
            event(item, "BOOKED", who, {}, now);
            event(item, "RECEIVED", who, { toStatus: "RECEIVED", note: `Condition: ${it.condition.grade.toLowerCase()}${it.condition.flags.length ? ` (${it.condition.flags.join(", ").toLowerCase()})` : ""}` }, now);
            if (it.locationId) {
                item.locationId = it.locationId;
                item.status = "IN_STORAGE";
                event(item, "PLACED", who, { toLocationId: it.locationId, fromStatus: "RECEIVED", toStatus: "IN_STORAGE" }, now);
            }
        });
        S.payments[b.id] = [];
        if (body.payment?.amount > 0) S.payments[b.id].push({ id: oid("py"), amount: Number(body.payment.amount), method: body.payment.method, reference: body.payment.reference || null, at: now, byName: who.name });
        S.receipts.push({ id: oid("rc"), bookingId: b.id, kind: "INTAKE", bookingRef: b.ref, at: now, itemRefs: S.items.filter((i) => i.bookingId === b.id).map((i) => i.ref), byName: who.name, sentTo: policy.notifyOnIntake ? maskPhone(phone) : null });
        if (body.idempotencyKey) replays.set(body.idempotencyKey, b.id);
        audit(who, "BOOKING_CREATED", b.ref, `${items.length} item(s)`);
        return detailOut(b, who);
    });
    on("put", new RegExp(`${BASE}/bookings/([^/]+)$`), ({ match, body, config }) => {
        body = fromWire(body);
        const who = whoFrom(config);
        need(who, "intake", "change bookings");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        if (body.dueAt !== undefined) {
            if (!(Number(body.dueAt) > b.startAt)) fail(400, "Check the highlighted fields", { dueAt: "The collection date must be after the booking started." });
            if (Number(body.dueAt) < b.dueAt && !who.supervisor) fail(403, "Only a supervisor can bring a collection date forward.");
            b.dueAt = Number(body.dueAt);
            S.items.filter((i) => i.bookingId === b.id).forEach((i) => { i.dueAt = b.dueAt; });
        }
        if (body.notes !== undefined) b.notes = body.notes;
        if (body.customer) {
            const c = S.customers.find((x) => x.id === b.customerId)!;
            if (body.customer.phone && normPhone(body.customer.phone) !== c.phone) {
                if (!who.supervisor) fail(403, "Only a supervisor can change the student's phone number: collection codes go to it.");
                const p = normPhone(body.customer.phone) ?? fail(400, "Check the highlighted fields", { "customer.phone": "Enter a valid Ghana phone number." });
                c.phone = p!;
                c.phoneVerifiedAt = null;
            }
            if (body.customer.email !== undefined) c.email = body.customer.email || null;
            if (body.customer.hostelOrRoom !== undefined) c.hostelOrRoom = body.customer.hostelOrRoom || null;
        }
        audit(who, "BOOKING_UPDATED", b.ref);
        return detailOut(b, who);
    });
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/cancel$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "intake", "cancel bookings");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        if ((body?.reason ?? "").trim().length < 5) fail(400, "Check the highlighted fields", { reason: "Say why the booking is cancelled." });
        const items = S.items.filter((i) => i.bookingId === b.id);
        if (items.some((i) => i.status !== "EXPECTED" && i.status !== "DECLINED")) fail(409, "Items from this booking are in storage. Release or decline them instead of cancelling.");
        b.cancelled = true;
        items.forEach((i) => setStatus(i, "DECLINED", who, "STATUS_CHANGED", `Booking cancelled: ${body.reason}`));
        audit(who, "BOOKING_CANCELLED", b.ref, body.reason);
        return detailOut(b, who);
    });
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/receipt/send$`), ({ match, config }) => {
        const who = whoFrom(config);
        const b = findBooking(match[1]);
        bookingOk(who, b);
        audit(who, "RECEIPT_SENT", b.ref);
        return { sentTo: maskPhone(S.customers.find((c) => c.id === b.customerId)!.phone) };
    });
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/payments$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "payments", "record payments");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        const amount = Number(body?.amount);
        const e: Record<string, string> = {};
        if (!(amount > 0) || amount > 100000) e.amount = "Enter an amount above 0.";
        if (!["CASH", "MOMO", "CARD", "WAIVER", "REFUND"].includes(body?.method)) e.method = "Choose how it was paid.";
        if (body?.method === "MOMO" && !(body.reference ?? "").trim()) e.reference = "Enter the MoMo transaction ID.";
        fields(e);
        if ((body.method === "WAIVER" || body.method === "REFUND") && !who.supervisor) fail(403, "Only a supervisor can waive or refund fees.");
        if ((body.method === "WAIVER" || body.method === "REFUND") && (body.note ?? "").trim().length < 10) fail(400, "Check the highlighted fields", { note: "Give a reason (it goes in the audit log)." });
        const p: Payment = { id: oid("py"), amount, method: body.method, reference: body.reference || null, note: body.note || null, at: Date.now(), byName: who.name };
        (S.payments[b.id] ??= []).push(p);
        audit(who, "PAYMENT", b.ref, `${body.method} GHS ${amount.toFixed(2)}`);
        return p;
    });

    // ── Items ───────────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/items$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        const status = params.get("status");
        const lid = params.get("locationId");
        const q = (params.get("q") ?? "").toLowerCase();
        const incomplete = params.get("incomplete") === "true";
        const within = lid ? new Set([lid, ...descendants(lid)]) : null;
        const list = S.items.filter((i) => fids.includes(i.facilityId) && (!status || i.status === status) && (!within || (i.locationId && within.has(i.locationId)))
            && (!q || `${i.ref} ${i.bookingRef} ${i.description} ${i.customerName} ${i.sealNumber ?? ""}`.toLowerCase().includes(q))
            && (!incomplete || (HELD.includes(i.status) && (!i.locationId || !i.photos.length || !i.labelPrintedAt))))
            .sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0)).map(itemOut);
        return paging(list, params, Math.min(5000, Number(params.get("size") ?? 50)));
    });
    const descendants = (lid: string): string[] => S.locations.filter((l) => l.parentId === lid).flatMap((l) => [l.id, ...descendants(l.id)]);
    on("get", new RegExp(`${BASE}/items/([^/]+)$`), ({ match, config }) => {
        const who = whoFrom(config);
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        return { ...itemOut(i), events: S.events.filter((e) => e.itemId === i.id).sort((a, b) => b.at - a.at) };
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/receive$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "intake", "receive items");
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        if (i.status !== "EXPECTED") fail(409, "This item has already been received.");
        const photos = photoRefs(body?.photoIds ?? [], who);
        const e = itemProblems({ ...i, key: i.id, photos, condition: body.condition, sealNumber: body.sealNumber } as any, S.policies[i.facilityId]);
        fields(e);
        Object.assign(i, { photos, condition: body.condition, sealNumber: body.sealNumber || i.sealNumber, receivedAt: Date.now(), receivedById: who.id, receivedByName: who.name });
        setStatus(i, "RECEIVED", who, "RECEIVED");
        audit(who, "ITEM_RECEIVED", i.ref);
        return itemOut(i);
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/move$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "move", "move items");
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        const dest = S.locations.find((l) => l.id === body?.toLocationId && l.facilityId === i.facilityId);
        const scanned = String(body?.scannedCode ?? "").trim();
        if (scanned && dest && parseScan(scanned).value !== dest.qrToken && scanned.toUpperCase() !== dest.code.toUpperCase())
            fail(400, "The scanned location doesn't match the one chosen.", { toLocationId: "The scanned location doesn't match the one chosen." });
        const p = moveProblems(i, dest, dest ? itemsAt(dest.id) : 0);
        if (p) fail(400, p, { toLocationId: p });
        const from = i.locationId;
        i.locationId = dest!.id;
        const was = i.status;
        if (i.status === "RECEIVED" || i.status === "MOVEMENT_PENDING") i.status = "IN_STORAGE";
        event(i, from ? "MOVED" : "PLACED", who, { fromLocationId: from, toLocationId: dest!.id, fromStatus: was, toStatus: i.status, note: body.note || null });
        return itemOut(i);
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/status$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "setStatus", "change an item's status");
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        const to = body?.status as ItemStatus;
        if (!canSetStatus(i.status, to)) fail(409, `A ${i.status.toLowerCase().replace(/_/g, " ")} item can't be set to ${String(to).toLowerCase().replace(/_/g, " ")} here.`);
        if (i.openIncidentId) fail(409, "This item has an open exception. Resolve the exception instead.");
        if ((body.reason ?? "").trim().length < 5) fail(400, "Check the highlighted fields", { reason: "Give a reason." });
        if (statusChangeNeedsSupervisor(i.status, to) && !who.supervisor) {
            const ov = S.overrides.find((o) => o.id === body.overrideId && o.status === "APPROVED" && o.kind === "LIFT_HOLD" && o.itemIds.includes(i.id));
            if (!ov) fail(403, "A supervisor must approve lifting this hold. Ask for approval first.");
            ov!.status = "USED";
        }
        i.holdReason = to === "ON_HOLD" ? body.reason : null;
        setStatus(i, to, who, "STATUS_CHANGED", body.reason);
        audit(who, "ITEM_STATUS", i.ref, `${to}: ${body.reason}`);
        return itemOut(i);
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/photos$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        const [ref] = photoRefs([body?.photoId], who);
        i.photos.push(ref);
        event(i, "PHOTO_ADDED", who, { note: ref.kind.toLowerCase() });
        return itemOut(i);
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/corrections$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        if (!who.supervisor) fail(403, "Only a supervisor can correct the custody record.");
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        const orig = S.events.find((e) => e.id === body?.eventId && e.itemId === i.id) ?? fail(404, "That event isn't on this item.");
        if ((body.note ?? "").trim().length < 10) fail(400, "Check the highlighted fields", { note: "Explain the correction (at least 10 characters)." });
        let toLoc: string | null | undefined;
        if (body.locationId) {
            const l = S.locations.find((x) => x.id === body.locationId && x.facilityId === i.facilityId);
            if (!l || !isStorable(l)) fail(400, "Check the highlighted fields", { locationId: "Choose a shelf or bay in this facility." });
            toLoc = l!.id;
        }
        const ev = event(i, "CORRECTION", who, { correctsEventId: orig!.id, note: body.note, fromLocationId: toLoc ? i.locationId : null, toLocationId: toLoc ?? null });
        if (toLoc) i.locationId = toLoc;
        audit(who, "CUSTODY_CORRECTION", i.ref, body.note);
        return ev;
    });
    on("post", new RegExp(`${BASE}/labels/printed$`), ({ body, config }) => {
        const who = whoFrom(config);
        const ids: string[] = body?.itemIds ?? [];
        ids.forEach((id) => { const i = S.items.find((x) => x.id === id); if (i && who.facilityIds.includes(i.facilityId)) { i.labelPrintedAt = Date.now(); event(i, "LABEL_PRINTED", who); } });
        return { count: ids.length };
    });

    // ── Collection ─────────────────────────────────────────────
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/authorisations$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "authorise", "add representatives");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        if (!S.policies[b.facilityId].allowRepresentatives) fail(409, "This facility doesn't allow representatives.");
        fields(authorisationProblems(body ?? {}, Date.now()));
        const ids: string[] = body.itemIds ?? [];
        if (ids.some((id) => !S.items.some((i) => i.id === id && i.bookingId === b.id))) fail(400, "Check the highlighted fields", { itemIds: "Those items aren't in this booking." });
        const a: Authorisation = {
            id: oid("au"), bookingId: b.id, name: body.name.trim(), phone: normPhone(body.phone)!, idType: body.idType || null, idLast4: String(body.idLast4).toUpperCase(),
            relationship: body.relationship || null, itemIds: ids, validFrom: body.validFrom, validUntil: body.validUntil, revokedAt: null, createdByName: who.name, createdAt: Date.now(), source: body.source ?? "STAFF_WITH_OWNER",
        };
        S.auths.push(a);
        audit(who, "AUTHORISATION_ADDED", b.ref, a.name);
        return a;
    });
    on("post", new RegExp(`${BASE}/authorisations/([^/]+)/revoke$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "authorise", "revoke representatives");
        const a = S.auths.find((x) => x.id === match[1]) ?? fail(404, "Authorisation not found.");
        bookingOk(who, findBooking(a!.bookingId));
        if ((body?.reason ?? "").trim().length < 5) fail(400, "Check the highlighted fields", { reason: "Say why." });
        a!.revokedAt = Date.now();
        audit(who, "AUTHORISATION_REVOKED", a!.name, body.reason);
        return a;
    });
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/release/otp$`), ({ match, config }) => {
        const who = whoFrom(config);
        need(who, "release", "release items");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        const prev = S.otps[b.id];
        if (prev && prev.expiresAt - 9 * 60e3 > Date.now()) fail(429, "A code was sent less than a minute ago. Wait before sending another.");
        S.otps[b.id] = { code: SAMPLE_OTP, expiresAt: Date.now() + 10 * 60e3, tries: 0 };
        return { sentTo: maskPhone(S.customers.find((c) => c.id === b.customerId)!.phone), expiresAt: S.otps[b.id].expiresAt };
    });
    on("post", new RegExp(`${BASE}/bookings/([^/]+)/release$`), ({ match, body, config }) => {
        body = fromWire(body);
        const who = whoFrom(config);
        need(who, "release", "release items");
        const b = findBooking(match[1]);
        bookingOk(who, b);
        const policy = S.policies[b.facilityId];
        const ids: string[] = body?.itemIds ?? [];
        const items = ids.map((id) => S.items.find((i) => i.id === id && i.bookingId === b.id) ?? fail(400, "Those items aren't in this booking."));
        const ov = body.overrideId ? S.overrides.find((o) => o.id === body.overrideId && o.kind === "RELEASE" && o.status === "APPROVED") : null;
        if (body.overrideId && !ov) fail(409, "That approval isn't valid any more. Ask the supervisor again.");
        if (ov && ids.some((id) => !ov.itemIds.includes(id))) fail(409, "The supervisor's approval doesn't cover all of these items.");
        const blocks = itemReleaseBlocks(items as any, { myUserId: who.id, policy, supervisor: who.supervisor });
        Object.entries(blocks).forEach(([id, why]) => {
            const it = items.find((i) => i!.id === id)!;
            // An approved override covers holds and checks, never a second release (FR-017).
            if (!ov || it.status === "RELEASED" || it.status === "DECLINED" || it.status === "MISSING") fail(409, `${it.ref}: ${why}`);
        });
        const bo = bookingOut(b, who);
        const auth = body.collector === "REPRESENTATIVE" ? S.auths.find((a) => a.id === body.authorisationId && a.bookingId === b.id) ?? null : null;
        const customer = S.customers.find((c) => c.id === b.customerId)!;
        const collectorName = body.collector === "REPRESENTATIVE" ? auth?.name ?? "" : customer.fullName;
        const otp = S.otps[b.id];
        if (policy.otpRequired) {
            if (!otp) fail(400, "Check the highlighted fields", { otp: "Send the code to the student's phone first." });
            if (otp!.tries >= 5) fail(429, "Too many wrong codes. Send a new code.");
            if (Date.now() > otp!.expiresAt) fail(400, "Check the highlighted fields", { otp: "The code has expired. Send a new one." });
            if (body.otp !== otp!.code) { otp!.tries++; fail(400, "Check the highlighted fields", { otp: `Wrong code. ${5 - otp!.tries} tries left.` }); }
        }
        const problems = releaseProblems({ ...body, paymentSettled: bo.paid >= bo.feesDue }, { policy, authorisation: auth, now: Date.now(), collectorName });
        delete (problems as any).otp;
        fields(problems);
        const now = Date.now();
        items.forEach((i) => {
            const from = i!.locationId;
            i!.locationId = null;
            i!.releasedAt = now;
            i!.releasedToName = collectorName;
            i!.holdReason = null;
            event(i!, "RELEASED", who, { fromLocationId: from, fromStatus: i!.status, toStatus: "RELEASED", note: `${body.collector === "REPRESENTATIVE" ? `Representative ${collectorName}` : "Owner"}${policy.otpRequired ? ", code verified" : ""}${body.idChecked ? `, ${body.idType ?? "ID"} checked` : ""}${ov ? `, supervisor approval ${ov.id}` : ""}` }, now);
            i!.status = "RELEASED";
        });
        if (ov) ov.status = "USED";
        delete S.otps[b.id];
        const receipt = { id: oid("rr"), bookingId: b.id, kind: "RELEASE" as const, bookingRef: b.ref, at: now, itemRefs: items.map((i) => i!.ref), byName: who.name, collectorName, sentTo: maskPhone(customer.phone) };
        S.receipts.push(receipt);
        audit(who, "RELEASE", b.ref, `${items.length} item(s) to ${collectorName}${ov ? " (override)" : ""}`);
        return { receipt, booking: detailOut(b, who) };
    });
    on("post", new RegExp(`${BASE}/items/([^/]+)/reverse-release$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        const i = findItem(match[1]);
        facilityOk(who, i.facilityId);
        if (i.status !== "RELEASED") fail(409, "This item hasn't been released.");
        const ov = S.overrides.find((o) => o.id === body?.overrideId && o.kind === "REVERSE_RELEASE" && o.status === "APPROVED" && o.itemIds.includes(i.id));
        if (!ov) fail(403, "A supervisor must approve reversing a release.");
        ov!.status = "USED";
        i.releasedAt = null;
        i.releasedToName = null;
        setStatus(i, "RECEIVED", who, "RELEASE_REVERSED", body.reason);
        audit(who, "RELEASE_REVERSED", i.ref, body.reason);
        return itemOut(i);
    });

    // ── Overrides ───────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/overrides$`), ({ params, config }) => {
        whoFrom(config);
        const st = params.get("status");
        return S.overrides.filter((o) => !st || o.status === st).sort((a, b) => b.requestedAt - a.requestedAt);
    });
    on("post", new RegExp(`${BASE}/overrides$`), ({ body, config }) => {
        const who = whoFrom(config);
        const p = overrideReasonProblem(body?.reason ?? "");
        if (p) fail(400, "Check the highlighted fields", { reason: p });
        if (!["RELEASE", "REVERSE_RELEASE", "LIFT_HOLD", "WAIVE_FEES", "DELETE_REQUEST"].includes(body.kind)) fail(400, "Unknown request.");
        const b = body.bookingId ? findBooking(body.bookingId) : null;
        if (b) bookingOk(who, b);
        const o: Override = {
            id: oid("ov"), kind: body.kind, status: who.supervisor ? "APPROVED" : "PENDING", bookingId: b?.id ?? null, bookingRef: b?.ref ?? null, itemIds: body.itemIds ?? [], reason: body.reason.trim(),
            requestedByName: who.name, requestedAt: Date.now(), ...(who.supervisor ? { decidedByName: who.name, decidedAt: Date.now(), decisionNote: "Approved by the supervisor who asked" } : {}),
        };
        S.overrides.unshift(o);
        audit(who, "OVERRIDE_REQUESTED", b?.ref, `${o.kind}: ${o.reason}`);
        return o;
    });
    on("post", new RegExp(`${BASE}/overrides/([^/]+)/decision$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        if (!who.supervisor) fail(403, "Only a supervisor can approve this.");
        const o = S.overrides.find((x) => x.id === match[1]) ?? fail(404, "Request not found.");
        if (o!.status !== "PENDING") fail(409, "This request was already decided.");
        if (o!.requestedByName === who.name) fail(403, "Someone else must approve your own request.");
        if (!body?.approve && (body?.note ?? "").trim().length < 5) fail(400, "Check the highlighted fields", { note: "Say why it's rejected." });
        Object.assign(o!, { status: body.approve ? "APPROVED" : "REJECTED", decidedByName: who.name, decidedAt: Date.now(), decisionNote: body.note || null });
        audit(who, body.approve ? "OVERRIDE_APPROVED" : "OVERRIDE_REJECTED", o!.bookingRef ?? undefined, o!.reason);
        return o;
    });

    // ── Exceptions ─────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/incidents$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        const st = params.get("status");
        const cat = params.get("category");
        return S.incidents.filter((x) => fids.includes(x.facilityId) && (!st || (st === "ACTIVE" ? ["OPEN", "INVESTIGATING"].includes(x.status) : x.status === st)) && (!cat || x.category === cat))
            .sort((a, b) => b.reportedAt - a.reportedAt);
    });
    on("get", new RegExp(`${BASE}/incidents/([^/]+)$`), ({ match, config }) => {
        const who = whoFrom(config);
        const x = S.incidents.find((i) => i.id === match[1]) ?? fail(404, "Exception not found.");
        facilityOk(who, x!.facilityId);
        return x;
    });
    on("post", new RegExp(`${BASE}/incidents$`), ({ body, config }) => {
        const who = whoFrom(config);
        need(who, "openException", "open exceptions");
        fields(incidentProblems(body ?? {}));
        const items = (body.itemIds as string[]).map((id) => findItem(id));
        const b = body.bookingId ? findBooking(body.bookingId) : items[0] ? findBooking(items[0].bookingId) : null;
        const fid = items[0]?.facilityId ?? b!.facilityId;
        facilityOk(who, fid);
        if (items.some((i) => i.bookingId !== (b?.id ?? i.bookingId))) fail(400, "Check the highlighted fields", { itemIds: "All items must be from the same booking." });
        if (items.some((i) => i.openIncidentId)) fail(409, `${items.find((i) => i.openIncidentId)!.ref} already has an open exception. Add to that one instead.`);
        const inc: Incident = {
            id: oid("in"), ref: `EX-${String(++incidentNo).padStart(4, "0")}`, facilityId: fid, category: body.category, severity: incidentSeverity(body.category), status: "OPEN",
            description: body.description.trim(), bookingId: b?.id ?? null, bookingRef: b?.ref ?? null, itemIds: items.map((i) => i.id), itemRefs: items.map((i) => i.ref),
            reportedAt: Date.now(), reportedByName: who.name, evidence: photoRefs(body.evidencePhotoIds ?? [], who), actions: [],
        };
        S.incidents.unshift(inc);
        items.forEach((i) => {
            const to = INCIDENT_ITEM_STATUS[inc.category as keyof typeof INCIDENT_ITEM_STATUS];
            i.openIncidentId = inc.id;
            i.holdReason = `${INCIDENT_LABEL[inc.category]} (${inc.ref})`;
            if (to && !["RELEASED", "DECLINED"].includes(i.status)) setStatus(i, to, who, "EXCEPTION_OPENED", `${INCIDENT_LABEL[inc.category]} · ${inc.ref}`);
            else event(i, "EXCEPTION_OPENED", who, { note: `${INCIDENT_LABEL[inc.category]} · ${inc.ref}` });
        });
        audit(who, "EXCEPTION_OPENED", inc.ref, inc.category);
        return inc;
    });
    on("post", new RegExp(`${BASE}/incidents/([^/]+)/actions$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "openException", "update exceptions");
        const x = S.incidents.find((i) => i.id === match[1]) ?? fail(404, "Exception not found.");
        facilityOk(who, x!.facilityId);
        if (x!.status === "RESOLVED" || x!.status === "CLOSED") fail(409, "This exception is already resolved.");
        if ((body?.note ?? "").trim().length < 3) fail(400, "Check the highlighted fields", { note: "Write what was done." });
        x!.actions.push({ at: Date.now(), byName: who.name, note: body.note.trim() });
        x!.evidence.push(...photoRefs(body.evidencePhotoIds ?? [], who));
        if (body.status === "INVESTIGATING") x!.status = "INVESTIGATING";
        return x;
    });
    on("post", new RegExp(`${BASE}/incidents/([^/]+)/close$`), ({ match, config }) => {
        const who = whoFrom(config);
        need(who, "resolveException", "close exceptions");
        const x = S.incidents.find((i) => i.id === match[1]) ?? fail(404, "Exception not found.");
        facilityOk(who, x!.facilityId);
        if (x!.status !== "RESOLVED") fail(409, "Only a resolved exception can be closed.");
        Object.assign(x!, { status: "CLOSED", closedAt: Date.now(), closedByName: who.name });
        audit(who, "EXCEPTION_CLOSED", x!.ref);
        return x;
    });
    on("post", new RegExp(`${BASE}/incidents/([^/]+)/resolve$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "resolveException", "resolve exceptions");
        const x = S.incidents.find((i) => i.id === match[1]) ?? fail(404, "Exception not found.");
        facilityOk(who, x!.facilityId);
        if (x!.status === "RESOLVED" || x!.status === "CLOSED") fail(409, "This exception is already resolved.");
        fields(resolutionProblems(body ?? {}));
        if (!RESOLUTION_ITEM_STATUSES.includes(body.itemStatus)) fail(400, "Check the highlighted fields", { itemStatus: "Choose what happens to the item." });
        const items = x!.itemIds.map((id) => findItem(id));
        const needsPlace = ["IN_STORAGE", "READY_FOR_COLLECTION"].includes(body.itemStatus);
        let place: string | null = null;
        if (needsPlace && body.locationId) {
            const l = S.locations.find((y) => y.id === body.locationId && y.facilityId === x!.facilityId);
            if (!l || !isStorable(l)) fail(400, "Check the highlighted fields", { locationId: "Choose a shelf or bay." });
            place = l!.id;
        }
        if (needsPlace && !place && items.some((i) => !i.locationId)) fail(400, "Check the highlighted fields", { locationId: "Choose where the item is now." });
        if (body.itemStatus === "RELEASED" && items.some((i) => i.status !== "RELEASED")) fail(409, "Items can only leave through the release steps. Choose another outcome.");
        items.forEach((i) => {
            i.openIncidentId = null;
            i.holdReason = null;
            if (place) { event(i, "MOVED", who, { fromLocationId: i.locationId, toLocationId: place, note: `Placed when resolving ${x!.ref}` }); i.locationId = place; }
            if (body.itemStatus === "MISSING") i.locationId = null;
            if (i.status !== body.itemStatus) setStatus(i, body.itemStatus, who, "EXCEPTION_RESOLVED", `${x!.ref}: ${body.resolution}`);
            else event(i, "EXCEPTION_RESOLVED", who, { note: `${x!.ref}: ${body.resolution}` });
        });
        Object.assign(x!, { status: "RESOLVED", resolution: body.resolution.trim(), resolvedAt: Date.now(), resolvedByName: who.name });
        audit(who, "EXCEPTION_RESOLVED", x!.ref, body.resolution);
        return x;
    });

    // ── Stock counts ───────────────────────────────────────────
    on("get", new RegExp(`${BASE}/counts$`), ({ params, config }) => {
        const who = whoFrom(config);
        const fids = scopeFacilities(who, params.get("facilityId"));
        return S.counts.filter((c) => fids.includes(c.facilityId)).sort((a, b) => b.startedAt - a.startedAt);
    });
    on("get", new RegExp(`${BASE}/counts/([^/]+)$`), ({ match, config }) => {
        const who = whoFrom(config);
        const c = S.counts.find((x) => x.id === match[1]) ?? fail(404, "Count not found.");
        facilityOk(who, c!.facilityId);
        return c;
    });
    const countLocs = (c: CountSession) => new Set(c.locationIds.flatMap((id) => [id, ...descendants(id)]));
    on("post", new RegExp(`${BASE}/counts$`), ({ body, config }) => {
        const who = whoFrom(config);
        need(who, "count", "run stock counts");
        facilityOk(who, body?.facilityId);
        const ids: string[] = body?.locationIds ?? [];
        if (!ids.length) fail(400, "Check the highlighted fields", { locationIds: "Choose what to count." });
        if (ids.some((id) => !S.locations.some((l) => l.id === id && l.facilityId === body.facilityId))) fail(400, "Those locations aren't in this facility.");
        const c: CountSession = { id: oid("ct"), facilityId: body.facilityId, locationIds: ids, locationNames: ids.map((id) => pathOf(id)), status: "OPEN", startedAt: Date.now(), startedByName: who.name, expected: 0, scanned: [] };
        const set = countLocs(c);
        c.expected = S.items.filter((i) => i.locationId && set.has(i.locationId) && HELD.includes(i.status)).length;
        S.counts.unshift(c);
        audit(who, "COUNT_STARTED", c.locationNames.join(", "));
        return c;
    });
    on("post", new RegExp(`${BASE}/counts/([^/]+)/scan$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "count", "run stock counts");
        const c = S.counts.find((x) => x.id === match[1]) ?? fail(404, "Count not found.");
        if (c!.status !== "OPEN") fail(409, "This count is finished.");
        const set = countLocs(c!);
        if (!set.has(body?.locationId)) fail(400, "Choose a location that's part of this count.", { locationId: "Choose a location in this count." });
        const s = parseScan(body?.code ?? "");
        const i = S.items.find((x) => (s.kind === "TOKEN" && x.qrToken === s.value) || x.ref === s.value);
        if (!i) fail(404, "No item has that code.");
        if (i!.facilityId !== c!.facilityId) fail(409, `${i!.ref} belongs to another facility.`);
        let note: string | null = null;
        const prev = c!.scanned.find((x) => x.itemId === i!.id);
        if (prev) note = "Already counted";
        else {
            c!.scanned.push({ itemId: i!.id, ref: i!.ref, locationId: body.locationId, at: Date.now() });
            if (!HELD.includes(i!.status)) note = `Recorded as ${i!.status.toLowerCase().replace(/_/g, " ")}`;
            else if (i!.locationId !== body.locationId) note = `Recorded at ${pathOf(i!.locationId) || "no location"}`;
        }
        return { ...c, last: { ref: i!.ref, note } };
    });
    on("post", new RegExp(`${BASE}/counts/([^/]+)/finish$`), ({ match, config }) => {
        const who = whoFrom(config);
        need(who, "count", "run stock counts");
        const c = S.counts.find((x) => x.id === match[1]) ?? fail(404, "Count not found.");
        if (c!.status !== "OPEN") fail(409, "This count is already finished.");
        const set = countLocs(c!);
        const expected = S.items.filter((i) => i.locationId && set.has(i.locationId) && HELD.includes(i.status)).map((i) => ({ itemId: i.id, ref: i.ref, locationId: i.locationId }));
        const scanned = c!.scanned.map((s) => { const i = S.items.find((x) => x.id === s.itemId)!; return { ...s, recordedLocationId: i.locationId, held: HELD.includes(i.status) }; });
        const d = countDiscrepancies(expected, scanned, [...set]);
        c!.report = {
            matched: d.matched.length,
            missing: d.missing.map((m) => ({ itemId: m.itemId, ref: m.ref, locationPath: pathOf(m.locationId) })),
            misplaced: d.misplaced.map((m) => ({ itemId: m.itemId, ref: m.ref, recordedPath: pathOf(m.recordedLocationId), foundPath: pathOf(m.locationId) })),
            unexpected: d.unexpected.map((m) => ({ itemId: m.itemId, ref: m.ref, status: S.items.find((x) => x.id === m.itemId)!.status, recordedPath: pathOf(m.recordedLocationId), foundPath: pathOf(m.locationId) })),
        };
        c!.status = "FINISHED";
        c!.finishedAt = Date.now();
        d.matched.forEach((m) => event(S.items.find((x) => x.id === m.itemId)!, "COUNTED", who, { toLocationId: m.locationId }));
        audit(who, "COUNT_FINISHED", c!.locationNames.join(", "), `${d.missing.length} missing, ${d.misplaced.length} misplaced, ${d.unexpected.length} unexpected`);
        return c;
    });

    // ── Reports, exports, audit ────────────────────────────────
    const fmt = (t?: number | null) => (t ? new Date(t).toISOString().slice(0, 16).replace("T", " ") : "");
    on("get", new RegExp(`${BASE}/reports/([a-z]+)$`), ({ match, params, config }) => {
        const who = whoFrom(config);
        need(who, "reports", "see reports");
        const fids = scopeFacilities(who, params.get("facilityId"));
        const from = Number(params.get("from") ?? 0);
        const to = Number(params.get("to") ?? Date.now());
        const inRange = (t?: number | null) => !!t && t >= from && t <= to;
        const items = S.items.filter((i) => fids.includes(i.facilityId));
        switch (match[1]) {
            case "reconciliation": {
                const rows = items.filter((i) => HELD.includes(i.status) || i.status === "MISSING").map((i) => {
                    const lastCount = S.events.filter((e) => e.itemId === i.id && e.type === "COUNTED").sort((a, b) => b.at - a.at)[0];
                    return [i.ref, i.bookingRef, i.status, pathOf(i.locationId), fmt(lastCount?.at) || "Never"];
                });
                return { columns: ["Item", "Booking", "Status", "Recorded location", "Last counted"], rows, summary: { "Items held": rows.length, "Never counted": rows.filter((r) => r[4] === "Never").length } };
            }
            case "custody": {
                const ev = S.events.filter((e) => inRange(e.at) && items.some((i) => i.id === e.itemId)).sort((a, b) => b.at - a.at);
                const by = new Map<string, number>();
                ev.forEach((e) => by.set(e.byName, (by.get(e.byName) ?? 0) + 1));
                return {
                    columns: ["Time", "Item", "Event", "From", "To", "Staff", "Note"],
                    rows: ev.map((e) => [fmt(e.at), S.items.find((i) => i.id === e.itemId)!.ref, e.type, pathOf(e.fromLocationId ?? null), pathOf(e.toLocationId ?? null), e.byName, e.note ?? ""]),
                    summary: Object.fromEntries([...by.entries()].map(([k, v]) => [k, v])),
                };
            }
            case "exceptions": {
                const list = S.incidents.filter((x) => fids.includes(x.facilityId) && inRange(x.reportedAt));
                return {
                    columns: ["Ref", "Category", "Severity", "Status", "Items", "Reported", "By", "Resolved", "Resolution"],
                    rows: list.map((x) => [x.ref, x.category, x.severity, x.status, x.itemRefs.join(" "), fmt(x.reportedAt), x.reportedByName, fmt(x.resolvedAt), x.resolution ?? ""]),
                    summary: { Opened: list.length, Resolved: list.filter((x) => x.status === "RESOLVED").length },
                };
            }
            case "occupancy": {
                const locs = S.locations.filter((l) => fids.includes(l.facilityId) && isStorable(l));
                const received = S.events.filter((e) => e.type === "RECEIVED" && inRange(e.at) && items.some((i) => i.id === e.itemId)).length;
                const released = S.events.filter((e) => e.type === "RELEASED" && inRange(e.at) && items.some((i) => i.id === e.itemId)).length;
                return {
                    columns: ["Location", "Items", "Capacity", "% full"],
                    rows: locs.map((l) => [pathOf(l.id), itemsAt(l.id), l.capacity, l.capacity ? Math.round((itemsAt(l.id) / l.capacity) * 100) : null]),
                    summary: { "Received in period": received, "Released in period": released, "Held now": items.filter((i) => HELD.includes(i.status)).length },
                };
            }
            case "revenue": {
                const rows: (string | number | null)[][] = [];
                const tot: Record<string, number> = {};
                S.bookings.filter((b) => fids.includes(b.facilityId)).forEach((b) => (S.payments[b.id] ?? []).filter((p) => inRange(p.at)).forEach((p) => {
                    rows.push([fmt(p.at), b.ref, p.method, p.method === "REFUND" ? -p.amount : p.amount, p.reference ?? "", p.byName ?? ""]);
                    tot[p.method] = (tot[p.method] ?? 0) + p.amount;
                }));
                const outstanding = S.bookings.filter((b) => fids.includes(b.facilityId)).map((b) => bookingOut(b, who)).reduce((s, b) => s + Math.max(0, b.feesDue - b.paid), 0);
                return { columns: ["Time", "Booking", "Method", "Amount (GHS)", "Reference", "Staff"], rows: rows.sort((a, b) => String(b[0]).localeCompare(String(a[0]))), summary: { ...Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, v.toFixed(2)])), Outstanding: outstanding.toFixed(2) } };
            }
            default:
                return fail(404, "Unknown report.");
        }
    });
    on("post", new RegExp(`${BASE}/exports$`), ({ body, config }) => {
        const who = whoFrom(config);
        need(who, "export", "export data");
        audit(who, "EXPORT", body?.report, `${body?.rows ?? 0} rows`);
        return { allowed: true };
    });
    on("get", new RegExp(`${BASE}/audit$`), ({ params, config }) => {
        const who = whoFrom(config);
        need(who, "audit", "see the audit log");
        const from = Number(params.get("from") ?? 0);
        const to = Number(params.get("to") ?? Date.now());
        const actor = (params.get("actor") ?? "").toLowerCase();
        const action = params.get("action");
        return paging(S.audit.filter((a) => a.at >= from && a.at <= to && (!actor || a.actorName.toLowerCase().includes(actor)) && (!action || a.action === action)), params, 50);
    });

    // ── Setup ──────────────────────────────────────────────────
    on("get", new RegExp(`${BASE}/facilities$`), ({ config }) => {
        const who = whoFrom(config);
        return S.facilities.filter((f) => who.roles.includes("ADMIN") || who.facilityIds.includes(f.id));
    });
    const facilitySave = (who: Who, body: any, id?: string) => {
        need(who, "settings", "set up facilities");
        const e: Record<string, string> = {};
        if ((body?.name ?? "").trim().length < 3) e.name = "Give the facility a name.";
        const code = String(body?.code ?? "").trim().toUpperCase();
        if (!/^[A-Z0-9]{2,6}$/.test(code)) e.code = "2–6 letters or numbers. It starts every item reference.";
        else if (S.facilities.some((f) => f.id !== id && f.code === code)) e.code = "Another facility uses this code.";
        if (!["INSTITUTION", "PROVIDER", "JOINT"].includes(body?.operatingModel)) e.operatingModel = "Choose who runs it.";
        fields(e);
        if (id) {
            const f = S.facilities.find((x) => x.id === id) ?? fail(404, "Facility not found.");
            if (f!.code !== code && S.items.some((i) => i.facilityId === id)) fail(409, "The code can't change once items are registered: it's printed on their labels.");
            Object.assign(f!, { ...body, code, id });
            audit(who, "FACILITY_UPDATED", f!.name);
            return f;
        }
        const f: Facility = { ...body, id: oid("fac"), code, timezone: body.timezone || "Africa/Accra", active: true };
        S.facilities.push(f);
        S.policies[f.id] = structuredClone(DEFAULT_POLICY);
        audit(who, "FACILITY_CREATED", f.name);
        return f;
    };
    on("post", new RegExp(`${BASE}/facilities$`), ({ body, config }) => facilitySave(whoFrom(config), body));
    on("put", new RegExp(`${BASE}/facilities/([^/]+)$`), ({ match, body, config }) => facilitySave(whoFrom(config), body, match[1]));
    on("get", new RegExp(`${BASE}/facilities/([^/]+)/policy$`), ({ match, config }) => {
        const who = whoFrom(config);
        facilityOk(who, match[1]);
        return S.policies[match[1]] ?? fail(404, "Facility not found.");
    });
    on("put", new RegExp(`${BASE}/facilities/([^/]+)/policy$`), ({ match, body, config }) => {
        const who = whoFrom(config);
        need(who, "settings", "change facility rules");
        if (!S.policies[match[1]]) fail(404, "Facility not found.");
        fields(policyProblems(body));
        const prev = S.policies[match[1]];
        if (prev.termsText !== body.termsText && prev.termsVersion === body.termsVersion) fail(400, "Check the highlighted fields", { termsVersion: "You changed the terms: give them a new version so we know who accepted which." });
        S.policies[match[1]] = { ...body };
        audit(who, "POLICY_UPDATED", S.facilities.find((f) => f.id === match[1])?.name);
        return S.policies[match[1]];
    });
    on("get", new RegExp(`${BASE}/facilities/([^/]+)/locations$`), ({ match, config }) => {
        const who = whoFrom(config);
        facilityOk(who, match[1]);
        return S.locations.filter((l) => l.facilityId === match[1]).map((l) => ({ ...l, itemCount: isStorable(l) || !l.active ? itemsAt(l.id) : [l.id, ...descendants(l.id)].reduce((s, id) => s + itemsAt(id), 0) }));
    });
    const locationSave = (who: Who, body: any, id?: string) => {
        need(who, "settings", "set up locations");
        facilityOk(who, body?.facilityId);
        const all = S.locations.filter((l) => l.facilityId === body.facilityId);
        const capacity = body.capacity === "" || body.capacity == null ? null : Number(body.capacity);
        fields(locationProblems({ ...body, capacity, id }, all));
        if (id) {
            const l = S.locations.find((x) => x.id === id) ?? fail(404, "Location not found.");
            const count = [l!.id, ...descendants(l!.id)].reduce((s, x) => s + itemsAt(x), 0);
            if (body.active === false && l!.active && count) fail(409, `Move the ${count} item(s) out before closing this location.`);
            if (capacity != null && itemsAt(l!.id) > capacity) fail(400, "Check the highlighted fields", { capacity: `It holds ${itemsAt(l!.id)} items now.` });
            if (body.parentId !== l!.parentId) fail(409, "A location can't be moved to another parent. Close it and make a new one.");
            Object.assign(l!, { name: body.name.trim(), code: body.code.trim().toUpperCase(), capacity, active: body.active ?? l!.active });
            audit(who, "LOCATION_UPDATED", l!.code);
            return l;
        }
        const l: StorageLocation = { id: oid("lc"), facilityId: body.facilityId, parentId: body.parentId ?? null, kind: body.kind, name: body.name.trim(), code: body.code.trim().toUpperCase(), qrToken: token("sl"), capacity, active: true };
        S.locations.push(l);
        audit(who, "LOCATION_CREATED", l.code);
        return l;
    };
    on("post", new RegExp(`${BASE}/locations$`), ({ body, config }) => locationSave(whoFrom(config), body));
    on("put", new RegExp(`${BASE}/locations/([^/]+)$`), ({ match, body, config }) => locationSave(whoFrom(config), body, match[1]));

    on("get", new RegExp(`${BASE}/staff$`), ({ config }) => {
        const who = whoFrom(config);
        need(who, "staff", "manage staff");
        return S.staff;
    });
    const staffSave = (who: Who, body: any, id?: string) => {
        need(who, "staff", "manage staff");
        const e: Record<string, string> = {};
        if ((body?.name ?? "").trim().length < 3) e.name = "Enter their full name.";
        const phone = normPhone(body?.phone ?? "");
        if (!phone) e.phone = "Enter a valid Ghana phone number.";
        else if (S.staff.some((s) => s.id !== id && s.phone === phone)) e.phone = "Someone already has this number.";
        const roles: StorageRole[] = body?.roles ?? [];
        if (!roles.length) e.roles = "Give them at least one role.";
        if (!roles.includes("ADMIN") && !(body?.facilityIds ?? []).length) e.facilityIds = "Choose where they work.";
        if (roles.includes("AUDITOR") && roles.some((r) => r !== "AUDITOR")) e.roles = "An auditor only reads; don't combine it with other roles.";
        fields(e);
        if (id) {
            const s = S.staff.find((x) => x.id === id) ?? fail(404, "Staff member not found.");
            if (s!.id === who.id && (!roles.includes("ADMIN") || body.active === false)) fail(409, "You can't remove your own administrator access.");
            Object.assign(s!, { name: body.name.trim(), phone, email: body.email || null, roles, facilityIds: body.facilityIds ?? [], active: body.active ?? s!.active });
            audit(who, "STAFF_UPDATED", s!.name, roles.join(", "));
            return s;
        }
        const s: StaffRow = { id: oid("st"), name: body.name.trim(), phone: phone!, email: body.email || null, roles, facilityIds: body.facilityIds ?? [], active: true, mfaEnabled: false, lastSignInAt: null, source: "STORAGE" };
        S.staff.push(s);
        audit(who, "STAFF_INVITED", s.name, roles.join(", "));
        return s;
    };
    on("post", new RegExp(`${BASE}/staff$`), ({ body, config }) => staffSave(whoFrom(config), body));
    on("put", new RegExp(`${BASE}/staff/([^/]+)$`), ({ match, body, config }) => staffSave(whoFrom(config), body, match[1]));

    // ── Student link (no login) ────────────────────────────────
    on("get", new RegExp(`${BASE}/public/receipts/([^/]+)$`), ({ match }) => {
        const b = S.bookings.find((x) => x.receiptToken === decodeURIComponent(match[1])) ?? fail(404, "This link isn't valid or has expired.");
        const f = S.facilities.find((x) => x.id === b!.facilityId)!;
        const c = S.customers.find((x) => x.id === b!.customerId)!;
        const items = S.items.filter((i) => i.bookingId === b!.id);
        const policy = S.policies[f.id];
        const out = bookingOut(b!, { id: "public", name: "", roles: [], facilityIds: [], canSeeContacts: false, supervisor: false });
        return {
            bookingRef: b!.ref, facility: { name: f.name, address: f.address, phone: f.phone, openingHours: f.openingHours }, customerFirstName: c.fullName.split(" ")[0],
            status: out.status, startAt: b!.startAt, dueAt: b!.dueAt,
            items: items.map((i) => ({ ref: i.ref, category: i.category, description: i.description, status: i.status, photoUrl: S.photos[i.photos[0]?.photoId]?.url ?? null })),
            feesDue: out.feesDue, paid: out.paid, termsVersion: b!.consent.termsVersion, acceptedAt: b!.consent.acceptedAt,
            authorisations: S.auths.filter((a) => a.bookingId === b!.id).map((a) => ({ name: a.name, validUntil: a.validUntil, revoked: !!a.revokedAt || authorisationState(a, Date.now()) === "EXPIRED" })),
            collectionNote: `Bring your student ID${policy.otpRequired ? " and the phone this link was sent to: we text you a code at the counter" : ""}. ${policy.allowRepresentatives ? "Someone else can collect for you only if you authorise them at the counter first." : "Only you can collect."}`,
        };
    });
    void BLOCKED_FOR_RELEASE;
};
