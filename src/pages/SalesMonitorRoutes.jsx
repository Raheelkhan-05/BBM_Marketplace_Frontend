// src/pages/SalesMonitorRoutes.jsx: the team activity monitor, inside the Sell module (/sell/dashboard/*).
// Old /sales/monitor/* links redirect there. Only the full-page enquiry chat stays at
// /sales/monitor/enquiries/:threadId.
import { lazy, Suspense } from "react";
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Activity, ClipboardList } from "lucide-react";
import "../components/growSeller/grow-modules.css";
import "../components/team/monitor/monitor-lists.css";
import "../components/team/monitor/monitor-embed.css";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.cold.css";
import "../components/sales/sales-chat.css";
import "../components/sales/sales-heat.css";
import "../components/team/monitor/monitor-lists.css";


const SalesMonitorPage = lazy(() => import("./SalesMonitorPage.jsx"));
const SalesMonitorEnquiriesPage = lazy(() => import("./SalesMonitorEnquiriesPage.jsx"));
const SalesMonitorOrdersPage = lazy(() => import("./SalesMonitorOrdersPage.jsx"));
const SalesMonitorThreadPage = lazy(() => import("./SalesMonitorThreadPage.jsx"));
const SalesMonitorTeamPage = lazy(() => import("./SalesMonitorTeamPage.jsx"));

const BASE = "/sell/dashboard";
const TABS = [
    [BASE, "Activity", Activity, true],
    [`${BASE}/enquiries`, "Enquiries", ClipboardList, false],
];

function Shell() {
    return (
        <div className="gk ml-embed">
            <div className="ml-bar">
                <nav className="ml-nav" aria-label="Team activity sections">
                    {TABS.map(([to, label, Icon, end]) => (
                        <NavLink key={to} to={to} end={end} replace className={({ isActive }) => `ml-tab${isActive ? " on" : ""}`}>
                            <Icon size={15} aria-hidden="true" />{label}
                        </NavLink>
                    ))}
                </nav>
            </div>
            <Suspense fallback={null}>
                <Outlet />
            </Suspense>
        </div>
    );
}

// Sends an old /sales/monitor/... address to the same page inside the Sell module.
function ToSellModule() {
    const { pathname, search, hash } = useLocation();
    return <Navigate to={`${pathname.replace("/sales/monitor", BASE)}${search}${hash}`} replace />;
}

export default function SalesMonitorRoutes({ embedded = false }) {
    if (!embedded) {
        return (
            <Routes>
                <Route path="enquiries/:threadId" element={<SalesMonitorThreadPage />} />
                <Route path="*" element={<ToSellModule />} />
            </Routes>
        );
    }

    return (
        <Routes>
            <Route element={<Shell />}>
                <Route index element={<SalesMonitorPage />} />
                <Route path="enquiries" element={<SalesMonitorEnquiriesPage />} />
                <Route path="orders" element={<SalesMonitorOrdersPage />} />
                <Route path="team" element={<SalesMonitorTeamPage />} />
            </Route>
            <Route path="enquiries/:threadId" element={<Navigate to="/sales/monitor/enquiries" replace />} />
        </Routes>
    );
}