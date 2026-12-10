/**
 * Small helpers shared by the People screens (the generic building blocks come from the fleet screens).
 */
import { useState, type ReactNode } from "react";
import { Loader2, Paperclip } from "lucide-react";
import peopleService from "../../services/peopleService";
import {
    EMPLOYEE_STATUS_LABEL, ROLE_LABEL, TRAINING_STATE_LABEL, competency, type EmployeeStatus, type StaffRole, type TrainingState,
} from "../../utils/peopleRules";
import { Pill, type Tone } from "../Fleet/fleetUi";

export const statusToneOf = (s: EmployeeStatus): Tone =>
    s === "CONFIRMED" ? "green" : s === "PROBATION" || s === "ONBOARDING" || s === "PRE_START" ? "blue" : s === "ACTING" ? "orange" : s === "ON_LEAVE" ? "gray" : s === "SEPARATED" ? "gray" : "red";
export const StatusPill = ({ status }: { status: EmployeeStatus }) => <Pill tone={statusToneOf(status)}>{EMPLOYEE_STATUS_LABEL[status]}</Pill>;
export const RoleText = ({ role }: { role: StaffRole }) => <>{ROLE_LABEL[role]}</>;

export const trainingTone = (s: TrainingState): Tone =>
    s === "AUTHORISED" ? "green" : s === "READY_TO_AUTHORISE" ? "orange" : s === "IN_TRAINING" ? "blue" : s === "REFRESHER_DUE" ? "amber" : s === "NOT_STARTED" ? "gray" : "red";
export const TrainingPill = ({ state }: { state: TrainingState }) => <Pill tone={trainingTone(state)}>{TRAINING_STATE_LABEL[state]}</Pill>;
export const compLabel = (key: string) => competency(key)?.label ?? key;

export const pct = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x * 100)}%`);
export const isoDay = (t = Date.now()) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fmtIso = (s?: string | null) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const currentQuarter = (t = Date.now()) => `${new Date(t).getFullYear()}-Q${Math.floor(new Date(t).getMonth() / 3) + 1}`;
export const quarters = (n = 4) => {
    const out: string[] = [];
    const d = new Date();
    for (let i = 0; i < n; i++) { out.push(currentQuarter(d.getTime())); d.setMonth(d.getMonth() - 3); }
    return out;
};

/** Upload a scan (PDF/photo) and give back its URL. */
export const FileUpload = ({ url, onChange, me = false, label = "Attach scan" }: { url?: string | null; onChange: (url: string | null) => void; me?: boolean; label?: string }) => {
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    return (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            {url ? (
                <>
                    <a href={url} target="_blank" rel="noreferrer" className="text-[#ea690c] underline">View file</a>
                    <button type="button" className="text-xs text-gray-500 underline" onClick={() => onChange(null)}>Remove</button>
                </>
            ) : (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-[#d1d1d1] px-3 py-1.5 text-xs text-[#6b7280] hover:bg-gray-50">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
                    {busy ? "Uploading" : label}
                    <input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy} onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        if (f.size > 10 * 1024 * 1024) { setErr("Files must be under 10 MB."); return; }
                        setBusy(true); setErr(null);
                        const r = await peopleService.upload(f, me);
                        setBusy(false);
                        if (r.success) onChange(r.data.url); else setErr(r.message);
                    }} />
                </label>
            )}
            {err && <span className="text-xs text-red-600">{err}</span>}
        </div>
    );
};

/** A row in an "attention" list that opens something. */
export const AttentionRow = ({ children, onClick, tone = "gray" }: { children: ReactNode; onClick?: () => void; tone?: Tone }) => (
    <li>
        <button type="button" onClick={onClick} disabled={!onClick}
            className={`flex w-full items-center gap-2 px-4 py-2 text-left text-sm ${onClick ? "hover:bg-gray-50" : ""}`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${tone === "red" ? "bg-red-500" : tone === "amber" ? "bg-amber-500" : tone === "orange" ? "bg-[#ea690c]" : tone === "green" ? "bg-emerald-500" : "bg-gray-300"}`} />
            <span className="min-w-0 flex-1">{children}</span>
        </button>
    </li>
);

/** CSV download, Excel-friendly. */
export const downloadCsv = (name: string, rows: (string | number | null | undefined)[][]) => {
    const esc = (v: string | number | null | undefined) => {
        const s = v == null ? "" : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const blob = new Blob(["﻿" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
