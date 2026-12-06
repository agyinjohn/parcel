/**
 * HR-007 step 6: the offer / appointment letter, printed from the personnel file. It is a draft for HR to check,
 * print and sign; the signed copy goes back into the file as the CONTRACT (or ASSIGNMENT_LETTER) document.
 */
import type { Employee } from "../../services/peopleService";
import { DEVELOPMENTAL_TYPES, EMPLOYMENT_TYPE_LABEL, ROLE_LABEL } from "../../utils/peopleRules";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const date = (t?: number | null) => (t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "____________");
const ghs = (n?: number | null) => (n == null ? "____________" : `GHS ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export const offerLetterHtml = (e: Employee, probationMonths: number) => {
    const developmental = DEVELOPMENTAL_TYPES.includes(e.employmentType);
    const permanent = e.employmentType === "PERMANENT";
    const rows: [string, string][] = [
        ["Position", `${e.jobTitle} (${ROLE_LABEL[e.role]})`],
        ["Station", e.officeName ?? ""],
        ["Reports to", e.supervisorName ?? "The branch manager"],
        ["Type of engagement", EMPLOYMENT_TYPE_LABEL[e.employmentType]],
        ["Start date", date(e.startDate)],
        ...(e.endDate ? [["End date", date(e.endDate)] as [string, string]] : []),
        ...(permanent ? [["Probation", `${probationMonths} months from the start date, with check-ins at weeks 2 and 4 and months 2 and 3`] as [string, string]] : []),
        ["Monthly salary", ghs(e.monthlySalary)],
        ["Allowances", e.allowances ? ghs(e.allowances) : "None"],
        ...(e.shiftStart ? [["Working hours", `Shift starts ${e.shiftStart}, as rostered`] as [string, string]] : []),
    ];
    return `<!doctype html><html><head><meta charset="utf-8"><title>${developmental ? "Assignment letter" : "Offer of employment"}: ${esc(e.name)}</title>
<style>
body{font:14px/1.55 Georgia,serif;color:#111;max-width:720px;margin:40px auto;padding:0 24px}
h1{font-size:20px;margin:0 0 4px}.muted{color:#555}table{border-collapse:collapse;width:100%;margin:16px 0}
td{border:1px solid #ccc;padding:6px 10px;vertical-align:top}td:first-child{width:34%;background:#f6f6f6;font-weight:bold}
ol li{margin-bottom:6px}.sig{display:flex;gap:48px;margin-top:48px}.sig div{flex:1;border-top:1px solid #111;padding-top:6px}
.draft{border:1px dashed #c60;color:#c60;padding:6px 10px;font:12px sans-serif;margin-bottom:16px}
@media print{.draft{display:none}}
</style></head><body>
<div class="draft">Draft from ParcelFlow HR. Check every figure before printing, then file the signed copy in the personnel file.</div>
<p class="muted">${date(Date.now())}</p>
<p><b>${esc(e.name)}</b><br>${esc(e.phoneNumber)}${e.staffNo ? `<br>Staff no. ${esc(e.staffNo)}` : ""}</p>
<h1>${developmental ? "Letter of assignment" : "Offer of employment"}</h1>
<p>Dear ${esc(e.name.split(" ")[0])},</p>
<p>We are pleased to ${developmental ? "confirm your assignment" : "offer you employment"} on the terms below. ${developmental ? "This is a developmental assignment and does not create permanent employment." : ""}</p>
<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table>
${developmental && e.objectives ? `<p><b>Objectives for the assignment</b></p><p>${esc(e.objectives).replace(/\n/g, "<br>")}</p><p>You will receive a written assessment against these objectives before the end date.</p>` : ""}
<p><b>Your main obligations</b></p>
<ol>
<li>Do no controlled work (taking parcels, collecting cash, riding, cash-up, dispatch) until you are trained and signed off for it.</li>
<li>Account for every parcel, cash amount, vehicle, key and fuel advance given to you. These are recorded against your name and must be cleared before any transfer or exit.</li>
<li>Follow the company's SOPs, safety rules and the reasonable instructions of your supervisor.</li>
<li>Report to work on time, and tell your manager before your shift if you will be late or absent.</li>
${permanent ? `<li>Your appointment is confirmed only after a satisfactory probation review. Either side may end employment during probation with the notice stated in the contract.</li>` : ""}
</ol>
<p><b>Confidentiality.</b> Customer names, phone numbers, addresses, parcel contents and company records are confidential. You may use them only to do your job, during and after your ${developmental ? "assignment" : "employment"}.</p>
<p>The full terms are in your ${developmental ? "assignment agreement" : "contract of employment"} and the staff handbook. Please sign below to accept and return a copy by ${date(e.startDate)}.</p>
<div class="sig"><div>For the company<br><span class="muted">Name, title and date</span></div><div>Accepted by ${esc(e.name)}<br><span class="muted">Signature and date</span></div></div>
</body></html>`;
};

export const printOfferLetter = (e: Employee, probationMonths: number) => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(offerLetterHtml(e, probationMonths));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
};
