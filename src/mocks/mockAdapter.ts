/**
 * Axios adapter that answers API calls from in-memory sample data.
 * Only loaded when the app runs with VITE_USE_MOCK_API=true (see ./setup.ts).
 */
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import {
    ADDRESSES, ASSIGNMENTS, OFFICES, DEMO_ACCOUNTS, DRIVER_ASSIGNMENTS, FUEL_REQUESTS, HOME_OFFICE,
    INCOMING_TRANSFERS, OUTGOING_TRANSFERS, PARCELS, RIDERS, SHELVES, USERS, USER_ACTIONS,
    locationsWithOffices, serializeAssignment, serializeParcel, only, USER_FIELDS, riderLocationNow, riderTrackPoints, MockParcel,
    COMPANY_PRODUCTS, MODULE_GRANTS, modulesOf,
} from "./mockData";
import API_BASE_URL from "../config/api";
import { registerDriverPayments, driverCashOn } from "./driverPaymentsMock";
import { registerCustomer } from "./customerMock";
import { registerVendor } from "./vendorMock";
import { registerFleet, fleetCheckAssignable } from "./fleetMock";
import { registerPeople, peopleCheckAssignable } from "./peopleMock";
import { registerContact } from "./contactMock";
import { registerStorage } from "./storageMock";
import { registerTicketing } from "./ticketingMock";
import { DEFAULT_PRICE_TABLE, estimateRoadKm, quoteFromTable, type DeliveryPriceTable } from "../utils/deliveryPricing";
import { analyzeOffTask, checkDeliveries, normalizePoints, summarize, type DeliveryStop } from "../screens/RiderMap/trackUtils";

/** Builds a DeliveryCheckResponse (updated backend) from the sample track and assignments. */
const serverDeliveryCheck = (rider: (typeof RIDERS)[number], begin: number, end: number) => {
    const points = normalizePoints(riderTrackPoints(rider.userId, begin, end));
    const stops: DeliveryStop[] = ASSIGNMENTS
        .filter((a) => a.riderId === rider.userId)
        .flatMap((a) => a.parcels.map((p) => ({
            id: `${a.assignmentId}:${p.parcelId}`,
            parcelId: p.parcelId,
            receiverName: p.receiverName,
            locationName: p.receiverLocationName,
            lat: p.receiverLatitude,
            lng: p.receiverLongitude,
            assignedAt: a.assignedAt,
            completedAt: a.completedAt,
            status: a.status,
            assignmentId: a.assignmentId,
        })))
        .filter((st) => (st.completedAt != null ? st.completedAt >= begin && st.completedAt <= end : (st.assignedAt ?? 0) <= end && !["DELIVERED", "RETURNED"].includes(st.status)));
    const checks = points.length ? checkDeliveries(points, stops, { start: begin, end }) : stops.map((stop) => ({ kind: stop.lat == null ? "no-location" : "no-data", stop } as const));
    const summary = summarize(points);
    const off = points.length ? analyzeOffTask(points, checks, summary.stops, {}) : null;
    const RESULT = { visited: "REACHED", "not-visited": "NOT_REACHED", pending: "NOT_FINISHED", "no-location": "NO_PIN", "no-data": "NO_GPS" } as const;
    const deliveries = checks.map((c) => {
        const st = c.stop as DeliveryStop & { assignmentId?: string };
        const marked = "markedAwayM" in c ? c.markedAwayM : undefined;
        return {
            assignmentId: st.assignmentId, parcelId: st.parcelId, receiverName: st.receiverName, receiverLocationName: st.locationName,
            receiverLatitude: st.lat, receiverLongitude: st.lng, status: st.status, completedAt: st.completedAt,
            result: RESULT[c.kind],
            arrivedAt: c.kind === "visited" ? c.arrivedAt : undefined,
            leftAt: c.kind === "visited" ? c.leftAt : undefined,
            minutesThere: c.kind === "visited" ? Math.round((c.leftAt - c.arrivedAt) / 60_000) : undefined,
            closestDistanceM: "closestM" in c && c.closestM != null && Number.isFinite(c.closestM) ? Math.round(c.closestM) : undefined,
            closestAt: c.kind === "not-visited" ? c.closestAt : undefined,
            markedDistanceFromDropoffM: marked != null ? Math.round(marked) : undefined,
            markedAway: marked != null,
        };
    });
    const count = (r: string) => deliveries.filter((d) => d.result === r).length;
    return {
        riderId: rider.userId,
        riderName: rider.name,
        summary: {
            deliveries: deliveries.length, reached: count("REACHED"), notReached: count("NOT_REACHED"), notFinished: count("NOT_FINISHED"),
            noPin: count("NO_PIN"), noGps: count("NO_GPS"), markedAway: deliveries.filter((d) => d.markedAway).length,
            distanceKm: Math.round(summary.distanceKm * 10) / 10, movingMinutes: Math.round(summary.movingMs / 60_000), stoppedMinutes: Math.round(summary.stoppedMs / 60_000),
        },
        deliveries,
        offTask: off
            ? {
                judged: off.judged, reason: off.reason, directKm: off.directKm, distanceKm: summary.distanceKm,
                offRouteMinutes: Math.round(off.offRouteMs / 60_000), offRouteKm: off.offRouteKm,
                detours: off.detours.map((d) => {
                    const [fromLabel, toLabel] = d.leg.split(" → ");
                    return { start: d.start, end: d.end, fromLabel, toLabel, maxOffRouteM: Math.round(d.maxOffM), kmRidden: Math.round(d.km * 10) / 10 };
                }),
                offTaskStops: off.unexplainedStops.map((st) => ({ start: st.start, end: st.end, lat: st.lat, lng: st.lng, minutes: Math.round((st.end - st.start) / 60_000) })),
                offTaskStopMinutes: Math.round(off.unexplainedStops.reduce((t, st) => t + st.end - st.start, 0) / 60_000),
            }
            : { judged: false, reason: "No GPS points in this period." },
    };
};

type Handler = (ctx: { params: URLSearchParams; body: any; match: RegExpMatchArray; config: InternalAxiosRequestConfig }) => unknown;
interface Route { method: string; pattern: RegExp; handler: Handler; }

const routes: Route[] = [];
const on = (method: string, pattern: RegExp, handler: Handler) => routes.push({ method, pattern, handler });

// ── Helpers ─────────────────────────────────────────────────────
const page = <T,>(items: T[], params: URLSearchParams) => {
    const size = Number(params.get("size") ?? 50) || 50;
    const number = Number(params.get("page") ?? 0) || 0;
    const content = items.slice(number * size, number * size + size);
    const totalPages = Math.max(1, Math.ceil(items.length / size));
    return {
        content, totalElements: items.length, totalPages, number, size,
        first: number === 0, last: number >= totalPages - 1,
        numberOfElements: content.length, empty: content.length === 0,
    };
};

const bool = (v: string | null) => (v === null ? undefined : v === "true");
const byNewest = (a: MockParcel, b: MockParcel) => (b.createdAt ?? 0) - (a.createdAt ?? 0);
const officeIdOf = (p: MockParcel) => p.officeId as string;
const parcelPage = (items: MockParcel[], params: URLSearchParams) => page(items.map(serializeParcel), params);

const filterParcels = (params: URLSearchParams, scopeToHome: boolean) => {
    const office = params.get("officeId") || (scopeToHome ? HOME_OFFICE.id : null);
    const isDelivered = bool(params.get("isDelivered"));
    const isAssigned = bool(params.get("isParcelAssigned"));
    const isPOD = bool(params.get("isPOD"));
    const hasCalled = bool(params.get("hasCalled"));
    return PARCELS.filter((p) =>
        (!office || officeIdOf(p) === office) &&
        (isDelivered === undefined || !!p.delivered === isDelivered) &&
        (isAssigned === undefined || !!p.parcelAssigned === isAssigned) &&
        (isPOD === undefined || !!p.pod === isPOD) &&
        (hasCalled === undefined || !!p.hasCalled === hasCalled)
    ).sort(byNewest);
};

const ok = (message = "Success (mock)") => ({ message, success: true, id: `mock-${Date.now()}` });
const findParcel = (id: string) => PARCELS.find((p) => p.parcelId === id);
const homeParcels = () => PARCELS.filter((p) => officeIdOf(p) === HOME_OFFICE.id);

// ── Auth ────────────────────────────────────────────────────────
on("post", /^\/api-company\/resend-verification$/, ({ body }) => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(body?.email ?? ""))) throw { status: 400, message: "Enter a valid email address." };
    if (String(body.email).startsWith("unknown")) throw { status: 404, message: "No company is waiting for verification with that email." };
    return { message: "Verification email resent." };
});
// Company sign-up (ParcelFlow or a storage-only organisation). The company stays disabled until its email is verified.
on("post", /^\/api-company\/register$/, ({ body }) => {
    const errors: Record<string, string> = {};
    if (!String(body?.companyName ?? "").trim()) errors.companyName = "Company name is required";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(body?.workEmail ?? ""))) errors.workEmail = "Enter a valid email address";
    if (String(body?.workEmail ?? "").startsWith("taken")) errors.workEmail = "A company with this email already exists";
    if (body?.products !== undefined && (!Array.isArray(body.products) || !body.products.length || body.products.some((p: string) => !["PARCEL", "STORAGE"].includes(p)))) errors.products = "Choose ParcelFlow, Storage Hub or both";
    if (Object.keys(errors).length) { const e: any = { status: 400, message: "Validation failed" }; e.data = errors; throw e; }
    return { companyId: `company-${Date.now()}`, companyName: body.companyName, email: body.workEmail, enabled: false, products: body.products ?? ["PARCEL"], message: "Company registered. Check your email to verify your account." };
});
on("post", /^\/api-user\/login$/, ({ body }) => {
    const phone = String(body?.phoneNumber ?? "").replace(/\D/g, "").replace(/^233/, "0");
    // A company that hasn't verified its email yet (same message as the real backend).
    if (phone === "0200000009") throw { status: 403, message: "Your company is not yet activated. Please verify your company email before logging in." };
    const byEmail = Object.entries(DEMO_ACCOUNTS).find(([, a]) => a.email === body?.email);
    const [phoneNumber, acct] = DEMO_ACCOUNTS[phone] ? [phone, DEMO_ACCOUNTS[phone]] : byEmail ?? ["0200000002", DEMO_ACCOUNTS["0200000002"]];
    const user = USERS.find((u) => u.phoneNumber === phoneNumber);
    const userId = acct.role === "RIDER" ? "rider-1" : user?.userId ?? "user-2";
    // UserLoginResponse. products: the modules the company has; modules: the ones this person was given (src/utils/modules.ts).
    if (acct.storageOnly) return {
        userId: { "0200000020": "st-ama", "0200000021": "st-yaw", "0200000022": "st-efua" }[phoneNumber] ?? "st-yaw",
        token: `mock-token-${acct.tokenRole ?? acct.role.toLowerCase()}`, phoneNumber, name: acct.name, role: acct.role,
        companyId: "org-campus", companyName: "Campus Store Ltd", products: ["STORAGE"], modules: modulesOf(phoneNumber), office: null,
    };
    return {
        userId, token: `mock-token-${acct.role.toLowerCase()}`, phoneNumber, name: acct.name, role: acct.role, roles: acct.roles ?? [],
        companyId: "company-demo", companyName: "M&M Demo", products: COMPANY_PRODUCTS, modules: modulesOf(phoneNumber),
        office: {
            id: HOME_OFFICE.id, name: HOME_OFFICE.name, companyId: "company-demo", code: HOME_OFFICE.code,
            address: HOME_OFFICE.address, phoneNumber: HOME_OFFICE.phoneNumber, location: HOME_OFFICE.location,
            latitude: HOME_OFFICE.latitude, longitude: HOME_OFFICE.longitude,
            // The backend's login returns the full Office, settings included.
            pickupChargeEnabled: (HOME_OFFICE as any).pickupChargeEnabled, pickupChargeAmount: (HOME_OFFICE as any).pickupChargeAmount, driverPayPolicy: (HOME_OFFICE as any).driverPayPolicy,
            createdAt: HOME_OFFICE.createdAt, updatedAt: HOME_OFFICE.updatedAt,
        },
    };
});
on("post", /\/auth\/refresh-token$/, () => ({ token: "mock-token-refreshed" }));

// ── Offices, locations, shelves ─────────────────────────────────
// Like the real server: refused without a signed-in user (a 403 from Spring Security).
const signedIn = (config: any) => /^Bearer \S+/.test(String(config?.headers?.Authorization ?? config?.headers?.get?.("Authorization") ?? ""));
on("get", /^\/api\/offices\/locations$/, ({ config }) => {
    if (!signedIn(config)) throw { status: 403, message: "Forbidden" };
    return locationsWithOffices();
});
on("get", /^\/api\/offices\/locations?\/([^/]+)$/, ({ match }) => locationsWithOffices().find((l) => l.id === match[1]));
on("get", /^\/api-user\/shelf\/office\/([^/]+)$/, ({ match }) => SHELVES.filter((s) => s.office.id === match[1]));

// ── Frontdesk parcels ───────────────────────────────────────────
on("get", /^\/api-frontdesk\/parcels$/, ({ params }) => parcelPage(filterParcels(params, true), params));
on("get", /^\/api-frontdesk\/parcels-uncalled$/, ({ params }) => parcelPage(homeParcels().filter((p) => !p.hasCalled).sort(byNewest), params));
on("get", /^\/api-frontdesk\/parcels\/home-delivery$/, ({ params }) =>
    parcelPage(homeParcels().filter((p) => p.homeDelivery && !p.delivered && !p.parcelAssigned && !p.returned), params));
// Not in the backend spec; kept because frontdeskService.getDeliveredParcels still calls it.
on("get", /^\/api-frontdesk\/parcels\/delivered$/, ({ params }) => parcelPage(homeParcels().filter((p) => p.delivered).sort(byNewest), params));
on("get", /^\/api-frontdesk\/parcels\/transfer\/in-transit$/, ({ params }) => parcelPage(INCOMING_TRANSFERS, params));
on("get", /^\/api-frontdesk\/parcels\/transfer\/outgoing$/, ({ params }) => parcelPage(OUTGOING_TRANSFERS, params));
on("get", /^\/api-frontdesk\/riders\/office$/, () => RIDERS.map((r) => only(r, USER_FIELDS)));
on("get", /^\/api-frontdesk\/addresses$/, ({ params }) => {
    const q = params.get("name")?.toLowerCase();
    return q ? ADDRESSES.filter((a) => a.name.toLowerCase().includes(q)) : ADDRESSES;
});
on("get", /^\/api-frontdesk\/parcel-assignment$/, ({ params }) => {
    const parcelId = params.get("parcelId");
    const status = params.get("status");
    const list = ASSIGNMENTS.filter((a) =>
        (!parcelId || a.parcels.some((p) => p.parcelId === parcelId)) && (!status || a.status === status));
    return page(list.sort((a, b) => b.assignedAt - a.assignedAt).map(serializeAssignment), params);
});
on("get", /^\/api-frontdesk\/rider\/([^/]+)\/assignments$/, ({ match, params }) => {
    const payed = bool(params.get("payed"));
    return ASSIGNMENTS.filter((a) => a.riderId === match[1] && (payed === undefined || a.payed === payed)).map(serializeAssignment);
});
on("get", /^\/api-frontdesk\/driver\/([^/]+)\/parcels$/, ({ match }) => homeParcels().filter((p) => p.driverId === match[1]).map(serializeParcel));
on("get", /^\/api-frontdesk\/driver-assignments\/unpaid$/, ({ params }) => {
    const phone = params.get("driverPhoneNumber");
    return page(DRIVER_ASSIGNMENTS.filter((d) => !d.payed && (!phone || d.driverPhoneNumber === phone)), params);
});
const reconciledOn = (params: URLSearchParams) => {
    const start = Number(params.get("date")) || new Date().setHours(0, 0, 0, 0);
    const end = start + 24 * 60 * 60 * 1000;
    return page(ASSIGNMENTS.filter((a) => a.payed && (a.completedAt ?? 0) >= start && (a.completedAt ?? 0) < end).map(serializeAssignment), params);
};
on("get", /^\/api-frontdesk\/reconciliations\/by-date$/, ({ params }) => reconciledOn(params));
on("get", /^\/api-frontdesk\/fuel-requests$/, ({ params }) => page(FUEL_REQUESTS, params));
on("get", /^\/api-tracking\/([^/]+)(\/track)?$/, ({ match }) => {
    const p = findParcel(match[1]);
    if (!p) return undefined;
    return { ...serializeParcel(p), status: p.delivered ? "DELIVERED" : p.parcelAssigned ? "OUT_FOR_DELIVERY" : "AT_STATION" };
});

on("post", /^\/api-frontdesk\/parcel$/, ({ body }) => {
    const parcel: MockParcel = {
        ...body,
        parcelId: `PF${Math.floor(300000 + Math.random() * 600000)}`,
        officeId: HOME_OFFICE.id,
        createdAt: Date.now(), registeredDate: Date.now(), updatedAt: Date.now(),
        delivered: false, parcelAssigned: false, hasCalled: false,
    };
    PARCELS.unshift(parcel);
    return serializeParcel(parcel);
});
on("put", /^\/api-frontdesk\/parcel\/([^/]+)$/, ({ match, body }) => {
    const p = findParcel(match[1]);
    if (p) Object.assign(p, body, { updatedAt: Date.now() });
    return p ? serializeParcel(p) : ok();
});
on("delete", /^\/api-frontdesk\/parcel\/([^/]+)$/, ({ match }) => {
    const i = PARCELS.findIndex((p) => p.parcelId === match[1]);
    if (i >= 0) PARCELS.splice(i, 1);
    return ok("Parcel deleted");
});
// Counter pickups with payment (proposed, handoff Part L). Seeded with a few from earlier today.
const localDay = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const COUNTER_COLLECTIONS: any[] = (() => {
    const start = new Date(); start.setHours(9, 10, 0, 0);
    const methods = ["CASH", "MOMO", "CASH", "CASH", "MOMO"];
    return PARCELS.filter((p) => p.officeId === HOME_OFFICE.id && !p.pickedUp && !p.parcelAssigned && !p.homeDelivery).slice(0, 5).map((p, i) => {
        const due = (p.inboundCost || 0) + (p.storageCost || 0) + (p.pickUpCost || 0) + (p.pod ? p.itemCost || 0 : 0);
        const paid = i === 3 ? Math.max(0, due - 5) : due;
        Object.assign(p, { pickedUp: true, delivered: true });
        return {
            parcelId: p.parcelId, receiverName: p.receiverName, collectedByName: p.receiverName, collectedByPhone: p.recieverPhoneNumber,
            pickedUpAt: Math.min(Date.now() - 5 * 60_000, start.getTime() + i * 47 * 60_000),
            amountDue: due, amountPaid: paid, varianceAmount: paid - due, paymentMethod: methods[i],
            momoReference: methods[i] === "MOMO" ? `44718${25930 + i}` : undefined,
            podAmount: p.pod ? p.itemCost || 0 : 0, podPaidOut: false,
            varianceReason: paid !== due ? "Customer paid less" : undefined, varianceNote: paid !== due ? "Will bring the rest tomorrow" : undefined,
            recordedByName: "Akosua Boateng",
        };
    });
})();
const CASH_UPS: Record<string, any> = {};

on("post", /^\/api-frontdesk\/parcel\/picked-up$/, ({ body }) => {
    const p = findParcel(body?.parcelId);
    if (p) Object.assign(p, { pickedUp: true, delivered: true, updatedAt: Date.now() });
    if (p && body?.amountDue !== undefined) {
        COUNTER_COLLECTIONS.push({
            parcelId: p.parcelId, receiverName: p.receiverName,
            collectedByName: body.whoPickedUpName, collectedByPhone: body.whoPickedUpTelephoneNumber, pickedUpAt: Date.now(),
            amountDue: Number(body.amountDue) || 0, amountPaid: Number(body.amountPaid) || 0, varianceAmount: Number(body.varianceAmount) || 0,
            paymentMethod: body.paymentMethod, momoReference: body.momoReference, varianceReason: body.varianceReason, varianceNote: body.varianceNote,
            podAmount: (body.charges ?? []).find((c: any) => c.key === "pod")?.amount ?? 0, podPaidOut: false,
            recordedByName: "Kofi Mensah",
        });
    }
    return ok("Parcel marked as picked up");
});
on("get", /^\/api-frontdesk\/counter-collections$/, ({ params }) => {
    const day = params.get("date") ?? localDay(Date.now());
    return COUNTER_COLLECTIONS.filter((c) => localDay(c.pickedUpAt) === day);
});
registerDriverPayments(on, { driverAssignments: DRIVER_ASSIGNMENTS, findParcel, officeId: HOME_OFFICE.id, page });
// ── Bulk SMS (POST /api-call-center/sms), ADMIN, MANAGER and CALLCENTER only ──
// Test switches in the message: "#nocredit" → not accepted (out of credit), "#down" → 502, "#reject" → 1 rejected.
on("post", /^\/api-call-center\/sms$/, ({ body, config }) => {
    const auth = String(config?.headers?.Authorization ?? (config?.headers as any)?.get?.("Authorization") ?? "");
    const role = auth.replace(/^Bearer mock-token-/, "").toUpperCase();
    if (!["ADMIN", "MANAGER", "CALLCENTER", "CALLER"].includes(role)) throw { status: 403, message: "You don't have permission to send SMS" };
    const message = String(body?.message ?? "");
    const list: string[] = Array.isArray(body?.phoneNumbers) ? body.phoneNumbers : [];
    const errors: Record<string, string> = {};
    if (!message.trim()) errors.message = "Message is required";
    else if (message.length > 918) errors.message = "Message must be at most 918 characters";
    if (list.length < 1) errors.phoneNumbers = "Add at least one phone number";
    else if (list.length > 1000) errors.phoneNumbers = "At most 1000 phone numbers";
    if (Object.keys(errors).length) { const e: any = { status: 400, message: "Validation failed" }; e.data = errors; throw e; }
    if (message.includes("#down")) throw { status: 502, message: "The SMS service is unreachable. Try again later." };
    const invalid: string[] = [];
    const seen = new Set<string>();
    let dups = 0;
    list.forEach((raw) => {
        const d = String(raw).replace(/\D/g, "");
        const local = d.startsWith("233") ? d.slice(3) : d.startsWith("0") ? d.slice(1) : d;
        if (!/^[2-9]\d{8}$/.test(local)) { invalid.push(String(raw)); return; }
        const n = `+233${local}`;
        if (seen.has(n)) dups++; else seen.add(n);
    });
    const recipients = [...seen];
    if (message.includes("#nocredit")) return { accepted: false, recipients, invalidNumbers: invalid, duplicatesRemoved: dups, providerStatus: "error", providerCode: "2001", providerMessage: "Insufficient balance. Top up your SMS credit and try again.", totalSent: null, totalRejected: null, numbersSent: null, creditUsed: null, creditLeft: 0 };
    const rejected = message.includes("#reject") && recipients.length > 1 ? 1 : 0;
    const pages = Math.ceil(message.length / 160);
    return {
        accepted: true, recipients, invalidNumbers: invalid, duplicatesRemoved: dups,
        providerStatus: "success", providerCode: "2000", providerMessage: "Messages sent successfully",
        totalSent: recipients.length - rejected, totalRejected: rejected, numbersSent: recipients.slice(rejected),
        creditUsed: (recipients.length - rejected) * pages, creditLeft: 1500 - (recipients.length - rejected) * pages,
    };
});

// ── Admin money checks (backend: integrity, duplicates, POD payouts) ──
const ISSUES: any[] = [];
on("get", /^\/api-admin\/driver-payments\/integrity$/, () => ISSUES);
on("post", /^\/api-admin\/driver-payments\/integrity\/run$/, () => {
    ISSUES.length = 0;
    ISSUES.push({ id: "iss-1", officeId: HOME_OFFICE.id, type: "PAYOUT_TOTAL_MISMATCH", detail: "Payout DP-00412 says GHC 80.00 but its 4 fees add up to GHC 75.00", refId: "po-1", checkedAt: Date.now() });
    return ISSUES;
});
const activeDupes = () => {
    const byParcel = new Map<string, any[]>();
    ASSIGNMENTS.filter((a) => ["ASSIGNED", "ACCEPTED", "PICKED_UP"].includes(a.status)).forEach((a) =>
        a.parcels.filter((p: any) => !p.delivered).forEach((p: any) => byParcel.set(p.parcelId, [...(byParcel.get(p.parcelId) ?? []), a])));
    return [...byParcel.entries()].filter(([, l]) => l.length > 1).map(([parcelId, l]) => ({
        parcelId, receiverName: findParcel(parcelId)?.receiverName,
        assignments: [...l].sort((x, y) => y.assignedAt - x.assignedAt).map((a) => ({ assignmentId: a.assignmentId, riderId: a.riderId, riderName: RIDERS.find((r) => r.userId === a.riderId)?.name, status: a.status, assignedAt: a.assignedAt })),
    }));
};
on("get", /^\/api-admin\/assignments\/duplicates$/, () => activeDupes());
on("post", /^\/api-admin\/assignments\/duplicates\/fix$/, () => {
    const d = activeDupes();
    d.forEach((x) => x.assignments.slice(1).forEach((h: any) => {
        const a = ASSIGNMENTS.find((y) => y.assignmentId === h.assignmentId);
        if (a) a.parcels = a.parcels.filter((p: any) => p.parcelId !== x.parcelId);
    }));
    return { parcelsFixed: d.length };
});
on("post", /^\/api-admin\/pod-payouts$/, ({ body }) => {
    const ids: string[] = body?.collectionIds ?? [];
    if (!ids.length) throw { status: 400, message: "Choose at least one collection" };
    if (body.paymentMethod === "MOMO" && !body.momoReference) throw { status: 400, message: "MoMo transaction ID is required" };
    const rows = ids.map((id) => (COUNTER_COLLECTIONS as any[]).find((r: any) => (r.id ?? r.parcelId) === id));
    if (rows.some((r) => !r)) throw { status: 404, message: "Collection not found" };
    if (rows.some((r: any) => r.podPaidOut)) throw { status: 409, message: "One of these was already paid out" };
    rows.forEach((r: any) => Object.assign(r, { podPaidOut: true, podPaidAt: Date.now(), podPaymentMethod: body.paymentMethod, podPaidTo: body.paidTo }));
    return rows;
});

// Distance-based delivery pricing: one table per station (the home station has one saved).
const PRICE_TABLES: Record<string, DeliveryPriceTable> = {
    [HOME_OFFICE.id]: { ...DEFAULT_PRICE_TABLE, fragileFee: 3, zones: [{ name: "Airport Residential", lat: 5.6055, lng: -0.1780, radiusKm: 1.5, price: 25 }], version: 3, updatedAt: Date.now() - 6 * 864e5, updatedByName: "Kofi Mensah" },
};
on("get", /^\/api-frontdesk\/office\/delivery-pricing$/, () => {
    const t = PRICE_TABLES[HOME_OFFICE.id];
    if (!t) throw { status: 404, message: "No delivery prices set" };
    return t;
});
on("put", /^\/api-frontdesk\/office\/delivery-pricing$/, ({ body }) => {
    const prev = PRICE_TABLES[HOME_OFFICE.id];
    PRICE_TABLES[HOME_OFFICE.id] = { ...body, version: (prev?.version ?? 0) + 1, updatedAt: Date.now(), updatedByName: "Kofi Mensah" };
    return PRICE_TABLES[HOME_OFFICE.id];
});
// Admin: save any station's table (pricing review approval).
on("put", /^\/api-admin\/offices\/([^/]+)\/delivery-pricing$/, ({ match, body }) => {
    const id = decodeURIComponent(match[1]);
    const { note: _note, ...table } = body ?? {};
    const prev = PRICE_TABLES[id];
    PRICE_TABLES[id] = { ...table, version: (prev?.version ?? 0) + 1, updatedAt: Date.now(), updatedByName: "Abena Owusu" };
    return PRICE_TABLES[id];
});
// Pricing review: sample stats per band, set up to show each kind of proposal.
on("get", /^\/api-admin\/delivery-pricing\/review$/, ({ params }) => {
    const id = params.get("officeId") ?? HOME_OFFICE.id;
    const o = OFFICES.find((x) => x.id === id) ?? HOME_OFFICE;
    const t = PRICE_TABLES[id] ?? null;
    const sample: Record<number, [number, number, number, number, number, number, Record<string, number>, number]> = {
        // upToKm: deliveries, chargedMedian, avgKmDriven, avgMinutes, quotesShown, quotesBooked, overrideReasons, overrides
        3: [124, 15, 2.4, 18, 60, 48, { REGULAR_CUSTOMER: 4 }, 4],
        6: [96, 22, 5.1, 26, 40, 31, { HARD_TO_REACH: 26, BULKY: 6 }, 32],
        10: [61, 25, 9.4, 38, 30, 12, { PROMOTION: 3 }, 3],
        15: [34, 35, 16.5, 70, 12, 9, { HARD_TO_REACH: 5 }, 5],
    };
    // A table approved in the review is new: only a few deliveries have been priced with it so far.
    const fresh = t?.updatedByName === "Abena Owusu" && (t.updatedAt ?? 0) > Date.now() - 864e5;
    const bands = (t?.bands ?? []).map((b, i, all) => {
        const row = sample[b.upToKm] ?? [8, b.price, b.upToKm * 0.8, b.upToKm * 4, 2, 1, {}, 0];
        const [deliveries, chargedMedian, avgKmDriven, avgMinutes, quotesShown, quotesBooked, overrideReasons, overrides] = fresh
            ? [Math.round(row[0] / 20), b.price, row[2], row[3], Math.round(row[4] / 20), Math.round(row[5] / 20), {}, 0] as typeof row
            : row;
        return { key: `band:${b.upToKm}`, label: `${i === 0 ? 0 : all[i - 1].upToKm}–${b.upToKm} km`, kind: "BAND", upToKm: b.upToKm, deliveries, suggestedMedian: b.price, chargedMedian, overrides, overrideReasons, avgKmDriven, avgMinutes, quotesShown, quotesBooked };
    });
    const zones = (t?.zones ?? []).map((z) => ({ key: `zone:${z.name}`, label: z.name, kind: "ZONE", zoneName: z.name, deliveries: fresh ? 2 : 41, suggestedMedian: z.price, chargedMedian: z.price, overrides: 2, overrideReasons: { WRONG_PIN: 2 }, avgKmDriven: 6.2, avgMinutes: 30, quotesShown: 14, quotesBooked: 11 }));
    return {
        officeId: o.id, officeName: o.name, from: params.get("from"), to: params.get("to"), table: t,
        statsTableVersion: t?.version, statsSince: t?.updatedAt,
        bands: [...bands, ...zones],
        staff: t ? [
            { userId: "user-3", name: "Akosua Boateng", parcels: 142, overrides: 11, avgDifference: 3.5 },
            { userId: "user-2", name: "Kofi Mensah", parcels: 88, overrides: 7, avgDifference: 2 },
            { userId: "user-7", name: "Yaw Mensah", parcels: 126, overrides: 48, avgDifference: -4.5 },
        ] : [],
    };
});
/** Mock road distance: the real backend asks Google; here straight line × road factor. */
export const mockDeliveryQuote = (officeId: string, lat: number, lng: number, weightKg?: number, fragile?: boolean) => {
    const t = PRICE_TABLES[officeId];
    const o = OFFICES.find((x) => x.id === officeId) ?? HOME_OFFICE;
    if (!t) throw { status: 404, message: "This station has no delivery prices yet" };
    return quoteFromTable(t, estimateRoadKm({ lat: o.latitude, lng: o.longitude }, { lat, lng }), { weightKg, fragile, distanceSource: "ROAD", pin: { lat, lng } });
};
on("post", /^\/api-frontdesk\/delivery-pricing\/quote$/, ({ body }) => {
    if (!Number.isFinite(body?.latitude) || !Number.isFinite(body?.longitude)) throw { status: 400, message: "latitude and longitude are required" };
    return mockDeliveryQuote(HOME_OFFICE.id, body.latitude, body.longitude, body.weightKg, body.fragile);
});
registerVendor(on, { parcels: PARCELS, offices: OFFICES, page, serialize: serializeParcel });
registerFleet(on, { riders: RIDERS as any, offices: OFFICES as any, homeOfficeId: HOME_OFFICE.id, assignments: ASSIGNMENTS as any });
registerPeople(on, { users: USERS as any, riders: RIDERS as any, offices: OFFICES as any, homeOfficeId: HOME_OFFICE.id, assignments: ASSIGNMENTS as any, fuelRequests: FUEL_REQUESTS as any });
registerContact(on, { parcels: PARCELS, offices: OFFICES as any, homeOfficeId: HOME_OFFICE.id });
registerStorage(on);
registerTicketing(on);
registerCustomer(on, { parcels: PARCELS, offices: OFFICES, serialize: serializeParcel, quote: (officeId: string, lat: number, lng: number, kg?: number) => mockDeliveryQuote(officeId, lat, lng, kg).price });

// Everything through the drawer for a day: counter takings in, driver cash payouts and advances out.
const cashMovements = (day: string) => {
    const collections = COUNTER_COLLECTIONS.filter((c) => localDay(c.pickedUpAt) === day);
    const driver = driverCashOn(day);
    const sum = (xs: any[], f: (x: any) => number) => Math.round(xs.reduce((s, x) => s + (f(x) || 0), 0) * 100) / 100;
    const counterCash = sum(collections.filter((c) => c.paymentMethod === "CASH"), (c) => c.amountPaid);
    const momo = sum(collections.filter((c) => c.paymentMethod === "MOMO"), (c) => c.amountPaid);
    const driverCashPayouts = sum(driver.payouts, (p) => p.netAmount);
    const driverCashAdvances = sum(driver.advances, (a) => a.amount);
    return {
        date: day, officeId: HOME_OFFICE.id, closed: !!CASH_UPS[day], collections, driverCashPayouts: driver.payouts, driverCashAdvances: driver.advances,
        totals: {
            count: collections.length, due: sum(collections, (c) => c.amountDue), received: sum(collections, (c) => c.amountPaid), counterCash, momo,
            shortOver: sum(collections, (c) => c.varianceAmount), driverCashPayouts, driverCashAdvances,
            expectedCash: Math.round((counterCash - driverCashPayouts - driverCashAdvances) * 100) / 100, expectedMomo: momo,
        },
    };
};
on("get", /^\/api-frontdesk\/counter-cash-movements$/, ({ params }) => cashMovements(params.get("date") ?? localDay(Date.now())));
on("get", /^\/api-frontdesk\/counter-cashup$/, ({ params }) => {
    const rec = CASH_UPS[params.get("date") ?? ""];
    if (!rec) throw { status: 404, message: "Not closed" };
    return rec;
});
on("post", /^\/api-frontdesk\/counter-cashup$/, ({ body }) => {
    if (CASH_UPS[body?.date]) throw { status: 409, message: "This day is already closed" };
    const m = cashMovements(body.date);
    // Like the backend: expected figures are recomputed on the server.
    CASH_UPS[body.date] = {
        id: `cu-${body.date}`, officeId: HOME_OFFICE.id, date: body.date, expectedCash: m.totals.expectedCash, countedCash: Number(body.countedCash),
        cashDifference: Math.round((Number(body.countedCash) - m.totals.expectedCash) * 100) / 100, expectedMomo: m.totals.expectedMomo, note: body.note,
        collectionCount: m.totals.count, totalDue: m.totals.due, totalReceived: m.totals.received, counterCash: m.totals.counterCash,
        driverCashPayouts: m.totals.driverCashPayouts, driverCashAdvances: m.totals.driverCashAdvances, shortOver: m.totals.shortOver,
        closedAt: Date.now(), closedByName: "Kofi Mensah", adjustments: [],
    };
    return { message: "Cash-up saved" };
});
// Admin reports (handoff L4): cash-ups by station and day, POD item values still owed to senders.
on("get", /^\/api-admin\/counter-cashups$/, ({ params }) => {
    const from = params.get("from") ?? localDay(Date.now() - 29 * 86_400_000);
    const to = params.get("to") ?? localDay(Date.now());
    const days = [...new Set(COUNTER_COLLECTIONS.map((c) => localDay(c.pickedUpAt)))].filter((d) => d >= from && d <= to);
    // Sample history: a closed day for each other station so the report isn't one row.
    const extra = OFFICES.filter((o) => o.id !== HOME_OFFICE.id && (!params.get("officeId") || o.id === params.get("officeId"))).slice(0, 3).map((o, i) => {
        const day = localDay(Date.now() - (i + 1) * 86_400_000);
        const expected = [420, 310, 655][i];
        const diff = [0, -10, 5][i];
        return { officeId: o.id, officeName: o.name, date: day, closed: true, collectionCount: [9, 6, 12][i], expectedCash: expected, countedCash: expected + diff, difference: diff, expectedMomo: [80, 45, 120][i], adjustmentTotal: i === 1 ? 10 : 0, note: i === 1 ? "GHC 10 found in the drawer the next morning" : undefined, closedByName: "Station manager", closedAt: Date.now() - (i + 1) * 86_400_000 + 18 * 3_600_000 };
    }).filter((r) => r.date >= from && r.date <= to);
    const home = (!params.get("officeId") || params.get("officeId") === HOME_OFFICE.id) ? days.map((d) => {
        const m = cashMovements(d);
        const cu = CASH_UPS[d];
        return {
            officeId: HOME_OFFICE.id, officeName: HOME_OFFICE.name, date: d, closed: !!cu, collectionCount: m.totals.count, expectedCash: cu?.expectedCash ?? m.totals.expectedCash,
            countedCash: cu?.countedCash, difference: cu?.cashDifference, expectedMomo: m.totals.expectedMomo, adjustmentTotal: (cu?.adjustments ?? []).reduce((s: number, a: any) => s + a.amount, 0),
            note: cu?.note, closedByName: cu?.closedByName, closedAt: cu?.closedAt,
        };
    }) : [];
    return [...home, ...extra];
});
on("get", /^\/api-admin\/pod-payouts$/, ({ params }) =>
    COUNTER_COLLECTIONS.filter((c) => (c.podAmount ?? 0) > 0 && !c.podPaidOut && (!params.get("officeId") || params.get("officeId") === HOME_OFFICE.id))
        .map((c) => ({ ...c, officeId: HOME_OFFICE.id, businessDate: localDay(c.pickedUpAt) })));

on("post", /^\/api-frontdesk\/counter-cashup\/adjustments$/, ({ body }) => {
    const rec = CASH_UPS[body?.date];
    if (!rec) throw { status: 404, message: "That day isn't closed" };
    if (!body?.reason || !Number(body?.amount)) throw { status: 400, message: "Amount and reason are required" };
    rec.adjustments.push({ amount: Number(body.amount), reason: body.reason, at: Date.now(), byName: "Kofi Mensah" });
    return rec;
});
on("post", /^\/api-frontdesk\/assign-parcels$/, ({ body }) => {
    // Proposed (people spec): under the BLOCK training policy, riders not signed off on controlled tasks can't take parcels.
    peopleCheckAssignable(body?.riderId ?? "rider-1");
    // Proposed (fleet spec): under the BLOCK inspection policy the server refuses unready riders.
    fleetCheckAssignable(body?.riderId ?? "rider-1");
    const ids: string[] = body?.parcelIds ?? [];
    const parcels = ids.map(findParcel).filter(Boolean) as MockParcel[];
    parcels.forEach((p) => (p.parcelAssigned = true));
    // Proposed: the confirmed route plan is stored with the assignment (handoff Part F).
    ASSIGNMENTS.unshift({ assignmentId: `asg-${Date.now()}`, riderId: body?.riderId ?? "rider-1", status: "ASSIGNED", assignedAt: Date.now(), payed: false, parcels, routePlan: body?.routePlan });
    return ok(`${parcels.length} parcel(s) assigned`);
});
const markPaid: Handler = ({ body }) => {
    // Updated backend sends { items: [...] }; the current one a single object or a list.
    const items = Array.isArray(body?.items) ? body.items : Array.isArray(body) ? body : [body];
    const ids: string[] = items.map((x: any) => (typeof x === "string" ? x : x?.assignmentId));
    ASSIGNMENTS.forEach((a) => {
        const item: any = items.find((x: any) => x?.assignmentId === a.assignmentId);
        if (!ids.includes(a.assignmentId)) return;
        a.payed = true;
        // Proposed (handoff Part K): keep what the manager actually received, per parcel.
        if (item?.payedAmount !== undefined) a.amountPayed = Number(item.payedAmount);
        if (Array.isArray(item?.lines)) a.reconciliationLines = item.lines;
    });
    DRIVER_ASSIGNMENTS.forEach((d) => ids.includes(d.id) && (d.payed = true));
    return ok("Payments reconciled");
};
on("post", /^\/api-frontdesk\/reconcilation-parcels$/, markPaid);
on("put", /^\/api-frontdesk\/driver-assignments\/pay$/, markPaid); // PUT in the spec
on("post", /^\/api-frontdesk\/addresses$/, ({ body }) => {
    const a = { id: `addr-${ADDRESSES.length + 1}`, name: body?.name, officeId: HOME_OFFICE.id, cost: Number(body?.cost) || 0 };
    ADDRESSES.push(a);
    return a;
});

// Station settings (pickup charge is a proposed field, handoff Part J).
const applyStationUpdate = (officeId: string, body: any) => {
    const office = OFFICES.find((x) => x.id === officeId);
    if (!office) throw { status: 404, message: "Office not found" };
    if (body?.name) office.name = body.name;
    if (body?.address !== undefined) office.address = body.address;
    if (body?.pickupChargeEnabled !== undefined) {
        (office as any).pickupChargeEnabled = !!body.pickupChargeEnabled;
        (office as any).pickupChargeAmount = body.pickupChargeEnabled ? Number(body.pickupChargeAmount) || 0 : null;
    }
    if (body?.driverPayPolicy) (office as any).driverPayPolicy = body.driverPayPolicy;
    if (body?.code) office.code = body.code;
    return ok("Station updated");
};
on("put", /^\/api-admin\/office\/([^/]+)$/, ({ match, body }) => applyStationUpdate(match[1], body));
on("put", /^\/api-frontdesk\/office\/pickup-charge$/, ({ body }) => applyStationUpdate(HOME_OFFICE.id, body));

// ── Admin ───────────────────────────────────────────────────────
on("get", /^\/api-admin\/parcels$/, ({ params }) => parcelPage(filterParcels(params, false), params));
on("get", /^\/api-admin\/users$/, ({ params }) => {
    const office = params.get("officeId");
    return page(USERS.filter((u) => !office || u.officeId === office).map((u) => ({ ...only(u, USER_FIELDS), modules: modulesOf(u.phoneNumber) })), params);
});
// Add a user (POST /api-admin/register). modules: what this person may open; default parcels only.
on("post", /^\/api-admin\/register$/, ({ body }) => {
    const phoneNumber = String(body?.phoneNumber ?? "").replace(/\D/g, "").replace(/^233/, "0");
    if (!body?.name || phoneNumber.length !== 10) { const e: any = { status: 400, message: "Validation failed" }; e.data = { phoneNumber: "Enter a valid phone number" }; throw e; }
    if (USERS.some((u) => u.phoneNumber === phoneNumber)) throw { status: 409, message: "A user with this phone number already exists." };
    const mods: string[] = Array.isArray(body.modules) && body.modules.length ? body.modules : ["PARCEL"];
    if (mods.some((m) => !COMPANY_PRODUCTS.includes(m))) throw { status: 400, message: "Your company doesn't have that module." };
    const now = Date.now();
    const officeId = String(body.officeId ?? body.officeIds?.[0] ?? HOME_OFFICE.id);
    const u = { userId: `user-n${USERS.length}`, name: String(body.name), phoneNumber, email: String(body.email ?? ""), role: String(body.role ?? "FRONTDESK"),
        status: "ACTIVE", officeId, officeIds: [officeId], companyId: "company-demo", availability: true, createdAt: now, updatedAt: now };
    USERS.push(u);
    MODULE_GRANTS[phoneNumber] = mods;
    return { ...only(u, USER_FIELDS), modules: mods };
});
// Give a person modules. Only modules the company has; at least one.
on("put", /^\/api-admin\/users\/([^/]+)\/modules$/, ({ match, body }) => {
    const u = USERS.find((x) => x.userId === match[1]);
    if (!u) throw { status: 404, message: "User not found." };
    const mods: string[] = Array.isArray(body?.modules) ? body.modules : [];
    if (!mods.length) { const e: any = { status: 400, message: "Validation failed" }; e.data = { modules: "Give at least one module." }; throw e; }
    if (mods.some((m) => !COMPANY_PRODUCTS.includes(m))) throw { status: 400, message: "Your company doesn't have that module." };
    MODULE_GRANTS[u.phoneNumber] = [...new Set(mods)];
    return { ...only(u, USER_FIELDS), modules: MODULE_GRANTS[u.phoneNumber] };
});
on("get", /^\/api-admin\/user-actions$/, ({ params }) => page(USER_ACTIONS, params));
on("get", /^\/api-admin\/reconciliations\/by-date$/, ({ params }) => reconciledOn(params));

// Dashboards: figures are derived from the sample parcels and assignments so they add up.
const DAY_MS = 24 * 60 * 60 * 1000;
const dashboardWindow = (params: URLSearchParams) => {
    const end = Number(params.get("endDate")) || Date.now();
    const start = Number(params.get("startDate")) || end - 30 * DAY_MS; // API default: last 30 days
    const office = params.get("officeId");
    return { start, end, inScope: (officeId: string) => !office || officeId === office };
};
const amountOf = (p: MockParcel) => (p.inboundCost || 0) + (p.pickUpCost || 0) + (p.deliveryCost || 0) + (p.storageCost || 0);

on("get", /^\/api-admin\/revenue-dashboard$/, ({ params }) => {
    const { start, end, inScope } = dashboardWindow(params);
    const inRange = (t?: number) => (t ?? 0) >= start && (t ?? 0) <= end;
    const parcels = PARCELS.filter((p) => inScope(officeIdOf(p)) && inRange(p.createdAt));
    const done = ASSIGNMENTS.filter((a) => a.status === "DELIVERED" && inScope(HOME_OFFICE.id) && inRange(a.completedAt));
    const pickedUp = parcels.filter((p) => p.pickedUp);
    const totalRevenue = parcels.reduce((s, p) => s + amountOf(p), 0);
    const collected = done.reduce((s, a) => s + a.parcels.reduce((t, p) => t + amountOf(p), 0), 0) + pickedUp.reduce((s, p) => s + amountOf(p), 0);
    const outstanding = done.filter((a) => !a.payed).reduce((s, a) => s + a.parcels.reduce((t, p) => t + amountOf(p), 0), 0);
    const driverPayments = parcels.filter((p) => p.inboudPayed).reduce((s, p) => s + (p.inboundCost || 0), 0);
    const pod = parcels.filter((p) => p.pod).reduce((s, p) => s + amountOf(p), 0);
    const round = (n: number) => Math.round(n * 100) / 100;
    const total = (a: (typeof ASSIGNMENTS)[number]) => a.parcels.reduce((t, p) => t + amountOf(p), 0);
    const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
    const days: string[] = [];
    for (let t = start; t <= end; t += DAY_MS) days.push(ymd(t));
    const paid = done.filter((a) => a.payed);
    const methodOf = (a: (typeof ASSIGNMENTS)[number]) => (a.paymentMethod === "momo" ? "MOMO" : a.paymentMethod === "cash" ? "CASH" : "OTHER");
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return {
        totalRevenue: round(totalRevenue), collected: round(collected), outstanding: round(outstanding), driverPayments: round(driverPayments),
        collectionRate: totalRevenue ? Math.round((collected / totalRevenue) * 1000) / 10 : 0,
        avgPerParcel: parcels.length ? Math.round((totalRevenue / parcels.length) * 100) / 100 : 0,
        revenueVsCollectedTrend: days.map((d) => ({
            date: d,
            revenue: round(parcels.filter((p) => ymd(p.createdAt) === d).reduce((s, p) => s + amountOf(p), 0)),
            collected: round(paid.filter((a) => ymd(a.completedAt ?? 0) === d).reduce((s, a) => s + total(a), 0)),
            outstanding: round(done.filter((a) => !a.payed && ymd(a.completedAt ?? 0) === d).reduce((s, a) => s + total(a), 0)),
        })),
        revenueByStation: OFFICES.filter((o) => inScope(o.id)).map((o) => {
            const mine = parcels.filter((p) => officeIdOf(p) === o.id);
            const rev = mine.reduce((s, p) => s + amountOf(p), 0);
            const col = o.id === HOME_OFFICE.id ? collected : mine.filter((p) => p.delivered).reduce((s, p) => s + amountOf(p), 0);
            const out = o.id === HOME_OFFICE.id ? outstanding : 0;
            return { officeId: o.id, stationName: o.name, parcels: mine.length, revenue: round(rev), collected: round(col), outstanding: round(out), collectionRate: rev ? Math.round((col / rev) * 1000) / 10 : 0 };
        }).sort((a, b) => b.revenue - a.revenue),
        paymentMethodTrend: days.map((d) => {
            const today = paid.filter((a) => ymd(a.completedAt ?? 0) === d);
            const by = (m: string) => round(today.filter((a) => methodOf(a) === m).reduce((s, a) => s + total(a), 0));
            return { date: d, cash: by("CASH"), momo: by("MOMO"), other: by("OTHER") };
        }),
        revenueByType: { pod: round(pod), nonPod: round(totalRevenue - pod) },
        paymentMethods: ["CASH", "MOMO"].map((m) => {
            const list = paid.filter((a) => methodOf(a) === m);
            return { method: m, amount: round(list.reduce((s, a) => s + total(a), 0)), count: list.length };
        }),
        revenueByDayOfWeek: weekday.map((day, i) => ({ day, revenue: round(parcels.filter((p) => new Date(p.createdAt).getDay() === i).reduce((s, p) => s + amountOf(p), 0)) })),
    };
});

on("get", /^\/api-admin\/dashboard$/, ({ params }) => {
    const { start, end, inScope } = dashboardWindow(params);
    const inRange = (t?: number) => (t ?? 0) >= start && (t ?? 0) <= end;
    const parcels = PARCELS.filter((p) => inScope(officeIdOf(p)) && inRange(p.createdAt));
    const finished = ASSIGNMENTS.filter((a) => inScope(HOME_OFFICE.id) && inRange(a.completedAt));
    const delivered = finished.filter((a) => a.status === "DELIVERED");
    const failed = finished.filter((a) => a.status === "RETURNED");
    const assignmentTotal = (a: (typeof ASSIGNMENTS)[number]) => a.parcels.reduce((t, p) => t + amountOf(p), 0);
    const totalRevenue = parcels.reduce((s, p) => s + amountOf(p), 0);
    const collected = delivered.filter((a) => a.payed).reduce((s, a) => s + assignmentTotal(a), 0)
        + parcels.filter((p) => p.pickedUp).reduce((s, p) => s + amountOf(p), 0);
    const outstanding = delivered.filter((a) => !a.payed).reduce((s, a) => s + assignmentTotal(a), 0);
    const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
    const days: string[] = [];
    for (let t = start; t <= end; t += DAY_MS) days.push(ymd(t));
    const onDay = <T,>(list: T[], at: (x: T) => number | undefined, d: string) => list.filter((x) => ymd(at(x) ?? 0) === d);
    const deliveredCount = delivered.length + parcels.filter((p) => p.pickedUp).length;
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
        totalRevenue: round(totalRevenue),
        totalParcels: parcels.length,
        successRate: deliveredCount + failed.length ? Math.round((deliveredCount / (deliveredCount + failed.length)) * 1000) / 10 : 0,
        activeRiders: new Set(finished.map((a) => a.riderId)).size,
        collected: round(collected),
        outstanding: round(outstanding),
        driverPaymentsOwed: round(parcels.filter((p) => !p.inboudPayed).reduce((s, p) => s + (p.inboundCost || 0), 0)),
        revenueVsCollected: days.map((d) => {
            const revenue = onDay(parcels, (p) => p.createdAt, d).reduce((s, p) => s + amountOf(p), 0);
            const paid = onDay(delivered, (a) => a.completedAt, d);
            const col = paid.filter((a) => a.payed).reduce((s, a) => s + assignmentTotal(a), 0);
            const out = paid.filter((a) => !a.payed).reduce((s, a) => s + assignmentTotal(a), 0);
            return { date: d, revenue: round(revenue), collected: round(col), outstanding: round(out) };
        }),
        deliveredVsFailed: days.map((d) => ({ date: d, delivered: onDay(delivered, (a) => a.completedAt, d).length, failed: onDay(failed, (a) => a.completedAt, d).length })),
        parcelPipeline: {
            registered: parcels.length,
            contacted: parcels.filter((p) => p.hasCalled).length,
            readyForDelivery: parcels.filter((p) => p.hasCalled && !p.parcelAssigned && !p.delivered && !p.returned).length,
            assigned: parcels.filter((p) => p.parcelAssigned).length,
            outForDelivery: ASSIGNMENTS.filter((a) => inScope(HOME_OFFICE.id) && ["ACCEPTED", "IN_TRANSIT"].includes(a.status)).length,
            delivered: parcels.filter((p) => p.delivered).length,
            failed: parcels.filter((p) => p.returned).length,
        },
        stationSnapshot: OFFICES.filter((o) => inScope(o.id)).map((o) => {
            const mine = parcels.filter((p) => officeIdOf(p) === o.id);
            const ok = mine.filter((p) => p.delivered).length;
            const bad = mine.filter((p) => p.returned).length;
            return {
                officeId: o.id, stationName: o.name, parcels: mine.length,
                revenue: round(mine.reduce((s, p) => s + amountOf(p), 0)),
                successRate: ok + bad ? Math.round((ok / (ok + bad)) * 1000) / 10 : 0,
            };
        }).sort((a, b) => b.revenue - a.revenue),
        topRiders: RIDERS.map((r) => {
            const mine = delivered.filter((a) => a.riderId === r.userId);
            return { riderId: r.userId, riderName: r.name, deliveries: mine.length, revenue: round(mine.reduce((s, a) => s + assignmentTotal(a), 0)) };
        }).filter((r) => r.deliveries > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    };
});

on("get", /^\/api-admin\/rider-performance-dashboard$/, ({ params }) => {
    const { start, end, inScope } = dashboardWindow(params);
    const finished = ASSIGNMENTS.filter((a) => inScope(HOME_OFFICE.id) && (a.completedAt ?? 0) >= start && (a.completedAt ?? 0) <= end);
    const rows = RIDERS.map((r) => {
        const mine = finished.filter((a) => a.riderId === r.userId);
        const delivered = mine.filter((a) => a.status === "DELIVERED");
        const sum = (list: typeof mine) => list.reduce((s, a) => s + a.parcels.reduce((t, p) => t + amountOf(p), 0), 0);
        return {
            riderId: r.userId, riderName: r.name,
            deliveries: delivered.length,
            failed: mine.filter((a) => a.status === "RETURNED").length,
            revenue: sum(delivered),
            outstanding: sum(delivered.filter((a) => !a.payed)),
            rating: 4.6, avgTimeHours: 2.1,
        };
    }).sort((a, b) => b.revenue - a.revenue).map((r, i) => ({ rank: i + 1, ...r }));
    return { earningsTrend: [], monthlyEarnings: [], riderLeaderboard: rows };
});

// Updated backend: every rider at once; riders without a device come back with located=false and no IMEI.
on("get", /^\/api-admin\/riders\/locations$/, () =>
    RIDERS.map((r) => {
        const res = riderLocationNow(r.userId);
        return res.status === 200
            ? res.body
            : { riderId: r.userId, riderName: r.name, riderPhoneNumber: r.phoneNumber, located: false };
    })
);

// Updated backend: server-side delivery and off-task check, worked out here with the same rules as the UI.
on("get", /^\/api-admin\/riders\/delivery-check$/, ({ params }) => {
    const parse = (v: string | null) => {
        const m = v?.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
    };
    const begin = parse(params.get("beginTime"));
    const end = parse(params.get("endTime"));
    if (!Number.isFinite(begin) || !Number.isFinite(end)) throw { status: 400, message: "Times must be in UTC format: yyyy-MM-dd HH:mm:ss" };
    const rider = RIDERS.find((r) => r.phoneNumber === params.get("phoneNumber"));
    if (!rider) throw { status: 404, message: "Rider not found" };
    return serverDeliveryCheck(rider, begin, end);
});

// Rider GPS: 422 when no device is assigned, 404 for unknown phone numbers.
on("get", /^\/api-admin\/riders\/location$/, ({ params }) => {
    const phone = params.get("phoneNumber") ?? "";
    const rider = RIDERS.find((r) => r.phoneNumber === phone);
    const res = riderLocationNow(rider?.userId ?? "");
    if (res.status === 200) return res.body;
    throw { status: res.status, message: res.status === 422 ? "Rider has no GPS device assigned" : "Rider not found" };
});

// Rider GPS history. Enforces the documented limits: UTC "yyyy-MM-dd HH:mm:ss", max 2 days, last 3 months.
on("get", /^\/api-admin\/riders\/track$/, ({ params }) => {
    const parse = (v: string | null) => {
        const m = v?.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
    };
    const begin = parse(params.get("beginTime"));
    const end = parse(params.get("endTime"));
    if (!Number.isFinite(begin) || !Number.isFinite(end)) throw { status: 400, message: "Times must be in UTC format: yyyy-MM-dd HH:mm:ss" };
    if (end - begin > 2 * 24 * 60 * 60_000) throw { status: 400, message: "Max range is 2 days" };
    if (begin < Date.now() - 90 * 24 * 60 * 60_000) throw { status: 400, message: "History is only kept for 3 months" };
    const rider = RIDERS.find((r) => r.phoneNumber === params.get("phoneNumber"));
    if (!rider) throw { status: 404, message: "Rider not found" };
    if (!rider.deviceImei) throw { status: 422, message: "Rider has no GPS device assigned" };
    return { riderId: rider.userId, riderName: rider.name, deviceImei: rider.deviceImei, trackPoints: riderTrackPoints(rider.userId, begin, end) };
});

// Assign a GPS tracker. Like the real API, answers are plain strings.
on("put", /^\/api-admin\/riders\/device$/, ({ body }) => {
    const phone = String(body?.phoneNumber ?? "");
    const user = USERS.find((u) => u.phoneNumber === phone);
    const rider = RIDERS.find((r) => r.phoneNumber === phone);
    if (!user && !rider) throw { status: 404, message: "Rider not found" };
    if (!rider) throw { status: 400, message: "User is not a rider" };
    rider.deviceImei = String(body?.deviceImei ?? "");
    if (user) (user as { deviceImei?: string }).deviceImei = rider.deviceImei;
    return "Device assigned successfully";
});

// ── Call center ─────────────────────────────────────────────────
on("get", /^\/api-call-center\/stats$/, () => ({ totalDeliveredYesterday: 23, reached: 15, unreachable: 3, notCalled: 5 }));
on("get", /^\/api-call-center\/parcels\/uncalled$/, ({ params }) => parcelPage(homeParcels().filter((p) => !p.hasCalled && !p.delivered).sort(byNewest), params));
on("get", /^\/api-call-center\/parcels\/not-delivered-uncalled$/, ({ params }) => parcelPage(homeParcels().filter((p) => !p.delivered).sort(byNewest), params));
on("get", /^\/api-call-center\/parcels\/delivered-uncalled$/, ({ params }) => parcelPage(homeParcels().filter((p) => p.delivered), params));

// ── Rider ───────────────────────────────────────────────────────
const riderAssignments = () => ASSIGNMENTS.filter((a) => a.riderId === "rider-1").sort((a, b) => b.assignedAt - a.assignedAt);
// The spec returns a plain array here, not a page. onlyUndelivered=true drops finished ones.
on("get", /^\/api-rider\/assignments$/, ({ params }) =>
    riderAssignments()
        .filter((a) => params.get("onlyUndelivered") !== "true" || !["DELIVERED", "RETURNED", "COMPLETED", "CANCELLED"].includes(a.status))
        .map(serializeAssignment));
on("put", /^\/api-rider\/(?:manager\/)?assignments\/([^/]+)\/status$/, ({ match, body }) => {
    const a = ASSIGNMENTS.find((x) => x.assignmentId === match[1]);
    if (!a) return ok();
    if (body?.returnReason) a.returnReason = body.returnReason;
    if (body?.status === "DELIVERED" || body?.status === "RETURNED") {
        a.paymentMethod = body?.payementMethod ?? a.paymentMethod;
        // With a parcelId only that parcel is closed; the assignment finishes when none are left.
        const targets = body?.parcelId ? a.parcels.filter((p) => p.parcelId === body.parcelId) : a.parcels;
        const open = a.parcels.filter((p) => !p.delivered && !p.returned && !targets.includes(p));
        if (open.length === 0) { a.status = body.status; a.completedAt = Date.now(); }
        targets.forEach((p) => {
            p.parcelAssigned = false;
            p.delivered = body.status === "DELIVERED";
            p.returned = body.status === "RETURNED";
            p.deliveryDate = Date.now();
        });
    }
    else {
        a.status = body?.status ?? a.status;
        // Collected from the pickup point (pickup requests).
        if (body?.status === "PICKED_UP") a.parcels.filter((p: any) => (!body?.parcelId || p.parcelId === body.parcelId) && p.typeofParcel === "PICKUP").forEach((p: any) => { p.pickedUp = true; });
    }
    return serializeAssignment(a);
});
on("put", /^\/api-rider\/rider-status$/, () => ok("Status updated"));
on("get", /^\/api-rider\/fuel-requests$/, ({ params }) => page(FUEL_REQUESTS.filter((f) => f.riderInfo.riderId === "rider-1"), params));
on("post", /^\/api-rider\/fuel-request$/, ({ body }) => {
    const r = RIDERS[0];
    const req = {
        id: `fuel-${Date.now()}`, status: "PENDING" as const,
        riderInfo: { riderId: r.userId, riderName: r.name, riderPhoneNumber: r.phoneNumber, stationName: HOME_OFFICE.name },
        officeId: HOME_OFFICE.id, station: body?.station ?? "", notes: body?.notes ?? "", tank: body?.tank ?? "FULL_TANK",
        amount: null, fuleStationPhoneNumber: body?.fuelStationNumber ?? "", attendantPhoneNumber: body?.attendantNumber ?? "",
        createdAt: Date.now(), updatedAt: Date.now(),
    };
    FUEL_REQUESTS.unshift(req as any);
    return req;
});

// ── Adapter ─────────────────────────────────────────────────────
const basePath = new URL(API_BASE_URL, window.location.origin).pathname.replace(/\/$/, "");

const toPath = (config: InternalAxiosRequestConfig) => {
    const url = config.url ?? "";
    const joined = /^https?:\/\//.test(url) || !config.baseURL
        ? url
        : `${config.baseURL.replace(/\/+$/, "")}/${url.replace(/^\/+/, "")}`;
    const u = new URL(joined, window.location.origin);
    let path = u.pathname.replace(/\/$/, "");
    if (basePath && path.startsWith(basePath)) path = path.slice(basePath.length);
    const params = new URLSearchParams(u.search);
    if (config.params) Object.entries(config.params).forEach(([k, v]) => v !== undefined && params.set(k, String(v)));
    return { path: path || "/", params };
};

export const mockAdapter: AxiosAdapter = async (config) => {
    const method = (config.method ?? "get").toLowerCase();
    const { path, params } = toPath(config);
    let body: any = config.data;
    if (typeof body === "string") {
        try { body = JSON.parse(body); } catch { /* leave as string */ }
    }

    await new Promise((r) => setTimeout(r, 120 + Math.random() * 180)); // feel like a network
    // Demo-only: keep recent writes visible for manual checks and browser tests.
    if (method !== "get") {
        const log = ((window as any).__mockRequests ??= []) as unknown[];
        log.push({ method, path, body });
        if (log.length > 50) log.shift();
    }

    const respond = (status: number, data: unknown): AxiosResponse => ({
        data, status, statusText: status === 200 ? "OK" : "Error", headers: {}, config, request: {},
    });

    for (const r of routes) {
        if (r.method !== method) continue;
        const match = path.match(r.pattern);
        if (!match) continue;
        let data: unknown;
        try {
            data = r.handler({ params, body, match, config });
        } catch (e: any) {
            if (typeof e?.status !== "number") throw e;
            const err: any = new Error(`Request failed with status code ${e.status}`);
            err.response = respond(e.status, config.url?.includes("/riders/device") ? e.message : { message: e.message, ...(e.data !== undefined ? { data: e.data } : {}) });
            err.config = config;
            throw err;
        }
        if (data === undefined) {
            const err: any = new Error(`Mock: not found ${method.toUpperCase()} ${path}`);
            err.response = respond(404, { message: "Not found" });
            err.config = config;
            throw err;
        }
        // Audio (recordings, voicemail) passes through as it is.
        return respond(200, typeof Blob !== "undefined" && data instanceof Blob ? data : JSON.parse(JSON.stringify(data)));
    }

    // Path exists but not for this method: answer like Spring would, so mismatches show up.
    if (routes.some((r) => r.pattern.test(path))) {
        console.warn(`[mock api] ${method.toUpperCase()} ${path} is not allowed; the API expects ${routes.filter((r) => r.pattern.test(path)).map((r) => r.method.toUpperCase()).join("/")}`);
        const err: any = new Error(`Request failed with status code 405`);
        err.response = respond(405, { message: "Method Not Allowed" });
        err.config = config;
        throw err;
    }

    // Unknown endpoint: answer with an empty list so screens render their empty state.
    console.info(`[mock api] no handler for ${method.toUpperCase()} ${path}; returning []`);
    return respond(200, method === "get" ? [] : ok());
};
