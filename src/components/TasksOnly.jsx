import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

const OPEN = /^\/(sales\/tasks|login|join-team|impersonate|terms|privacy-policy|refund-policy|contact)(\/|$)/;

export function TasksOnlyGate() {
    const { isTasksOnly } = useAuth();
    const { pathname } = useLocation();
    return isTasksOnly && !OPEN.test(pathname) ? <Navigate to="/sales/tasks" replace /> : null;
}