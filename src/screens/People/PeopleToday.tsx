/**
 * HR-012 Attendance register: who's in, late or absent today (or any day), with corrections that keep the reason.
 */
import { useMemo, useState } from "react";
import { useToast } from "../../components/ui/toast";
import peopleService from "../../services/peopleService";
import { ATTENDANCE_LABEL, ROLE_LABEL, minutesLate, type AttendanceRow, type AttendanceStatus, type StaffRole } from "../../utils/peopleRules";
import { Btn, Card, Empty, ErrorNote, Field, Input, Loading, Modal, Pill, Select, Stat, Table, TextArea, time, useLoad, useSubmit, type Tone } from "../Fleet/fleetUi";
import { usePeople } from "./PeopleHub";
import { fmtIso, isoDay } from "./peopleUi";

type Row = AttendanceRow & { employeeName: string; role: StaffRole };
const tone = (s: AttendanceStatus): Tone => (s === "PRESENT" ? "green" : s === "LATE" ? "amber" : s === "ABSENT" ? "red" : s === "ON_LEAVE" ? "blue" : "gray");
const SOURCE: Record<string, string> = { RIDER_ONLINE: "Went online in the rider app", STAFF_LOGIN: "Clocked in", REGISTER: "Register", CORRECTION: "Corrected" };

export const PeopleToday = () => {
    const { officeId, settings, openFile } = usePeople();
    const [date, setDate] = useState(isoDay());
    const list = useLoad(() => peopleService.attendance({ date, officeId }), [date, officeId]);
    const [edit, setEdit] = useState<Row | null>(null);
    const rows = useMemo(() => (list.data ?? []).slice().sort((a, b) => (a.clockInAt ?? Infinity) - (b.clockInAt ?? Infinity)), [list.data]);
    const count = (s: AttendanceStatus) => rows.filter((r) => r.status === s).length;
    const isToday = date === isoDay();

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Stat label="Present" value={count("PRESENT")} tone="green" />
                <Stat label="Late" value={count("LATE")} tone={count("LATE") ? "amber" : undefined} hint={`More than ${settings.lateGraceMinutes} min after shift start`} />
                <Stat label="Absent" value={count("ABSENT")} tone={count("ABSENT") ? "red" : undefined} hint={rows.some((r) => r.reported) ? `${rows.filter((r) => r.reported).length} told you in advance` : undefined} />
                <Stat label="On leave" value={count("ON_LEAVE")} />
                <Stat label="Not in yet / day off" value={count("OFF")} />
            </div>
            <Card title={`Attendance register · ${fmtIso(date)}`} actions={<Input type="date" value={date} max={isoDay()} onChange={(e) => e.target.value && setDate(e.target.value)} className="!mt-0 h-8 !w-auto py-0 text-xs" aria-label="Day" />}>
                <p className="border-b px-4 py-2 text-xs text-[#6b7280]">
                    Riders are clocked in when they first go Online in the rider app; other staff clock in from the menu (My HR). Correct a record only with a reason; the change and who made it are kept. Staff can tell you in advance from My HR that they'll be late or absent; that note shows here, and you decide whether to excuse the day. Signing in for someone else is falsification (HR-012).
                </p>
                {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote message={list.error} onRetry={list.reload} /> : rows.length === 0 ? <Empty>Nobody expected on this day.</Empty> : (
                    <Table head={["Name", "Role", "Shift", "In", "Out", "Status", "How", ""]}>
                        {rows.map((r) => {
                            const late = r.clockInAt ? minutesLate(r.date, r.shiftStart, r.clockInAt) : null;
                            return (
                                <tr key={r.employeeId}>
                                    <td className="px-3 py-2"><button className="font-medium hover:underline" onClick={() => openFile(r.employeeId, "attendance")}>{r.employeeName}</button></td>
                                    <td className="px-3 py-2">{ROLE_LABEL[r.role]}</td>
                                    <td className="px-3 py-2">{r.shiftStart}</td>
                                    <td className="px-3 py-2">{time(r.clockInAt)}{late != null && late > settings.lateGraceMinutes && <span className="ml-1 text-xs text-amber-700">+{late} min</span>}</td>
                                    <td className="px-3 py-2">{time(r.clockOutAt)}</td>
                                    <td className="px-3 py-2"><Pill tone={tone(r.status)}>{r.status === "OFF" && isToday ? "Not in yet" : ATTENDANCE_LABEL[r.status]}</Pill></td>
                                    <td className="px-3 py-2 text-xs text-[#6b7280]">{r.source ? SOURCE[r.source] : "—"}{r.reported && <div className="mt-0.5 rounded bg-sky-50 px-1.5 py-0.5 text-sky-900">Told you {r.reported.kind === "LATE" ? `late, in by ${r.reported.expectedAt}` : "absent"}: “{r.reported.reason}”</div>}{r.reason && <div title={r.reason}>“{r.reason}” · {r.correctedByName}</div>}</td>
                                    <td className="px-3 py-2 text-right">{r.status !== "ON_LEAVE" && <Btn small kind="ghost" onClick={() => setEdit(r)}>{r.clockInAt ? "Correct" : "Mark"}</Btn>}</td>
                                </tr>
                            );
                        })}
                    </Table>
                )}
            </Card>
            {edit && <CorrectAttendance row={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
        </div>
    );
};

const toTime = (t?: number | null) => (t ? new Date(t).toTimeString().slice(0, 5) : "");
const fromTime = (date: string, hhmm: string) => (hhmm ? new Date(`${date}T${hhmm}:00`).getTime() : null);

const CorrectAttendance = ({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) => {
    const { showToast } = useToast();
    const { busy, errors, run } = useSubmit();
    const [status, setStatus] = useState<AttendanceStatus>(row.clockInAt ? row.status : "PRESENT");
    const [inAt, setIn] = useState(toTime(row.clockInAt) || row.shiftStart);
    const [outAt, setOut] = useState(toTime(row.clockOutAt));
    const [reason, setReason] = useState("");
    const present = status === "PRESENT" || status === "LATE";
    const save = async () => {
        const ok = await run(() => peopleService.correctAttendance(row.employeeId, { date: row.date, status: present ? "PRESENT" : status, clockInAt: present ? fromTime(row.date, inAt) : null, clockOutAt: present ? fromTime(row.date, outAt) : null, reason }), showToast, "Attendance saved");
        if (ok) onSaved();
    };
    return (
        <Modal title={`${row.employeeName} · ${fmtIso(row.date)}`} subtitle={`Shift starts ${row.shiftStart}`} onClose={onClose}
            footer={<><Btn kind="outline" onClick={onClose}>Cancel</Btn><Btn onClick={save} disabled={busy || !reason.trim()}>Save</Btn></>}>
            <div className="space-y-3">
                <Field label="Status">
                    <Select value={present ? "PRESENT" : status} onChange={(e) => setStatus(e.target.value as AttendanceStatus)}>
                        <option value="PRESENT">Present (late is worked out from the time)</option>
                        <option value="ABSENT">Absent</option>
                        <option value="EXCUSED">Excused (approved by manager)</option>
                        <option value="OFF">Day off / not scheduled</option>
                    </Select>
                </Field>
                {present && (
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Arrived"><Input type="time" value={inAt} onChange={(e) => setIn(e.target.value)} /></Field>
                        <Field label="Left"><Input type="time" value={outAt} onChange={(e) => setOut(e.target.value)} /></Field>
                    </div>
                )}
                <Field label="Reason for the change" error={errors.reason} hint="E.g. “Phone died; arrived 07:25, seen by manager”. Kept with the record.">
                    <TextArea value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
};
