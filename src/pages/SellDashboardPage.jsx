// src/pages/SellDashboardPage.jsx
// /sell/dashboard: owners and team admins see the activity monitor; other members keep the old dashboard.
import { useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import SalesMonitorRoutes from "./SalesMonitorRoutes.jsx";
import GrowDashboardPage from "./GrowDashboardPage.jsx";


export default function SellDashboardPage() {
    const { profile } = useAuth();
    const { "*": rest } = useParams();
    if (!profile) return null;

    const role = profile.team?.role;
    if (role && role !== "admin") return <GrowDashboardPage />;

    // An enquiry chat opens full screen at its own address.
    const thread = rest?.match(/^enquiries\/([^/]+)/)?.[1];
    if (thread) {
        window.location.replace(`/sales/monitor/enquiries/${thread}`);
        return null;
    }

    return <SalesMonitorRoutes embedded />;
}