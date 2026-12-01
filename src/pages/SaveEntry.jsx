// src/pages/SaveEntry.jsx
// Gate for /buy: visitors see the brochure; logged-in buyers see the Home feed (the dashboard is /buy/dashboard).
// HomePage is lazy-loaded so visitors never download the feed code.
import { lazy, Suspense } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import SavePage from "./SavePage.jsx";
import "../components/save/save-home.css";
import "../components/save/save.css";

const HomePage = lazy(() => import("./HomePage.jsx"));
const PinnedPage = lazy(() => import("./SavePinnedPage.jsx"));

function Skeleton() {
    return (
        <div className="sh-w" aria-busy="true">
            <div className="sh-sk line" style={{ marginTop: 32, width: "50%" }} />
            <div className="sh-sk" style={{ marginTop: 18 }} />
            <div className="sh-sk" style={{ marginTop: 14 }} />
        </div>
    );
}

export default function SaveEntry() {
    const { isLoggedIn, initializing } = useAuth();
    if (initializing) return <Skeleton />;
    if (!isLoggedIn) return <SavePage />;
    return (
        <Suspense fallback={<Skeleton />}>
            <PinnedPage />
        </Suspense>
    );
}