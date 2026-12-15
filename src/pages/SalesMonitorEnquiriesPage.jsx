// src/pages/SalesMonitorEnquiriesPage.jsx: /sales/monitor/enquiries
// Every enquiry of the company, same look as the salesperson's list, plus who created it, who updated it last,
// the lead heat (Hot / Warm / Cold / Dead), a heat filter, and the COMPANY's lists: admins create and manage them
// here ("Manage"), filter by them (with or without an employee picked) and read the list history.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { saveSnap, takeSnap, restoreScroll } from "../utils/listSnapshot.js";
import { nsOf } from "../utils/salesThreadCache.js";
import { Link, useLocation } from "react-router-dom";
import { Receipt, Inbox, Loader2, Trophy, XCircle, Bell, PhoneCall, History } from "lucide-react";
import { dateTime, listTime, qty } from "../components/sales/salesThreadFmt.js";
import { useAuth } from "../context/AuthContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import useMonitorFilters from "../hooks/useMonitorFilters.js";
import useMonitorList from "../hooks/useMonitorList.js";
import { fetchMonitorEnquiries } from "../utils/salesMonitorListApi.js";
import { fetchAdminListHistory } from "../utils/salesListsApi.js";
import useSalesLists from "../hooks/useSalesLists.js";
import MonitorFilters from "../components/team/monitor/MonitorFilters.jsx";
import { HEATS, HeatBadge } from "../components/sales/salesHeat.jsx";
import SalesListFilter from "../components/sales/lists/SalesListFilter.jsx";
import SalesListManager from "../components/sales/lists/SalesListManager.jsx";
import useListScrollRestore, { saveListScroll } from "../hooks/useListScrollRestore.js";
import { ListChip } from "../components/sales/lists/ListUi.jsx";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.cold.css";
import "../components/sales/sales-chat.css";
import "../components/sales/sales-heat.css";
import "../components/sales/sales-lists.css";
import "../components/team/monitor/monitor-lists.css";

const TABS = [["", "All", "all"], ["unread", "Unread", "unread"], ["open", "Open", "open"], ["reminder", "Reminders", "reminder"], ["cold", "Cold calls", "cold"], ["won", "Won", "won"], ["lost", "Lost", "lost"]];
const kindOf = (t) => (t.status !== "closed" ? "open" : t.outcome === "won" ? "won" : t.outcome === "lost" ? "lost" : "closed");

const Row = memo(function Row({ t, from }) {
    const kind = kindOf(t);
    const due = !!t.reminderAt && new Date(t.reminderAt).getTime() <= Date.now();
    const hasProduct = t.hasProduct !== false;
    const cold = t.kind === "cold_call";
    const differs = !!t.lastUpdatedByName && (t.lastUpdatedById ? t.lastUpdatedById !== t.createdById : t.lastUpdatedByName !== t.createdByName);
    const unread = t.unread > 0 ? t.unread : 0;
    const mentions = unread > 0 ? t.mentions || 0 : 0;

    return (
        <li>
            <Link to={`/sales/monitor/enquiries/${t.id}`} state={{ from }} className={`st-row${kind === "open" ? "" : " closed"}${unread ? " unread" : ""}`}>
                <span className="st-row-m">
                    <span className="st-row-1">
                        <b>{t.displayName}</b>
                        {unread > 0 && (
                            <span className="st-unread-g">
                                {mentions > 0 && <span className="st-unread tag" title="You were tagged" aria-label="You were tagged">@</span>}
                                <span className="st-unread" aria-label={`${unread} unread message${unread === 1 ? "" : "s"}`}>{unread > 99 ? "99+" : unread}</span>
                            </span>
                        )}
                        <time dateTime={t.lastMessageAt || t.lastActivityAt}>{listTime(t.lastMessageAt || t.lastActivityAt)}</time>
                    </span>
                    <span className="st-row-2">
                        {hasProduct ? `${t.productName} · ${qty(t.quantity)} ${t.unit}` : <span className="st-noprod-t">No product yet</span>}
                    </span>
                    <span className="ml-by">
                        <span>{cold ? "Logged by" : "Created by"} <b>{t.createdByName || "Unknown"}</b></span>
                        {differs && <span className="upd">Updated by <b>{t.lastUpdatedByName}</b></span>}
                    </span>
                    {t.lists?.length > 0 && (
                        <span className="lx-tags" aria-label="Lists">
                            {t.lists.map((l) => <ListChip key={l.id} l={l} small />)}
                        </span>
                    )}
                    {t.lastPreview && <span className="st-row-4" style={unread ? { fontWeight: 700, color: "var(--ml-ink)" } : undefined}>{t.lastPreview}</span>}
                    <span className="st-row-3">
                        <small>{cold ? "Logged" : "Posted"} {dateTime(t.createdAt)}</small>
                        <span className="st-badges">
                            {t.heat && <HeatBadge heat={t.heat} />}
                            {cold && <span className="st-bd cold"><PhoneCall size={12} />Cold call</span>}
                            {t.reminderAt && kind === "open" && (
                                <span className={`st-bd rem${due ? " due" : ""}`}><Bell size={12} />{due ? "Due " : ""}{dateTime(t.reminderAt)}</span>
                            )}
                            {t.quotesCount > 0 && <span className="st-bd"><Receipt size={12} />{t.quotesCount}</span>}
                            {kind === "won" && <span className="st-bd won"><Trophy size={12} />Won</span>}
                            {kind === "lost" && <span className="st-bd lost"><XCircle size={12} />Lost</span>}
                            {kind === "closed" && <span className="st-bd mute">Closed</span>}
                        </span>
                    </span>
                </span>
            </Link>
        </li>
    );
});

export default function SalesMonitorEnquiriesPage() {
    const { token } = useAuth();
    const loc = useLocation();
    const snapId = `${nsOf(token)}|monitor|${loc.pathname}${loc.search}`;
    const snapRef = useRef(undefined);
    if (snapRef.current === undefined) snapRef.current = takeSnap(snapId);
    const snap = snapRef.current;

    const f = useMonitorFilters();
    const list = useMonitorList(fetchMonitorEnquiries, token, f.params, true, snap?.d);

    // before the first paint: the rows are already rendered, so the page is tall enough to scroll
    useLayoutEffect(() => { if (snap?.restore) restoreScroll(snap.y); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const sentinelRef = useInfiniteScrollSentinel(list.loadMore, { lookahead: 600, disabled: list.loading || list.loadingMore || !list.hasMore });
    const listId = `monitor-enquiries|${loc.search}`;
    useListScrollRestore(listId, {
        count: list.items.length,
        busy: list.loading || list.loadingMore,
        hasMore: list.hasMore,
        loadMore: list.loadMore,
    });
    const from = `${loc.pathname}${loc.search}`;
    const hc = list.heatCounts;   // only shown once the server sends them

    // The company's lists. Counts follow the employee filter (whole company when "Everyone").
    const L = useSalesLists(token, { admin: true, actorId: f.actorId });
    const [mgr, setMgr] = useState(null);           // "lists" | "history" while the manager is open
    const historyLoad = useCallback((p) => fetchAdminListHistory(token, { ...p, actorId: f.actorId }), [token, f.actorId]);

    // a list deleted (here or by another admin) must not stay selected as a filter
    const { setLists } = f;
    useEffect(() => {
        if (!L.ready) return;
        setLists((cur) => { const n = cur.filter((id) => L.byId.has(id)); return n.length === cur.length ? cur : n; });
    }, [L.ready, L.byId, setLists]);

    return (
        <div className="gd st-listpage ml-page">
            <div className="gk-ph" style={{ marginTop: 18 }}>
                <div><h1>Enquiries</h1><p>Every enquiry your team is working on. Tap one to read the chat.</p></div>
            </div>

            <MonitorFilters f={f} placeholder="Search by company, product, city or GST number" />

            <div className="st-tabs" role="group" aria-label="Filter enquiries">
                {TABS.map(([v, l, ck]) => (
                    <button key={ck} type="button" className={`st-tab ${ck}${ck === "unread" && (list.counts[ck] ?? 0) > 0 ? " has" : ""}`} aria-pressed={f.status === v} onClick={() => f.setStatus(v)}>
                        {l}<span className="n">{list.counts[ck] ?? 0}</span>
                    </button>
                ))}
            </div>

            <div className="sh-fl" role="group" aria-label="Filter by lead heat">
                <button type="button" className={`sh-chip${!f.heat ? " on" : ""}`} aria-pressed={!f.heat} onClick={() => f.setHeat("")}>Any heat</button>
                {HEATS.map(({ key, label, Icon }) => (
                    <button key={key} type="button" className={`sh-chip ${key}${f.heat === key ? " on" : ""}`} aria-pressed={f.heat === key}
                        onClick={() => f.setHeat(f.heat === key ? "" : key)}>
                        <Icon size={14} aria-hidden="true" />{label}{hc && <span className="n">{hc[key] ?? 0}</span>}
                    </button>
                ))}
                <button type="button" className={`sh-chip${f.heat === "none" ? " on" : ""}`} aria-pressed={f.heat === "none"}
                    onClick={() => f.setHeat(f.heat === "none" ? "" : "none")}>
                    Unrated{hc && <span className="n">{hc.none ?? 0}</span>}
                </button>
            </div>

            <SalesListFilter groups={L.groups} lists={L.lists} ready={L.ready} value={f.lists} onChange={f.setLists} onManage={() => setMgr("lists")} />
            {L.ready && L.lists.length > 0 && (
                <button type="button" className="lx-link" style={{ marginTop: 4 }} onClick={() => setMgr("history")}>
                    <History size={14} />List activity{f.actorId ? " of this employee" : ""}
                </button>
            )}

            {!list.loading && !list.error && <p className="gd-note">{list.total} enquir{list.total === 1 ? "y" : "ies"}</p>}

            {list.loading && list.items.length === 0 ? (
                <div className="st-list">{[0, 1, 2, 3].map((i) => <div key={i} className="st-sk tall" />)}</div>
            ) : list.items.length > 0 ? (
                <ul className={`st-list${list.loading ? " busy" : ""}`}
                    onClickCapture={(e) => { if (e.target.closest?.("a.st-row")) saveSnap(snapId, loc.pathname, list.getState()); }}>{list.items.map((t) => <Row key={t.id} t={t} from={from} />)}</ul>
            ) : !list.loading && !list.error && (
                <div className="st-empty-card" style={{ marginTop: 10 }}>
                    <Inbox size={22} />
                    <b>No enquiries found</b>
                    Try another date range, employee, heat, list or search.
                    {f.filtered && <button type="button" className="st-btn" onClick={f.reset}>Reset filters</button>}
                </div>
            )}

            {list.loadingMore && <p className="st-more" aria-live="polite"><Loader2 size={16} className="st-spin" />Loading more…</p>}
            {!list.loading && list.error && <div className="st-empty-card"><b>{list.error}</b><button type="button" className="st-btn" onClick={list.reload}>Try again</button></div>}
            {list.hasMore && !list.loading && <div ref={sentinelRef} style={{ height: 4 }} />}

            {mgr && (
                <SalesListManager L={L} loadHistory={historyLoad} initialTab={mgr}
                    onClose={() => { setMgr(null); list.reload(); }} />
            )}
        </div>
    );
}