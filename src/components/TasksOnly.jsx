import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

const OPEN = /^\/(tasks|login|join-team|impersonate|terms|privacy-policy|refund-policy|contact)(\/|$)/;

export function TasksOnlyGate() {
    const { isTasksOnly } = useAuth();
    const { pathname } = useLocation();
    if (!isTasksOnly || OPEN.test(pathname)) return null;
    // old /sales/tasks links keep their task id
    const to = pathname.startsWith("/sales/tasks") ? pathname.replace("/sales", "") : "/tasks";
    return <Navigate to={to} replace />;
}