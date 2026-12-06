import { Suspense, type ReactNode } from "react";

/** Screens are loaded on demand; this shows while one downloads, inside the layout so the menus stay put. */
export const RouteSuspense = ({ children }: { children: ReactNode }) => (
    <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center text-sm text-gray-500" role="status">Loading…</div>}>{children}</Suspense>
);
