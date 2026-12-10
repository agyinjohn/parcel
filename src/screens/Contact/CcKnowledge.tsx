/** Call scripts, answers to common questions and policies. Agents search; supervisors edit. */
import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import contactService from "../../services/contactService";
import { ARTICLE_KIND_LABEL, TASK_KIND_LABEL, searchArticles, type Article, type ArticleKind, type TaskKind } from "../../utils/ccRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, TextArea, day, useLoad, useSubmit } from "../Fleet/fleetUi";
import { useCc } from "./CcHub";

const KINDS: (TaskKind | "INBOUND")[] = [...(Object.keys(TASK_KIND_LABEL) as TaskKind[]), "INBOUND"];

export const CcKnowledge = () => {
    const { isSupervisor } = useCc();
    const { showToast } = useToast();
    const list = useLoad(() => contactService.articles(), []);
    const [q, setQ] = useState("");
    const [kind, setKind] = useState<ArticleKind | "">("");
    const [openId, setOpenId] = useState<string | null>(null);
    const [edit, setEdit] = useState<Partial<Article> | null>(null);
    const shown = useMemo(() => searchArticles((list.data ?? []).filter((a) => !kind || a.kind === kind), q), [list.data, q, kind]);
    const open = shown.find((a) => a.id === openId) ?? shown[0];
    const remove = async (a: Article) => {
        if (!window.confirm(`Delete “${a.title}”?`)) return;
        const r = await contactService.deleteArticle(a.id);
        if (r.success) { showToast("Deleted", "success"); list.reload(); } else showToast(r.message, "error");
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
                <label className="relative min-w-[16rem] flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: storage charge, refund, wrong address…" aria-label="Search scripts and answers"
                        className="h-10 w-full rounded-lg border border-[#d1d1d1] pl-9 pr-3 text-sm focus:border-[#ea690c] focus:outline-none" />
                </label>
                <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as ArticleKind | "")} className="!mt-0 w-auto">
                    <option value="">Everything</option>
                    {(Object.keys(ARTICLE_KIND_LABEL) as ArticleKind[]).map((k) => <option key={k} value={k}>{k === "POLICY" ? "Policies" : `${ARTICLE_KIND_LABEL[k]}s`}</option>)}
                </Select>
                {isSupervisor && <Btn onClick={() => setEdit({ kind: "ANSWER", title: "", body: "", tags: [] })}><Plus className="h-4 w-4" />Add</Btn>}
            </div>
            {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : !shown.length ? <Empty>Nothing matches.</Empty> : (
                <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
                    <Card className="lg:col-span-1">
                        <ul className="max-h-[70vh] divide-y overflow-y-auto">
                            {shown.map((a) => (
                                <li key={a.id}>
                                    <button onClick={() => setOpenId(a.id)} className={`w-full px-4 py-2.5 text-left hover:bg-gray-50 ${open?.id === a.id ? "bg-orange-50" : ""}`}>
                                        <div className="text-sm font-medium">{a.title}</div>
                                        <div className="mt-0.5 flex flex-wrap gap-1"><Pill tone={a.kind === "SCRIPT" ? "blue" : a.kind === "POLICY" ? "amber" : "gray"}>{ARTICLE_KIND_LABEL[a.kind]}</Pill>{a.tags.slice(0, 3).map((t) => <span key={t} className="text-[11px] text-[#9ca3af]">#{t}</span>)}</div>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </Card>
                    {open && (
                        <Card className="lg:col-span-2" title={open.title} actions={isSupervisor && <>
                            <Btn small kind="outline" onClick={() => setEdit(open)}><Pencil className="h-3.5 w-3.5" />Edit</Btn>
                            <Btn small kind="ghost" onClick={() => remove(open)}><Trash2 className="h-3.5 w-3.5" /></Btn></>}>
                            <div className="space-y-3 px-4 py-3">
                                <div className="whitespace-pre-line text-sm leading-relaxed text-neutral-800">{open.body}</div>
                                {open.forKinds?.length ? <p className="text-xs text-[#6b7280]">Shown on: {open.forKinds.map((k) => (k === "INBOUND" ? "Inbound calls" : TASK_KIND_LABEL[k])).join(", ")}</p> : null}
                                <p className="text-xs text-[#9ca3af]">Updated {day(open.updatedAt)}{open.updatedByName && ` by ${open.updatedByName}`}</p>
                            </div>
                        </Card>
                    )}
                </div>
            )}
            {edit && <ArticleEditor a={edit} onClose={() => setEdit(null)} onDone={(a) => { setEdit(null); setOpenId(a.id); list.reload(); }} />}
        </div>
    );
};

const ArticleEditor = ({ a, onClose, onDone }: { a: Partial<Article>; onClose: () => void; onDone: (a: Article) => void }) => {
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [f, setF] = useState({ ...a, kind: a.kind ?? "ANSWER", title: a.title ?? "", body: a.body ?? "", tags: a.tags ?? [], forKinds: a.forKinds ?? [] });
    const [tags, setTags] = useState((a.tags ?? []).join(", "));
    const save = async () => {
        const r = await run(() => contactService.saveArticle({ ...f, title: f.title.trim(), body: f.body.trim(), tags: tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean), forKinds: f.kind === "SCRIPT" ? f.forKinds : undefined }), showToast, "Saved");
        if (r) onDone(r);
    };
    return (
        <Modal wide title={a.id ? "Edit" : "Add a script or answer"} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !f.title.trim() || !f.body.trim()}>Save</Btn></>}>
            <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ArticleKind })}>{(Object.keys(ARTICLE_KIND_LABEL) as ArticleKind[]).map((k) => <option key={k} value={k}>{ARTICLE_KIND_LABEL[k]}</option>)}</Select></Field>
                    <Field label="Title" className="sm:col-span-2" error={errors.title}><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
                </div>
                <Field label="Text" error={errors.body} hint="Plain text. Keep scripts short and in the words agents actually say."><TextArea rows={10} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
                <Field label="Tags" hint="Comma-separated words that help search."><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
                {f.kind === "SCRIPT" && (
                    <div>
                        <p className="mb-1 text-sm font-medium">Show on these calls</p>
                        <div className="flex flex-wrap gap-1.5">
                            {KINDS.map((k) => { const on = f.forKinds.includes(k); return (
                                <button key={k} type="button" aria-pressed={on} onClick={() => setF({ ...f, forKinds: on ? f.forKinds.filter((x) => x !== k) : [...f.forKinds, k] })}
                                    className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-[#ea690c] bg-orange-50 text-[#c2570a]" : "border-gray-200"}`}>{k === "INBOUND" ? "Inbound" : TASK_KIND_LABEL[k]}</button>
                            ); })}
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};
