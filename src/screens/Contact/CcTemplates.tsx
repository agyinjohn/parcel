/** SMS and WhatsApp templates with parcel fields filled in at send time. Supervisors edit. */
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService from "../../services/contactService";
import { TEMPLATE_FIELDS, renderTemplate, smsSegments, templateProblems, type Channel, type MessageTemplate } from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, TextArea, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";

const SAMPLE = { customerName: "Ama", parcelId: "PF-24A7K", stationName: "Accra Central", stationPhone: "0302 000 111", trackingLink: "https://track.example/PF-24A7K", locationLink: "https://track.example/PF-24A7K&share=location", amount: "25.00", date: "Tue 12 Dec", agentName: "Esi", ticketRef: "CC-1042" };

export const CcTemplates = () => {
    const { isSupervisor } = useCc();
    const { showToast } = useToast();
    const list = useLoad(() => contactService.templates(), []);
    const [edit, setEdit] = useState<Partial<MessageTemplate> | null>(null);
    const remove = async (t: MessageTemplate) => {
        if (!window.confirm(`Delete “${t.name}”?`)) return;
        const r = await contactService.deleteTemplate(t.id);
        if (r.success) { showToast("Deleted", "success"); list.reload(); } else showToast(r.message, "error");
    };
    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-[#6b7280]">Shown with sample details. Fields in {"{{double braces}}"} are filled from the parcel when sent.</p>
                {isSupervisor && <Btn className="ml-auto" onClick={() => setEdit({ name: "", channel: "SMS", body: "" })}><Plus className="h-4 w-4" />New template</Btn>}
            </div>
            {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : !(list.data ?? []).length ? <Empty>No templates yet.</Empty> : (
                <div className="grid gap-4 md:grid-cols-2">
                    {(list.data ?? []).map((t) => {
                        const text = renderTemplate(t.body, SAMPLE);
                        return (
                            <Card key={t.id} title={<span className="flex items-center gap-2">{t.name}<Pill tone={t.channel === "WHATSAPP" ? "green" : "blue"}>{t.channel === "WHATSAPP" ? "WhatsApp" : "SMS"}</Pill></span>}
                                actions={isSupervisor && <><Btn small kind="ghost" onClick={() => setEdit(t)}><Pencil className="h-3.5 w-3.5" /></Btn><Btn small kind="ghost" onClick={() => remove(t)}><Trash2 className="h-3.5 w-3.5" /></Btn></>}>
                                <div className="px-4 py-3">
                                    <p className="whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm">{text}</p>
                                    <p className="mt-1 text-xs text-[#6b7280]">{t.channel === "SMS" ? `${text.length} characters · ${smsSegments(text)} part${smsSegments(text) > 1 ? "s" : ""}` : "WhatsApp template (must be approved by Meta before use outside the reply window)"}</p>
                                </div>
                            </Card>
                        );
                    })}
                </div>
            )}
            {edit && <TemplateEditor t={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); list.reload(); }} />}
        </div>
    );
};

const TemplateEditor = ({ t, onClose, onDone }: { t: Partial<MessageTemplate>; onClose: () => void; onDone: () => void }) => {
    const { showToast } = useToast();
    const { busy, errors: se, run } = useSubmit();
    const [f, setF] = useState({ ...t, name: t.name ?? "", channel: t.channel ?? "SMS", body: t.body ?? "" });
    const e = { ...templateProblems(f), ...se };
    const preview = renderTemplate(f.body, SAMPLE);
    return (
        <Modal wide title={t.id ? "Edit template" : "New template"} onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn disabled={busy || Object.keys(templateProblems(f)).length > 0} onClick={async () => { if (await run(() => contactService.saveTemplate({ ...f, name: f.name.trim(), body: f.body.trim() }), showToast, "Saved")) onDone(); }}>Save</Btn></>}>
            <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Name" className="sm:col-span-2" error={f.name ? e.name : undefined}><Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} /></Field>
                    <Field label="Channel"><Select value={f.channel} onChange={(x) => setF({ ...f, channel: x.target.value as Channel })}><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option></Select></Field>
                </div>
                <Field label="Message" error={f.body ? e.body : undefined}><TextArea rows={5} value={f.body} onChange={(x) => setF({ ...f, body: x.target.value })} /></Field>
                <div className="flex flex-wrap gap-1">
                    {TEMPLATE_FIELDS.map((k) => <button key={k} type="button" onClick={() => setF({ ...f, body: `${f.body}{{${k}}}` })} className="rounded border border-gray-200 px-1.5 py-0.5 font-mono text-[11px] hover:bg-gray-50">{`{{${k}}}`}</button>)}
                </div>
                <div><p className="text-xs font-semibold uppercase text-[#6b7280]">Preview</p><p className="whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm">{preview || "—"}</p>
                    {f.channel === "SMS" && <p className="mt-1 text-xs text-[#6b7280]">{preview.length} characters · {smsSegments(preview)} part{smsSegments(preview) > 1 ? "s" : ""}</p>}</div>
            </div>
        </Modal>
    );
};
