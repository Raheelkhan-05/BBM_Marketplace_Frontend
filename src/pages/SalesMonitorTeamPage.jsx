// src/pages/SalesMonitorTeamPage.jsx: /sales/monitor/team
// Team management as a full page: people, invites, roles, and the team activity log.
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { fetchTeam } from "../utils/teamApi.js";
import { PeopleView, ActivityLog } from "../components/team/TeamPanel.jsx";
import "../components/sales/sales-threads.css";
import "../components/team/monitor/monitor-lists.css";

const INK = "#141B22";

export default function SalesMonitorTeamPage() {
    const { token } = useAuth();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState(false);
    const [view, setView] = useState("members"); // members | activity

    const load = useCallback(async () => {
        const res = await fetchTeam(token);
        if (res.success) { setData(res); setFailed(false); } else setFailed(true);
    }, [token]);

    // Load once, and refresh silently whenever the tab becomes visible again.
    useEffect(() => {
        if (!token) return undefined;
        load();
        const onVis = () => { if (document.visibilityState === "visible") load(); };
        document.addEventListener("visibilitychange", onVis);
        return () => document.removeEventListener("visibilitychange", onVis);
    }, [token, load]);

    const isAdmin = data?.myRole === "admin";
    const showActivity = view === "activity" && isAdmin;

    return (
        <div className="gd ml-page">
            <div className="gk-ph" style={{ marginTop: 18 }}>
                <div>
                    <h1>Team{data ? ` · ${data.members.length}` : ""}</h1>
                    <p>Invite people, manage roles and see what your team has done.</p>
                </div>
            </div>

            {isAdmin && (
                <div className="ml-chips" role="group" aria-label="Team sections" style={{ marginTop: 10 }}>
                    {[["members", "People"], ["activity", "Activity log"]].map(([k, t]) => (
                        <button key={k} type="button" className={`ml-chip${view === k ? " on" : ""}`} aria-pressed={view === k} onClick={() => setView(k)}>{t}</button>
                    ))}
                </div>
            )}

            <div className="mt-3 max-w-[720px]">
                {!data && !failed && (
                    <div className="st-list" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="st-sk tall" />)}</div>
                )}
                {failed && !data && (
                    <div className="st-empty-card">
                        <b style={{ color: INK }}>Couldn't load your team</b>
                        <button type="button" className="st-btn" onClick={load}>Try again</button>
                    </div>
                )}
                {data && (showActivity
                    ? <ActivityLog token={token} members={data.members} />
                    : <PeopleView token={token} data={data} isAdmin={isAdmin} reload={load} />)}
            </div>
        </div>
    );
}