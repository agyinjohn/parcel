import React, { useState } from "react";
import { RouteSuspense } from "../components/RouteSuspense";
import { Navbar } from "./Navbar";
import { Sidebar } from "./Sidebar";
import { UpdateNotificationPopup } from "../components/UpdateNotificationPopup";

interface MainLayoutProps {
    children: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children }) => {
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const toggleSidebar = () => setSidebarOpen(!sidebarOpen);

    return (
        <div className="flex min-h-screen bg-gray-50 dark:bg-gray-950">
            <UpdateNotificationPopup />
            <Sidebar isOpen={sidebarOpen} onToggle={toggleSidebar} />
            <div className="flex flex-1 flex-col min-w-0 ml-0 lg:ml-64">
                <div className="sticky top-0 z-10 flex-shrink-0 bg-white dark:bg-gray-900 shadow-sm">
                    <Navbar onMenuClick={toggleSidebar} />
                </div>
                <main className="flex-1 bg-gray-50 dark:bg-gray-950">
                    <RouteSuspense>{children}</RouteSuspense>
                </main>
            </div>
        </div>
    );
};
