/**
 * The HR dashboard: its own area (/hr/…) with its own sidebar, for branch managers (their station) and HQ.
 */
import React from "react";
import { AreaLayout } from "./AreaLayout";
import { useStation } from "../contexts/StationContext";
import { HR_SECTIONS } from "../screens/People/hrSections";

const ADMIN = ["ADMIN", "SUPER_ADMIN", "SUPERADMIN"];

export const HrLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { userRole } = useStation();
    const isAdmin = ADMIN.includes((userRole ?? "").toUpperCase());
    return (
        <AreaLayout base="/hr" areaName="HR & Training" sections={HR_SECTIONS.filter((s) => !s.adminOnly || isAdmin)}
            home={isAdmin ? "/admin/dashboard" : "/delivery/assignments"} keepParams={isAdmin ? ["office"] : []}>
            {children}
        </AreaLayout>
    );
};
