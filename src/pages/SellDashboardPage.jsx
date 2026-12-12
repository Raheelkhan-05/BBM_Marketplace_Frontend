// src/pages/SellDashboardPage.jsx
// /sell/dashboard: owners and team admins see the full activity monitor; other members see Tasks only.
import { useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import SalesMonitorRoutes from "./SalesMonitorRoutes.jsx";

export default function SellDashboardPage() {
    const { profile } = useAuth();
    const { "*": rest } = useParams();
    if (!profile) return null;

    const role = profile.team?.role;
    if (role && role !== "admin") return <SalesMonitorRoutes embedded tasksOnly />;

    // An enquiry chat opens full screen at its own address.
    const thread = rest?.match(/^enquiries\/([^/]+)/)?.[1];
    if (thread) {
        window.location.replace(`/sales/monitor/enquiries/${thread}`);
        return null;
    }

    return <SalesMonitorRoutes embedded />;
}