/**
 * HR-007 to HR-009 and HR-026: staff list, adding someone, and critical roles with their backups.
 */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, UserPlus } from "lucide-react";
import { useToast } from "../../components/ui/toast";
import peopleService, { type CriticalRole, type EmployeeInput } from "../../services/peopleService";
import {
    DEVELOPMENTAL_TYPES, EMPLOYEE_STATUS_LABEL, backupTestDue, EMPLOYMENT_TYPE_LABEL, ROLE_LABEL, type EmployeeStatus, type EmploymentType, type StaffRole,
} from "../../utils/peopleRules";
import { Btn, Card, Check, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Table, TextArea, day, fromDateInput, money, toDateInput, useLoad, useSubmit, type Tone } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { StatusPill, compLabel } from "./peopleUi";

export const PeopleStaff = () => {
    const { staff, reloadStaff, isAdmin, openFile, officeId } = usePeople();
    const [params] = useSearchParams();
    const [q, setQ] = useState("");
    const [role, setRole] = useState(params.get("role") ?? "");
    const [status, setStatus] = useState(params.get("status") ?? "");
    const [quick, setQuick] = useState(params.get("filter") ?? "");
    const [adding, setAdding] = useState(false);
    const list = useMemo(() => staff.filter((e) =>
        (!q || `${e.name} ${e.staffNo} ${e.phoneNumber} ${e.jobTitle}`.toLowerCase().includes(q.toLowerCase())) &&
        (!role || e.role === role) && (!status || e.status === status) &&
        (quick !== "incomplete" || (e.fileHave ?? 0) < (e.fileRequired ?? 0)) &&
        (quick !== "untrained" || (e.untrainedControlled?.length ?? 0) > 0),
    ), [staff, q, role, status, quick]);

    return (
        <div className="space-y-4">
            <Card title={`Staff (${list.length})`} actions={<Btn small onClick={() => setAdding(true)}><UserPlus className="mr-1 inline h-4 w-4" />Add someone</Btn>}>
                <div className="flex flex-wrap gap-2 border-b px-4 py-3">
                    <div className="relative min-w-[200px] flex-1">
                        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, staff no. or phone" className="!mt-0 pl-8" aria-label="Search staff" />
                    </div>
                    <Select value={role} onChange={(e) => setRole(e.target.value)} className="!mt-0 !w-auto" aria-label="Role"><option value="">All roles</option>{(Object.keys(ROLE_LABEL) as StaffRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>
                    <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!mt-0 !w-auto" aria-label="Status"><option value="">Any status</option>{(Object.keys(EMPLOYEE_STATUS_LABEL) as EmployeeStatus[]).filter((s) => s !== "SEPARATED").map((s) => <option key={s} value={s}>{EMPLOYEE_STATUS_LABEL[s]}</option>)}</Select>
                    <Select value={quick} onChange={(e) => setQuick(e.target.value)} className="!mt-0 !w-auto" aria-label="Show"><option value="">Everyone</option><option value="incomplete">File incomplete</option><option value="untrained">Not signed off for controlled work</option></Select>
                </div>
                {list.length === 0 ? <Empty>No one matches.</Empty> : (
                    <Table head={["Name", "Role", ...(officeId || !isAdmin ? [] : ["Station"]), "Type", "Status", "File", "Training", "Started", ...(isAdmin ? ["Salary"] : [])]}>
                        {list.map((e) => (
                            <tr key={e.id} className="cursor-pointer hover:bg-gray-50" onClick={() => openFile(e.id)}>
                                <td className="px-3 py-2"><div className="font-medium">{e.name}</div><div className="text-xs text-[#6b7280]">{e.staffNo} · {e.phoneNumber}</div></td>
                                <td className="px-3 py-2">{e.jobTitle}</td>
                                {!(officeId || !isAdmin) && <td className="px-3 py-2">{e.officeName}</td>}
                                <td className="px-3 py-2">{EMPLOYMENT_TYPE_LABEL[e.employmentType]}{e.endDate && <div className="text-xs text-[#6b7280]">to {day(e.endDate)}</div>}</td>
                                <td className="px-3 py-2"><StatusPill status={e.status} />{(e.openCases ?? 0) > 0 && <div className="mt-0.5 text-xs text-amber-700">{e.openCases} open case{e.openCases === 1 ? "" : "s"}</div>}</td>
                                <td className="px-3 py-2"><Pill tone={(e.fileHave ?? 0) >= (e.fileRequired ?? 0) ? "green" : "amber"}>{e.fileHave}/{e.fileRequired}</Pill></td>
                                <td className="px-3 py-2">{e.untrainedControlled?.length ? <span className="text-xs text-red-700" title={e.untrainedControlled.map(compLabel).join(", ")}>{e.untrainedControlled.length} not signed off</span> : <Pill tone="green">Cleared</Pill>}</td>
                                <td className="whitespace-nowrap px-3 py-2">{day(e.startDate)}</td>
                                {isAdmin && <td className="whitespace-nowrap px-3 py-2">{money(e.monthlySalary)}</td>}
                            </tr>
                        ))}
                    </Table>
                )}
            </Card>
            <Succession highlight={params.get("filter") === "backups"} />
            {adding && <AddEmployee onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); reloadStaff(); openFile(id, "onboarding"); }} />}
        </div>
    );
};

const READINESS: Record<string, { text: string; tone: Tone }> = { READY: { text: "Ready now", tone: "green" }, DEVELOPING: { text: "Developing", tone: "amber" }, NONE: { text: "No backup", tone: "red" } };

const Succession = ({ highlight }: { highlight: boolean }) => {
    const { officeId, openFile } = usePeople();
    const { showToast } = useToast();
    const list = useLoad(() => peopleService.listCriticalRoles({ officeId }), [officeId]);
    const [edit, setEdit] = useState<Partial<CriticalRole> | null>(null);
    const [testing, setTesting] = useState<CriticalRole | null>(null);
    return (
        <Card title="Critical roles and backups" className={highlight ? "ring-2 ring-[#ea690c]" : ""} actions={<Btn small kind="outline" onClick={() => setEdit({})}>Add a critical role</Btn>}>
            <p className="border-b px-4 py-2 text-xs text-[#6b7280]">HR-026: every role the station can't run without (branch manager, cash-up, dispatch) needs a named backup. A backup is “ready” only when they're signed off on every controlled skill of that role. Review at least every 6 months, and test each backup at least once a year: let them run the role (acting cover counts) and record how it went.</p>
            {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : !list.data?.length ? <Empty>No critical roles recorded yet.</Empty> : (
                <Table head={["Role", "Holder", "Backup", "Readiness", "Last tested", "Last reviewed", ""]}>
                    {list.data.map((c) => (
                        <tr key={c.id}>
                            <td className="px-3 py-2"><div className="font-medium">{c.title}</div><div className="max-w-xs truncate text-xs text-[#6b7280]" title={c.criticalTasks}>{c.officeName} · {c.criticalTasks}</div></td>
                            <td className="px-3 py-2"><button className="hover:underline" onClick={() => openFile(c.holderId)}>{c.holderName}</button></td>
                            <td className="px-3 py-2">{c.backupId ? <button className="hover:underline" onClick={() => openFile(c.backupId!, "training")}>{c.backupName}</button> : "—"}</td>
                            <td className="px-3 py-2"><Pill tone={READINESS[c.readiness].tone}>{READINESS[c.readiness].text}</Pill></td>
                            <td className="px-3 py-2">
                                {c.lastTestedAt ? <>{day(c.lastTestedAt)}{c.lastTest && <div className={`text-xs ${c.lastTest.result === "READY" ? "text-green-700" : "text-amber-700"}`} title={c.lastTest.note}>{c.lastTest.result === "READY" ? "Ran it well" : "Needs more work"}</div>}</> : "Never"}
                                {c.backupId && backupTestDue(c.lastTestedAt ?? null, Date.now()) && <div className="text-xs text-amber-700">Test due</div>}
                            </td>
                            <td className="px-3 py-2">{day(c.lastReviewedAt)}{c.lastReviewedAt && Date.now() - c.lastReviewedAt > 182 * 864e5 && <div className="text-xs text-amber-700">Review due</div>}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right">
                                <Btn small kind="ghost" onClick={async () => { const r = await peopleService.reviewCriticalRole(c.id); if (r.success) { showToast("Marked as reviewed", "success"); list.reload(); } else showToast(r.message, "error"); }}>Reviewed</Btn>
                                {c.backupId && <Btn small kind="ghost" onClick={() => setTesting(c)}>Record a test</Btn>}
                                <Btn small kind="ghost" onClick={() => setEdit(c)}>Edit</Btn>
                            </td>
                        </tr>
                    ))}
                </Table>
            )}
            {testing && <BackupTest role={testing} onClose={() => setTesting(null)} onSaved={() => { setTesting(null); list.reload(); }} />}
            {edit && <CriticalRoleForm role={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
        </Card>
    );
};

const BackupTest = ({ role, onClose, onSaved }: { role: CriticalRole; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [result, setResult] = useState<"READY" | "NEEDS_WORK">("READY");
    const [note, setNote] = useState("");
    const [on, setOn] = useState(toDateInput(Date.now()));
    const save = async () => {
        const ok = await run(() => peopleService.testBackup(role.id, { result, note, at: fromDateInput(on) ?? Date.now() }), showToast, "Test recorded");
        if (ok) onSaved();
    };
    return (
        <Modal title={`Backup test: ${role.title}`} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !note.trim()}>Save</Btn></>}>
            <div className="space-y-3">
                <p className="text-sm text-[#6b7280]">{role.backupName} covering for {role.holderName}. Completed acting cover is recorded automatically.</p>
                <Field label="Date"><Input type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Field>
                <Field label="How did it go?"><Select value={result} onChange={(e) => setResult(e.target.value as "READY" | "NEEDS_WORK")}><option value="READY">Ran the role well</option><option value="NEEDS_WORK">Needs more work</option></Select></Field>
                <Field label="What they covered and how it went"><TextArea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Ran the morning cash-up and dispatch for two days; deposit was on time." /></Field>
            </div>
        </Modal>
    );
};

const CriticalRoleForm = ({ role, onClose, onSaved }: { role: Partial<CriticalRole>; onClose: () => void; onSaved: () => void }) => {
    const { staff } = usePeople();
    const { showToast } = useToast();
    const { busy, run } = useSubmit();
    const [title, setTitle] = useState(role.title ?? "Branch manager");
    const [holderId, setHolder] = useState(role.holderId ?? "");
    const [backupId, setBackup] = useState(role.backupId ?? "");
    const [tasks, setTasks] = useState(role.criticalTasks ?? "");
    const holder = staff.find((e) => e.id === holderId);
    const save = async () => {
        const ok = await run(() => peopleService.saveCriticalRole({ id: role.id, officeId: holder?.officeId ?? "", title, holderId, backupId: backupId || null, criticalTasks: tasks }), showToast, "Saved");
        if (ok) onSaved();
    };
    return (
        <Modal title={role.id ? "Edit critical role" : "Add a critical role"} onClose={onClose} footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !holderId || !title.trim() || !tasks.trim()}>Save</Btn></>}>
            <div className="space-y-3">
                <Field label="Role"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="Held by"><Select value={holderId} onChange={(e) => setHolder(e.target.value)}><option value="">Choose…</option>{staff.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle} · {e.officeName}</option>)}</Select></Field>
                <Field label="Backup" hint="Someone at the same station who could step in tomorrow, or who is being trained to."><Select value={backupId} onChange={(e) => setBackup(e.target.value)}><option value="">No backup yet</option>{staff.filter((e) => e.id !== holderId && (!holder || e.officeId === holder.officeId)).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle}</option>)}</Select></Field>
                <Field label="Critical tasks" hint="What would stop if this person were away: e.g. daily cash-up and bank deposit, morning dispatch, vehicle keys."><TextArea value={tasks} onChange={(e) => setTasks(e.target.value)} /></Field>
            </div>
        </Modal>
    );
};

const SHIFT: Record<StaffRole, string> = { RIDER: "07:30", FRONTDESK: "07:30", MANAGER: "07:00", CALLER: "08:00", ADMIN: "08:00" };
const TITLE: Record<StaffRole, string> = { RIDER: "Dispatch rider", FRONTDESK: "Front desk officer", MANAGER: "Branch manager", CALLER: "Call centre agent", ADMIN: "HQ administrator" };

export const AddEmployee = ({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) => {
    const { isAdmin, stations, staff, officeId } = usePeople();
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [f, setF] = useState<Partial<EmployeeInput> & { start: string; end: string; salary: string; allow: string }>({
        role: "RIDER", employmentType: "PERMANENT", officeId: officeId ?? (isAdmin ? "" : staff[0]?.officeId ?? ""), start: toDateInput(Date.now()), end: "", salary: "", allow: "", createAccess: false,
    });
    const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
    const devType = DEVELOPMENTAL_TYPES.includes(f.employmentType as EmploymentType);
    const needsEnd = devType || f.employmentType === "FIXED_TERM";
    const save = async () => {
        const out = await run(() => peopleService.createEmployee({
            name: f.name ?? "", phoneNumber: f.phoneNumber ?? "", email: f.email || null, role: f.role as StaffRole, jobTitle: f.jobTitle || TITLE[f.role as StaffRole],
            officeId: f.officeId ?? "", employmentType: f.employmentType as EmploymentType, startDate: fromDateInput(f.start) ?? 0, endDate: needsEnd ? fromDateInput(f.end) : null,
            supervisorId: f.supervisorId || null, shiftStart: f.shiftStart || SHIFT[f.role as StaffRole], emergencyContact: f.emergencyContact || null,
            monthlySalary: isAdmin && f.salary ? Number(f.salary) : null, allowances: isAdmin && f.allow ? Number(f.allow) : null, createAccess: f.createAccess,
            objectives: devType ? f.objectives || null : null,
        }), showToast, "Added. Work through onboarding next.");
        if (out) onSaved(out.id);
    };
    return (
        <Modal wide title="Add someone to the staff list" subtitle="Recruitment happens outside ParcelFlow; start here once the offer is accepted." onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy}>Add</Btn></>}>
            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Full name" error={errors.name}><Input value={f.name ?? ""} onChange={(e) => set({ name: e.target.value })} /></Field>
                <Field label="Phone" error={errors.phoneNumber}><Input inputMode="tel" value={f.phoneNumber ?? ""} onChange={(e) => set({ phoneNumber: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="024…" /></Field>
                <Field label="Role" error={errors.role}><Select value={f.role} onChange={(e) => set({ role: e.target.value as StaffRole, jobTitle: "" })}>{(Object.keys(ROLE_LABEL) as StaffRole[]).filter((r) => isAdmin || r !== "ADMIN").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
                <Field label="Job title"><Input value={f.jobTitle ?? ""} onChange={(e) => set({ jobTitle: e.target.value })} placeholder={TITLE[f.role as StaffRole]} /></Field>
                <Field label="Station" error={errors.officeId}>
                    <Select value={f.officeId} onChange={(e) => set({ officeId: e.target.value })} disabled={!isAdmin}>
                        <option value="">Choose…</option>
                        {(isAdmin ? stations : stations.filter((s) => s.id === f.officeId)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {!isAdmin && f.officeId && !stations.some((s) => s.id === f.officeId) && <option value={f.officeId}>My station</option>}
                    </Select>
                </Field>
                <Field label="Employment type"><Select value={f.employmentType} onChange={(e) => set({ employmentType: e.target.value as EmploymentType })}>{(Object.keys(EMPLOYMENT_TYPE_LABEL) as EmploymentType[]).map((t) => <option key={t} value={t}>{EMPLOYMENT_TYPE_LABEL[t]}</option>)}</Select></Field>
                <Field label="Start date" error={errors.startDate}><Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} /></Field>
                {needsEnd && <Field label="End date" error={errors.endDate}><Input type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} /></Field>}
                <Field label={devType ? "Supervisor (required)" : "Supervisor"} error={errors.supervisorId}>
                    <Select value={f.supervisorId ?? ""} onChange={(e) => set({ supervisorId: e.target.value })}><option value="">—</option>{staff.filter((e) => ["MANAGER", "ADMIN", "FRONTDESK"].includes(e.role)).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.jobTitle}</option>)}</Select>
                </Field>
                <Field label="Shift starts" hint="Used to work out lateness."><Input type="time" value={f.shiftStart ?? SHIFT[f.role as StaffRole]} onChange={(e) => set({ shiftStart: e.target.value })} /></Field>
                {devType && <Field label="Learning and performance objectives (required)" error={errors.objectives} className="sm:col-span-2" hint="HR-023: what they'll learn and be able to do, and by when. Assessed at the end of the assignment."><TextArea value={f.objectives ?? ""} onChange={(e) => set({ objectives: e.target.value })} /></Field>}
                <Field label="Emergency contact" className="sm:col-span-2"><Input value={f.emergencyContact ?? ""} onChange={(e) => set({ emergencyContact: e.target.value })} placeholder="Name, relationship, phone" /></Field>
                {isAdmin && (
                    <>
                        <Field label="Monthly salary (GHS)"><Input type="number" min={0} value={f.salary} onChange={(e) => set({ salary: e.target.value })} /></Field>
                        <Field label="Allowances (GHS)"><Input type="number" min={0} value={f.allow} onChange={(e) => set({ allow: e.target.value })} /></Field>
                    </>
                )}
                <div className="sm:col-span-2"><Check checked={!!f.createAccess} onChange={(v) => set({ createAccess: v })}>Create their ParcelFlow login now (otherwise it's created at the “access” step of onboarding)</Check></div>
                {!isAdmin && <p className="text-xs text-[#6b7280] sm:col-span-2">Pay is set by HQ.</p>}
            </div>
        </Modal>
    );
};
