import React, { useState } from "react";
import { RouteSuspense } from "../components/RouteSuspense";
import { Navbar } from "./Navbar";
import { DeliverySidebar } from "./DeliverySidebar";
import { UpdateNotificationPopup } from "../components/UpdateNotificationPopup";

interface DeliveryLayoutProps {
    children: React.ReactNode;
}

export const DeliveryLayout: React.FC<DeliveryLayoutProps> = ({ children }) => {
    const [sidebarOpen, setSidebarOpen] = useState(false);

    return (
        <div className="flex min-h-screen bg-gray-50 dark:bg-gray-950">
            <UpdateNotificationPopup />
            <DeliverySidebar isOpen={sidebarOpen} onToggle={() => setSidebarOpen(!sidebarOpen)} />
            <div className="flex flex-1 flex-col min-w-0 ml-0 lg:ml-64">
                <div className="sticky top-0 z-20 flex-shrink-0 bg-white dark:bg-gray-900 shadow-sm">
                    <Navbar onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
                </div>
                <main className="flex-1 bg-gray-50 dark:bg-gray-950">
                    <RouteSuspense>{children}</RouteSuspense>
                </main>
            </div>
        </div>
    );
};
