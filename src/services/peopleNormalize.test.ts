import { describe, expect, it } from "vitest";
import { datesToMillis, employeeIdsIn, normalizeCriticalRole, normalizeExit, normalizeMovement, normalizeSession, toMillis, type NameLookup } from "./peopleNormalize";

const n: NameLookup = {
    employee: (id) => ({ e1: "Ama Mensah", e2: "Kojo Badu", e3: "Yaw Owusu" } as Record<string, string>)[id ?? ""],
    office: (id) => ({ o1: "Accra Central", o2: "Kumasi Adum" } as Record<string, string>)[id ?? ""],
};

describe("HR records from the server", () => {
    it("turns the server's training session (ids + text date) into attendees with names", () => {
        const before = normalizeSession({ id: "s1", title: "Cash", competency: "cash", date: "2026-12-14", trainerName: "T", officeId: "o1", employeeIds: ["e1", "e2"], attended: [] }, n);
        expect(before.attendees).toEqual([
            { employeeId: "e1", name: "Ama Mensah", attended: null },
            { employeeId: "e2", name: "Kojo Badu", attended: null },
        ]);
        expect(before.date).toBe(new Date("2026-12-14T00:00:00").getTime());
        expect(before.officeName).toBe("Accra Central");
        const after = normalizeSession({ id: "s1", date: 1765670400000, employeeIds: ["e1", "e2", "x9"], attended: ["e2"] }, n);
        expect(after.attendees.map((a) => a.attended)).toEqual([false, true, false]);
        expect(after.attendees[2].name).toBe("Unknown staff member");
        const nobody = normalizeSession({ id: "s2", date: 1, employeeIds: ["e1"], attended: [], attendanceRecordedAt: 9 }, n);
        expect(nobody.attendees[0].attended).toBe(false);
    });

    it("leaves a session alone when the server already sends attendees", () => {
        const s = { id: "s1", date: 5, attendees: [{ employeeId: "e1", name: "From server", attended: true }], officeName: "Server office" };
        expect(normalizeSession(s, n)).toEqual(s);
    });

    it("fills missing names on critical roles, moves and exits, without overwriting ones the server sends", () => {
        expect(normalizeCriticalRole({ holderId: "e1", backupId: "e2", officeId: "o1" }, n)).toMatchObject({ holderName: "Ama Mensah", backupName: "Kojo Badu", officeName: "Accra Central" });
        expect(normalizeCriticalRole({ holderId: "e1", holderName: "Server name", backupId: null }, n)).toMatchObject({ holderName: "Server name", backupId: null });
        expect(normalizeCriticalRole({ holderId: "e1", backupId: null }, n).backupName).toBeUndefined();
        expect(normalizeMovement({ employeeId: "e3", fromOfficeId: "o1", toOfficeId: "o2" }, n)).toMatchObject({ employeeName: "Yaw Owusu", fromOfficeName: "Accra Central", toOfficeName: "Kumasi Adum" });
        expect(normalizeExit({ employeeId: "e3", officeId: "o2", employeeName: "Server" }, n)).toMatchObject({ employeeName: "Server", officeName: "Kumasi Adum" });
    });

    it("handles empty values and lists the staff ids a record mentions", () => {
        expect(normalizeSession(null, n)).toBeNull();
        expect(toMillis("1765670400000")).toBe(1765670400000);
        expect(toMillis("2026-12-14T10:00:00Z")).toBe(Date.parse("2026-12-14T10:00:00Z"));
        expect(toMillis("nonsense")).toBeUndefined();
        expect(employeeIdsIn({ holderId: "e1", backupId: null, employeeIds: ["e2"] })).toEqual(["e1", "e2"]);
    });
});

describe("date-only fields", () => {
    it("reads yyyy-mm-dd text as epoch ms, at any depth, and leaves attendance and leave dates as text", () => {
        const day = (s: string) => new Date(`${s}T00:00:00`).getTime();
        const r = datesToMillis({ employee: { startDate: "2026-01-05", endDate: null, createdAt: 5 }, movements: [{ effectiveOn: "2026-02-01" }], attendance: [{ date: "2026-12-01" }], leave: { from: "2026-12-02", to: "2026-12-03" } });
        expect(r.employee).toEqual({ startDate: day("2026-01-05"), endDate: null, createdAt: 5 });
        expect(r.movements[0].effectiveOn).toBe(day("2026-02-01"));
        expect(r.attendance[0].date).toBe("2026-12-01");
        expect(r.leave).toEqual({ from: "2026-12-02", to: "2026-12-03" });
    });
    it("keeps numbers and returns the same object when nothing changes", () => {
        const x = { startDate: 1700000000000, list: [{ finalDay: 1 }] };
        expect(datesToMillis(x)).toBe(x);
    });
});
