// src/pages/SalesMonitorRoutes.jsx: the team activity monitor, inside the Sell module (/sell/dashboard/*).
// Old /sales/monitor/* links redirect there. Only the full-page enquiry chat stays at
// /sales/monitor/enquiries/:threadId (and the full-page task thread at /sales/monitor/tasks/:taskId).
//
// Tabs: Enquiries (first, the default landing view of /sell/dashboard), Tasks and Activity.
import { lazy, Suspense } from "react";
import { Navigate, NavLink, useParams, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Activity, ClipboardList, ListTodo } from "lucide-react";
import "../components/growSeller/grow-modules.css";
import "../components/team/monitor/monitor-lists.css";
import "../components/team/monitor/monitor-embed.css";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.cold.css";
import "../components/sales/sales-chat.css";
import "../components/sales/sales-heat.css";


const SalesMonitorPage = lazy(() => import("./SalesMonitorPage.jsx"));
const SalesMonitorEnquiriesPage = lazy(() => import("./SalesMonitorEnquiriesPage.jsx"));
const SalesMonitorOrdersPage = lazy(() => import("./SalesMonitorOrdersPage.jsx"));
const SalesMonitorThreadPage = lazy(() => import("./SalesMonitorThreadPage.jsx"));
const SalesMonitorTeamPage = lazy(() => import("./SalesMonitorTeamPage.jsx"));
const TasksPage = lazy(() => import("./TasksPage.jsx"));
const TaskThreadPage = lazy(() => import("./TaskThreadPage.jsx"));

const BASE = "/sell/dashboard";
// Order matters: Enquiries first, then Tasks, then Activity.
const TABS = [
    [`${BASE}/enquiries`, "Enquiries", ClipboardList, false],
    [`${BASE}/tasks`, "Tasks", ListTodo, false],
    [`${BASE}/activity`, "Activity", Activity, false],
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
// The old bare /sales/monitor was the Activity page, so it maps to /sell/dashboard/activity
// (the bare /sell/dashboard now lands on Enquiries).
function ToSellModule() {
    const { pathname, search, hash } = useLocation();
    let target = pathname.replace("/sales/monitor", BASE);
    if (target === BASE || target === `${BASE}/`) target = `${BASE}/activity`;
    return <Navigate to={`${target}${search}${hash}`} replace />;
}

function ToTaskThread() {
    const { taskId } = useParams();
    return <Navigate to={`/sales/monitor/tasks/${taskId}`} replace />;
}

export default function SalesMonitorRoutes({ embedded = false }) {
    if (!embedded) {
        return (
            <Routes>
                <Route path="enquiries/:threadId" element={<SalesMonitorThreadPage />} />
                <Route path="tasks/:taskId" element={<TaskThreadPage listPath={`${BASE}/tasks`} />} />
                <Route path="*" element={<ToSellModule />} />
            </Routes>
        );
    }

    return (
        <Routes>
            <Route element={<Shell />}>
                {/* Pressing Sell lands on bare /sell/dashboard: open Enquiries by default. */}
                <Route index element={<Navigate to="enquiries" replace />} />
                <Route path="enquiries" element={<SalesMonitorEnquiriesPage />} />
                <Route path="tasks" element={<TasksPage base={`${BASE}/tasks`} threadBase="/sales/monitor/tasks" />} />
                <Route path="activity" element={<SalesMonitorPage />} />
                <Route path="orders" element={<SalesMonitorOrdersPage />} />
                <Route path="team" element={<SalesMonitorTeamPage />} />
            </Route>
            <Route path="enquiries/:threadId" element={<Navigate to="/sales/monitor/enquiries" replace />} />
            {/* <Route path="tasks/:taskId" element={<Navigate to="/sales/monitor/tasks" replace />} /> */}
            <Route path="tasks/:taskId" element={<ToTaskThread />} />
        </Routes>
    );
}