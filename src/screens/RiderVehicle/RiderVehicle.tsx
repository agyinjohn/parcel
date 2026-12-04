/**
 * Rider app: my vehicle today. Daily inspection (FLT-003, Appendix A) and readiness (FLT-005),
 * defect reports (FLT-009) and incident reports (FLT-012/013/014).
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bike, Camera, CheckCircle2, ChevronLeft, ClipboardCheck, Loader2, Phone, ShieldAlert, Wrench, XCircle } from "lucide-react";
import { BottomSheet } from "../../components/rider/RiderUI";
import { useToast } from "../../components/ui/toast";
import fleetService, { type Incident, type IncidentType, type RiderToday } from "../../services/fleetService";
import {
    ALL_ITEMS, DEFECT_CATEGORIES, DISPOSITION_LABEL, FUEL_LEVEL_LABEL, INSPECTION_SECTIONS, READINESS_ITEMS, daysLeft, dispositionOf, docState,
    inspectionProblems, readinessProblems, type DefectCategory, type FuelLevel, type InspectionItemResult, type ItemResult, type Severity,
} from "../../utils/fleetRules";
import { FUEL_LEVELS, PhotoInput, label, time } from "../Fleet/fleetUi";

const draftKey = (vehicleId: string) => `pf-inspection-draft:${vehicleId}:${new Date().toDateString()}`;
const loadDraft = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const saveDraft = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };
const clearDraft = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

const card = "rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5";
const bigBtn = "flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-50";

export const RiderVehicle = () => {
    const { showToast } = useToast();
    const [data, setData] = useState<RiderToday | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [mode, setMode] = useState<null | "inspect" | "defect" | "incident">(null);
    const [pickedVehicle, setPickedVehicle] = useState("");
    const [incidents, setIncidents] = useState<Incident[]>([]);

    const load = async () => {
        const r = await fleetService.riderToday();
        if (r.success) { setData(r.data); setError(null); } else setError(r.message);
        const i = await fleetService.myIncidents();
        if (i.success) setIncidents(i.data);
    };
    useEffect(() => { load(); }, []);

    if (error) return <div className="mx-auto max-w-xl"><div className={`${card} text-sm text-red-700`}>{error} <button className="ml-1 underline" onClick={load}>Try again</button></div></div>;
    if (!data) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;

    const vehicle = data.vehicle ?? data.available.find((v) => v.id === pickedVehicle) ?? null;
    if (mode === "inspect" && vehicle) return <InspectionFlow vehicleId={vehicle.id} assetId={vehicle.assetId} lastOdometer={data.lastOdometerKm ?? vehicle.odometerKm} onCancel={() => setMode(null)} onDone={() => { setMode(null); load(); }} />;

    const insp = data.inspection;
    const now = Date.now();
    const lic = docState(data.licence ?? undefined, now, data.settings.expiryReminderDays);
    const inspectedThisVehicle = insp && vehicle && insp.vehicleId === vehicle.id;
    const canGo = insp?.status === "VERIFIED" && insp.disposition !== "DO_NOT_DISPATCH" && !!data.checkout;

    return (
        <div className="mx-auto max-w-xl space-y-3 pb-4">
            {/* Status */}
            <div className={`${card} ${canGo ? "bg-emerald-50 ring-emerald-200" : ""}`}>
                <div className="flex items-start gap-3">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${canGo ? "bg-emerald-600 text-white" : "bg-orange-100 text-[#ea690c]"}`}>{canGo ? <CheckCircle2 className="h-6 w-6" /> : <Bike className="h-6 w-6" />}</div>
                    <div className="min-w-0 flex-1">
                        {vehicle ? <>
                            <div className="text-base font-semibold">{vehicle.assetId} <span className="font-normal text-gray-500">· {vehicle.plateNumber}</span></div>
                            <div className="text-sm text-gray-600">{vehicle.make} {vehicle.model}</div>
                        </> : <div className="text-base font-semibold">No bike assigned to you</div>}
                        <div className="mt-2 text-sm">
                            {canGo ? <b className="text-emerald-800">You're cleared to ride today.</b>
                                : !insp ? "Do your daily inspection before you start work."
                                : insp.status === "SUBMITTED" ? (insp.disposition === "DO_NOT_DISPATCH" ? "Your bike failed the inspection. Wait for your manager." : "Inspection sent. Wait for your manager to check it.")
                                : insp.status === "REJECTED" ? <span className="text-red-700">Your manager asked you to redo the inspection{insp.verifierNote ? `: ${insp.verifierNote}` : ""}.</span>
                                : insp.disposition === "DO_NOT_DISPATCH" ? <span className="text-red-700">This bike is off the road today. Ask your manager about another bike.</span>
                                : !data.checkout ? "Inspection approved. Collect the keys: your manager will check the bike out to you." : null}
                        </div>
                        {data.settings.inspectionPolicy === "BLOCK" && !canGo && <div className="mt-1 text-xs text-gray-500">You'll get parcels once this is done.</div>}
                    </div>
                </div>
                {insp && (
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className={`rounded-full px-2 py-0.5 ${insp.disposition === "PASS" ? "bg-emerald-100 text-emerald-800" : insp.disposition === "DO_NOT_DISPATCH" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{DISPOSITION_LABEL[insp.disposition]}</span>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5">Inspected {time(insp.at)}</span>
                        {data.checkout && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800">Checked out {time(data.checkout.outAt)}</span>}
                    </div>
                )}
            </div>

            {(lic === "EXPIRED" || lic === "MISSING" || lic === "EXPIRING") && (
                <div className={`${card} flex gap-3 text-sm ${lic === "EXPIRING" ? "text-amber-800" : "text-red-700"}`}>
                    <AlertTriangle className="h-5 w-5 shrink-0" />
                    {lic === "MISSING" ? "Your driving licence isn't on file. Show it to your manager." : lic === "EXPIRED" ? "Your driving licence has expired. You can't ride until it's renewed." : `Your driving licence expires in ${daysLeft(data.licence!.expiresOn!, now)} days. Renew it and show your manager.`}
                </div>
            )}

            {!data.vehicle && data.available.length > 0 && !insp && (
                <div className={card}>
                    <label className="text-sm font-semibold">Which bike are you taking?</label>
                    <select value={pickedVehicle} onChange={(e) => setPickedVehicle(e.target.value)} className="mt-2 h-12 w-full rounded-2xl border border-gray-200 px-3 text-sm">
                        <option value="">Choose…</option>
                        {data.available.map((v) => <option key={v.id} value={v.id}>{v.assetId} · {v.plateNumber}</option>)}
                    </select>
                </div>
            )}

            {vehicle && (!inspectedThisVehicle || insp?.status === "REJECTED") && (
                <button onClick={() => setMode("inspect")} className={`${bigBtn} bg-[#ea690c] text-white`}><ClipboardCheck className="h-5 w-5" />Start daily inspection</button>
            )}

            <div className="grid grid-cols-2 gap-3">
                <button onClick={() => setMode("defect")} disabled={!vehicle} className={`${bigBtn} bg-white ring-1 ring-black/10`}><Wrench className="h-5 w-5 text-[#ea690c]" />Report a problem</button>
                <button onClick={() => setMode("incident")} className={`${bigBtn} bg-red-600 text-white`}><ShieldAlert className="h-5 w-5" />Emergency / incident</button>
            </div>

            {data.openDefects.length > 0 && (
                <div className={card}>
                    <div className="mb-2 text-sm font-semibold">Known problems on this bike</div>
                    <ul className="space-y-2 text-sm">
                        {data.openDefects.map((d) => (
                            <li key={d.id} className="flex gap-2"><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${d.severity === "CRITICAL" || d.severity === "HIGH" ? "bg-red-500" : "bg-amber-500"}`} /><span className="flex-1">{d.description}<span className="block text-xs text-gray-500">{d.ref} · {d.disposition ? label(d.disposition) : "waiting for manager"}</span></span></li>
                        ))}
                    </ul>
                </div>
            )}

            {incidents.length > 0 && (
                <div className={card}>
                    <div className="mb-2 text-sm font-semibold">My incident reports</div>
                    <ul className="space-y-1.5 text-sm">{incidents.slice(0, 5).map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{i.ref} · {label(i.type)}</span><span className="text-xs text-gray-500">{label(i.status)}</span></li>)}</ul>
                </div>
            )}

            <p className="px-1 text-xs text-gray-500">Report problems as soon as you notice them. Reporting a fault never counts against you; hiding one does.</p>

            <DefectSheet open={mode === "defect"} vehicleId={vehicle?.id} onClose={() => setMode(null)} onDone={() => { setMode(null); showToast("Problem reported to your manager", "success"); load(); }} />
            <IncidentSheet open={mode === "incident"} vehicleId={vehicle?.id ?? null} onClose={() => setMode(null)} onDone={() => { setMode(null); load(); }} />
        </div>
    );
};

const RESULT_BTNS: { r: ItemResult; label: string; cls: string }[] = [
    { r: "OK", label: "OK", cls: "bg-emerald-600 text-white" },
    { r: "MONITOR", label: "Watch", cls: "bg-amber-500 text-white" },
    { r: "FAIL", label: "Fail", cls: "bg-red-600 text-white" },
];

const InspectionFlow = ({ vehicleId, assetId, lastOdometer, onCancel, onDone }: { vehicleId: string; assetId: string; lastOdometer: number; onCancel: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const key = draftKey(vehicleId);
    const draft = useMemo(() => loadDraft(key), [key]);
    const [items, setItems] = useState<Record<string, InspectionItemResult>>(draft?.items ?? {});
    const [odo, setOdo] = useState<string>(draft?.odo ?? "");
    const [fuel, setFuel] = useState<FuelLevel>(draft?.fuel ?? "HALF");
    const [readiness, setReadiness] = useState<Record<string, boolean>>(draft?.readiness ?? {});
    const [notes, setNotes] = useState<string>(draft?.notes ?? "");
    const [busy, setBusy] = useState(false);
    const [showProblems, setShowProblems] = useState(false);

    useEffect(() => { saveDraft(key, { items, odo, fuel, readiness, notes }); }, [key, items, odo, fuel, readiness, notes]);

    const list = Object.values(items);
    const done = list.length;
    const problems = [...inspectionProblems(list, odo ? Number(odo) : null, lastOdometer), ...readinessProblems(readiness).map((r) => `Confirm: ${r}`)];
    const disposition = dispositionOf(list);
    const set = (k: string, patch: Partial<InspectionItemResult>) => setItems((x) => ({ ...x, [k]: { ...x[k], key: k, result: x[k]?.result ?? "OK", ...patch } }));
    const allOkSection = (keys: string[]) => setItems((x) => { const n = { ...x }; keys.forEach((k) => { if (!n[k]) n[k] = { key: k, result: "OK" }; }); return n; });

    const submit = async () => {
        if (problems.length) { setShowProblems(true); window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }); return; }
        if (busy) return;
        setBusy(true);
        const r = await fleetService.submitInspection({ vehicleId, odometerKm: Number(odo), fuelLevel: fuel, items: list, readiness, notes });
        setBusy(false);
        if (!r.success) { showToast(r.message, "error"); return; }
        clearDraft(key);
        showToast(r.data.disposition === "DO_NOT_DISPATCH" ? "Inspection sent. Don't ride this bike: your manager has been told." : "Inspection sent to your manager", r.data.disposition === "DO_NOT_DISPATCH" ? "warning" : "success");
        onDone();
    };

    return (
        <div className="mx-auto max-w-xl space-y-3 pb-4 pb-28">
            <button onClick={onCancel} className="flex items-center gap-1 text-sm text-[#ea690c]"><ChevronLeft className="h-4 w-4" />Back</button>
            <div className={card}>
                <div className="text-base font-semibold">Daily inspection · {assetId}</div>
                <p className="mt-1 text-xs text-gray-500">Check each item on the bike itself. Mark <b>Watch</b> for something to keep an eye on, <b>Fail</b> if it's not working. Your answers are saved as you go.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="block text-sm"><span className="font-medium">Odometer (km)</span>
                        <input inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value.replace(/\D/g, ""))} placeholder={String(lastOdometer)} className="mt-1 h-12 w-full rounded-2xl border border-gray-200 px-3" /></label>
                    <label className="block text-sm"><span className="font-medium">Fuel</span>
                        <select value={fuel} onChange={(e) => setFuel(e.target.value as FuelLevel)} className="mt-1 h-12 w-full rounded-2xl border border-gray-200 px-3">{FUEL_LEVELS.map((f) => <option key={f} value={f}>{FUEL_LEVEL_LABEL[f]}</option>)}</select></label>
                </div>
            </div>

            {INSPECTION_SECTIONS.map((s) => {
                const sectionDone = s.items.every((i) => items[i.key]);
                return (
                    <div key={s.key} className={card}>
                        <div className="mb-2 flex items-center gap-2">
                            <span className="text-sm font-semibold">{s.title}</span>
                            {sectionDone ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <button onClick={() => allOkSection(s.items.map((i) => i.key))} className="ml-auto text-xs font-medium text-[#ea690c]">Mark the rest OK</button>}
                        </div>
                        <ul className="divide-y divide-gray-100">
                            {s.items.map((it) => {
                                const v = items[it.key];
                                return (
                                    <li key={it.key} className="py-2.5">
                                        <div className="text-sm">{it.label}{it.critical && <span className="ml-1 text-[10px] font-semibold uppercase text-red-600">safety</span>}</div>
                                        <div className="mt-1.5 flex gap-1.5">
                                            {RESULT_BTNS.map((b) => (
                                                <button key={b.r} onClick={() => set(it.key, { result: b.r })} aria-pressed={v?.result === b.r}
                                                    className={`h-9 flex-1 rounded-xl text-xs font-semibold ${v?.result === b.r ? b.cls : "bg-gray-100 text-gray-700"}`}>{b.label}</button>
                                            ))}
                                            {it.allowNA && <button onClick={() => set(it.key, { result: "NA" })} aria-pressed={v?.result === "NA"} className={`h-9 flex-1 rounded-xl text-xs font-semibold ${v?.result === "NA" ? "bg-gray-700 text-white" : "bg-gray-100 text-gray-700"}`}>N/A</button>}
                                        </div>
                                        {v && (v.result === "FAIL" || v.result === "MONITOR") && (
                                            <div className="mt-2 space-y-2">
                                                <input value={v.note ?? ""} onChange={(e) => set(it.key, { note: e.target.value })} placeholder="What's wrong?" className="h-11 w-full rounded-xl border border-gray-200 px-3 text-sm" />
                                                <PhotoInput urls={v.photoUrl ? [v.photoUrl] : []} onChange={(u) => set(it.key, { photoUrl: u[0] })} max={1} label={v.result === "FAIL" && it.critical ? "Photo (needed)" : "Photo"} />
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                );
            })}

            <div className={card}>
                <div className="mb-2 text-sm font-semibold">Are you ready to ride?</div>
                <div className="space-y-2.5">
                    {READINESS_ITEMS.map((r) => (
                        <label key={r.key} className="flex items-start gap-3 text-sm">
                            <input type="checkbox" checked={!!readiness[r.key]} onChange={(e) => setReadiness({ ...readiness, [r.key]: e.target.checked })} className="mt-0.5 h-5 w-5 accent-[#ea690c]" />
                            <span>{r.label}{!r.required && <span className="text-gray-400"> (optional)</span>}</span>
                        </label>
                    ))}
                </div>
                <p className="mt-2 text-xs text-gray-500">If you're unwell or too tired to ride safely, tell your manager. No delivery target is worth an accident.</p>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else your manager should know (optional)" className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-sm" rows={2} />
            </div>

            {showProblems && problems.length > 0 && (
                <div className={`${card} text-sm text-red-700`}><div className="mb-1 font-semibold">Before you send</div><ul className="ml-4 list-disc">{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
            )}

            <div className="fixed inset-x-0 bottom-[calc(64px+var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))] z-30 border-t bg-white/95 px-4 py-3 backdrop-blur lg:bottom-0">
                <div className="mx-auto flex max-w-xl items-center gap-3">
                    <div className="flex-1 text-xs">
                        <div className="font-semibold">{done} of {ALL_ITEMS.length} checked</div>
                        <div className={disposition === "DO_NOT_DISPATCH" ? "text-red-700" : disposition === "PASS_WITH_MONITORING" ? "text-amber-700" : "text-emerald-700"}>Result: {DISPOSITION_LABEL[disposition]}</div>
                    </div>
                    <button onClick={submit} disabled={busy} className="h-12 rounded-2xl bg-[#ea690c] px-6 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Sending…" : "Send inspection"}</button>
                </div>
            </div>
        </div>
    );
};

const DefectSheet = ({ open, vehicleId, onClose, onDone }: { open: boolean; vehicleId?: string; onClose: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const [category, setCategory] = useState<DefectCategory>("OTHER");
    const [severity, setSeverity] = useState<Severity>("MEDIUM");
    const [description, setDescription] = useState("");
    const [photos, setPhotos] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const submit = async () => {
        if (!vehicleId || !description.trim() || busy) return;
        setBusy(true);
        const r = await fleetService.reportDefect({ vehicleId, category, severity, description, photos });
        setBusy(false);
        if (!r.success) { showToast(r.message, "error"); return; }
        setDescription(""); setPhotos([]);
        onDone();
    };
    return (
        <BottomSheet open={open} onClose={onClose} title="Report a problem with the bike" subtitle="Strange noise, brakes, tyres, lights, box… anything."
            footer={<button onClick={submit} disabled={busy || !description.trim()} className={`${bigBtn} bg-[#ea690c] text-white`}>{busy ? "Sending…" : "Send to manager"}</button>}>
            <div className="space-y-3">
                <label className="block text-sm"><span className="font-semibold">What part?</span>
                    <select value={category} onChange={(e) => setCategory(e.target.value as DefectCategory)} className="mt-1.5 h-12 w-full rounded-2xl border border-gray-200 px-3">{DEFECT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></label>
                <div className="text-sm font-semibold">Can you still ride safely?</div>
                <div className="grid grid-cols-3 gap-2">
                    {([["LOW", "Yes, minor"], ["MEDIUM", "Yes, but needs fixing"], ["CRITICAL", "No, unsafe"]] as [Severity, string][]).map(([s, l]) => (
                        <button key={s} onClick={() => setSeverity(s)} className={`rounded-xl px-2 py-2 text-xs font-semibold ${severity === s ? (s === "CRITICAL" ? "bg-red-600 text-white" : "bg-neutral-900 text-white") : "bg-gray-100"}`}>{l}</button>
                    ))}
                </div>
                {severity === "CRITICAL" && <p className="text-xs text-red-700">Stop riding. Park somewhere safe and call your manager.</p>}
                <label className="block text-sm"><span className="font-semibold">Describe it</span>
                    <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="mt-1.5 w-full rounded-2xl border border-gray-200 p-3" /></label>
                <div className="text-sm font-semibold">Photos</div>
                <PhotoInput urls={photos} onChange={setPhotos} />
            </div>
        </BottomSheet>
    );
};

const getPosition = () => new Promise<{ lat: number; lng: number } | null>((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
});

const IncidentSheet = ({ open, vehicleId, onClose, onDone }: { open: boolean; vehicleId: string | null; onClose: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const [type, setType] = useState<IncidentType | null>(null);
    const [f, setF] = useState({ description: "", locationText: "", injuries: false, policeReported: false, thirdParties: "", cashOnHand: "", photos: [] as string[] });
    const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState<Incident | null>(null);
    useEffect(() => { if (open && type) getPosition().then(setPos); }, [open, type]);
    useEffect(() => { if (!open) { setType(null); setSent(null); } }, [open]);
    const submit = async () => {
        if (!type || !f.description.trim() || busy) return;
        setBusy(true);
        const r = await fleetService.reportIncident({ type, vehicleId, riderId: null, at: Date.now(), latitude: pos?.lat ?? null, longitude: pos?.lng ?? null, locationText: f.locationText, description: f.description, injuries: f.injuries, policeReported: f.policeReported, thirdParties: f.thirdParties, cashOnHand: f.cashOnHand ? Number(f.cashOnHand) : null, photos: f.photos });
        setBusy(false);
        if (!r.success) { showToast(r.message, "error"); return; }
        setF({ description: "", locationText: "", injuries: false, policeReported: false, thirdParties: "", cashOnHand: "", photos: [] });
        setSent(r.data);
    };
    const TYPES: { k: IncidentType; l: string }[] = [{ k: "BREAKDOWN", l: "Bike broke down" }, { k: "ACCIDENT", l: "Accident" }, { k: "THEFT", l: "Bike stolen / missing" }, { k: "NEAR_MISS", l: "Near miss" }, { k: "OTHER", l: "Other danger" }];
    return (
        <BottomSheet open={open} onClose={onClose} title={sent ? "Report sent" : "Emergency or incident"} subtitle={sent ? sent.ref : "Your safety comes first."}
            footer={sent ? <button onClick={onDone} className={`${bigBtn} bg-neutral-900 text-white`}>Done</button> : type ? <button onClick={submit} disabled={busy || !f.description.trim()} className={`${bigBtn} bg-red-600 text-white`}>{busy ? "Sending…" : "Send report"}</button> : undefined}>
            {sent ? (
                <div className="space-y-2 text-sm">
                    <p className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 className="h-5 w-5" />Your manager has been told.</p>
                    <ul className="ml-4 list-disc space-y-1">
                        <li>Stay safe and keep your parcels and cash with you until a rescue rider or your manager collects them.</li>
                        {sent.type === "ACCIDENT" && <li>Don't admit fault or agree any payment. Leave that to M&M.</li>}
                        {sent.type === "THEFT" && <li>Don't try to chase or confront anyone.</li>}
                        <li>Don't ride this bike again until your manager clears it.</li>
                    </ul>
                </div>
            ) : !type ? (
                <div className="space-y-3">
                    <a href="tel:112" className="flex items-center gap-3 rounded-2xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200"><Phone className="h-5 w-5" /><span><b>Someone hurt or in danger? Call 112 first.</b><br />Then report here.</span></a>
                    <div className="grid grid-cols-2 gap-2">
                        {TYPES.map((t) => <button key={t.k} onClick={() => setType(t.k)} className="flex h-16 items-center justify-center rounded-2xl bg-gray-100 px-2 text-sm font-semibold">{t.l}</button>)}
                    </div>
                </div>
            ) : (
                <div className="space-y-3 text-sm">
                    <button onClick={() => setType(null)} className="flex items-center gap-1 text-xs text-[#ea690c]"><ChevronLeft className="h-4 w-4" />{TYPES.find((t) => t.k === type)?.l}</button>
                    <div className="rounded-xl bg-gray-50 p-2 text-xs text-gray-600">{pos ? `Location captured (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})` : "Getting your location… (allow location if asked)"}</div>
                    <input value={f.locationText} onChange={(e) => setF({ ...f, locationText: e.target.value })} placeholder="Where are you? (landmark)" className="h-12 w-full rounded-2xl border border-gray-200 px-3" />
                    <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} placeholder="What happened?" className="w-full rounded-2xl border border-gray-200 p-3" />
                    {(type === "ACCIDENT" || type === "OTHER") && <label className="flex items-center gap-3"><input type="checkbox" checked={f.injuries} onChange={(e) => setF({ ...f, injuries: e.target.checked })} className="h-5 w-5 accent-red-600" />Someone was hurt</label>}
                    {(type === "ACCIDENT" || type === "THEFT") && <>
                        <label className="flex items-center gap-3"><input type="checkbox" checked={f.policeReported} onChange={(e) => setF({ ...f, policeReported: e.target.checked })} className="h-5 w-5 accent-[#ea690c]" />Police are informed</label>
                        <input value={f.thirdParties} onChange={(e) => setF({ ...f, thirdParties: e.target.value })} placeholder="Other vehicle plate / names (if safe to get)" className="h-12 w-full rounded-2xl border border-gray-200 px-3" />
                    </>}
                    <input inputMode="decimal" value={f.cashOnHand} onChange={(e) => setF({ ...f, cashOnHand: e.target.value })} placeholder="Cash you're holding (GHS)" className="h-12 w-full rounded-2xl border border-gray-200 px-3" />
                    <div className="flex items-center gap-2 font-semibold"><Camera className="h-4 w-4" />Photos (only if safe)</div>
                    <PhotoInput urls={f.photos} onChange={(photos) => setF({ ...f, photos })} max={6} />
                    {type === "ACCIDENT" && <p className="flex gap-2 text-xs text-red-700"><XCircle className="h-4 w-4 shrink-0" />Don't admit fault or agree a private settlement.</p>}
                </div>
            )}
        </BottomSheet>
    );
};

export default RiderVehicle;
