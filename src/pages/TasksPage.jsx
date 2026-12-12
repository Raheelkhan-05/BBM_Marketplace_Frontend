// src/pages/TasksPage.jsx
// The task list. Everyone sees the tasks they own / are assigned / collaborate on.
// Admins also get a separate "Company" view with every task.
//   <TasksPage base="/sales/tasks" />                                   salesperson (inside SalesLayout)
//   <TasksPage base="/sell/dashboard/tasks" threadBase="/sales/monitor/tasks" />   admin + team members
import { memo, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Plus, Search, X, Inbox, Loader2, Settings2, Repeat, Bell, Hourglass, CheckCircle2, ClipboardCheck } from "lucide-react";
import { dateTime, listTime } from "../components/sales/salesThreadFmt.js";
import { useAuth } from "../context/AuthContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import useTaskMeta from "../hooks/useTaskMeta.js";
import useTasksList from "../hooks/useTasksList.js";
import { PRIORITIES, FREQ_LABEL, fmtDay, isOverdue, reviewDue } from "../components/tasks/taskFmt.js";
import { Chip, PriorityPill, useToast } from "../components/tasks/TaskBits.jsx";
import TaskCreateSheet from "../components/tasks/TaskCreateSheet.jsx";
import TaskCatalogManager from "../components/tasks/TaskCatalogManager.jsx";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-chat.css";
import "../components/team/monitor/monitor-lists.css";
import "../components/tasks/tasks.css";

const TABS = [["active", "Active"], ["unread", "Unread"], ["pending", "To accept"], ["review", "Reviews due"], ["submitted", "Submitted"], ["overdue", "Overdue"], ["completed", "Completed"]];

const Row = memo(function Row({ t, from, threadBase, typeById, statusById }) {
    const type = typeById.get(t.typeId), status = statusById.get(t.statusId);
    const unread = t.unread > 0 ? t.unread : 0;
    const mentions = unread > 0 ? t.mentions || 0 : 0;
    const over = isOverdue(t), rev = reviewDue(t);
    const recurring = t.frequency !== "one_time";
    const notStarted = t.state === "open" && !t.assigneeAcceptedAt;
    const closed = t.state === "completed";

    return (
        <li>
            <Link to={`${threadBase}/${t.id}`} state={{ from }} className={`st-row${closed ? " closed" : ""}${unread ? " unread" : ""}`}>
                <span className="st-row-m">
                    <span className="st-row-1">
                        <b className="tk-row-title">{t.title}</b>
                        {unread > 0 && (
                            <span className="st-unread-g">
                                {mentions > 0 && <span className="st-unread tag" title="You were tagged" aria-label="You were tagged">@</span>}
                                <span className="st-unread" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>
                            </span>
                        )}
                        <time dateTime={t.lastMessageAt}>{listTime(t.lastMessageAt)}</time>
                    </span>
                    <span className="tk-chips">
                        <PriorityPill p={t.priority} />
                        <Chip item={type} title="Task type" />
                        <Chip item={status} title="Status" />
                        {recurring && <span className="tk-freq-b"><Repeat size={12} aria-hidden="true" />{FREQ_LABEL[t.frequency]}</span>}
                    </span>
                    <span className="ml-by">
                        {t.selfAssigned
                            ? <span>Own task · <b>{t.createdByName}</b></span>
                            : <><span>Assigned to <b>{t.assigneeName}</b></span><span>By <b>{t.createdByName}</b></span></>}
                    </span>
                    {t.lastPreview && <span className="st-row-4" style={unread ? { fontWeight: 700, color: "var(--ml-ink, #0a2730)" } : undefined}>{t.lastPreview}</span>}
                    <span className="st-row-3">
                        <small>
                            {recurring
                                ? `Next review ${fmtDay(t.nextReviewAt)}`
                                : t.dueDate ? `Due ${fmtDay(t.dueDate)}` : ""}
                            {/* {t.startDate > t.createdAt.slice(0, 10) ? ` · Starts ${fmtDay(t.startDate)}` : ""} */}
                            {t.startDate > new Date(Date.parse(t.createdAt) + 19800000).toISOString().slice(0, 10) ? ` · Starts ${fmtDay(t.startDate)}` : ""}
                        </small>
                        <span className="st-badges">
                            {t.myPending && <span className="st-bd rem due"><Hourglass size={12} />Accept needed</span>}
                            {!t.myPending && notStarted && !closed && <span className="st-bd mute"><Hourglass size={12} />Not started</span>}
                            {over && <span className="st-bd rem due"><Bell size={12} />Overdue</span>}
                            {rev && <span className="st-bd rem due"><Bell size={12} />Review due</span>}
                            {t.state === "submitted" && <span className="st-bd rem"><ClipboardCheck size={12} />Submitted</span>}
                            {closed && <span className="st-bd won"><CheckCircle2 size={12} />Done {fmtDay(t.completedAt?.slice(0, 10))}</span>}
                        </span>
                    </span>
                </span>
            </Link>
        </li>
    );
});

export default function TasksPage({ base = "/sales/tasks", threadBase }) {
    const { token } = useAuth();
    const nav = useNavigate();
    const loc = useLocation();
    const tb = threadBase || base;
    const meta = useTaskMeta(token);
    const [say, toast] = useToast();

    const [scope, setScope] = useState("mine");
    const [tab, setTab] = useState("active");
    const [qInput, setQInput] = useState("");
    const [q, setQ] = useState("");
    const [priority, setPriority] = useState("");
    const [typeId, setTypeId] = useState("");
    const [statusId, setStatusId] = useState("");
    const [assigneeId, setAssigneeId] = useState("");
    const [creating, setCreating] = useState(false);
    const [managing, setManaging] = useState(false);

    // debounce the search box
    useDebounced(qInput, 300, setQ);

    const isAdmin = !!meta.me?.isAdmin;
    const all = scope === "all" && isAdmin;
    const params = useMemo(() => ({ scope: all ? "all" : "mine", tab, q, priority, typeId, statusId, assigneeId: all ? assigneeId : "" }), [all, tab, q, priority, typeId, statusId, assigneeId]);
    const list = useTasksList(token, params);
    const sentinelRef = useInfiniteScrollSentinel(list.loadMore, { lookahead: 600, disabled: list.loading || list.loadingMore || !list.hasMore });
    const from = `${loc.pathname}${loc.search}`;
    const filtered = !!(q || priority || typeId || statusId || assigneeId);
    const resetFilters = () => { setQInput(""); setQ(""); setPriority(""); setTypeId(""); setStatusId(""); setAssigneeId(""); };

    return (
        <div className="gd st-listpage ml-page">
            <div className="gk-ph" style={{ marginTop: 18 }}>
                <div><h1>Tasks</h1><p>{all ? "Every task in your company." : "Tasks you own, are assigned to or collaborate on."}</p></div>
                <div className="lx-actions">
                    {isAdmin && <button type="button" className="st-btn" onClick={() => setManaging(true)}><Settings2 size={16} />Manage</button>}
                    <button type="button" className="st-btn pri" disabled={!meta.ready} onClick={() => setCreating(true)}><Plus size={16} />New task</button>
                </div>
            </div>

            {isAdmin && (
                <div className="tk-scope" role="group" aria-label="Which tasks">
                    <button type="button" aria-pressed={!all} onClick={() => setScope("mine")}>My tasks</button>
                    <button type="button" aria-pressed={all} onClick={() => { setScope("all"); if (tab === "unread") setTab("active"); }}>Company</button>
                </div>
            )}

            <label className="st-srch st-srch-l" style={{ marginTop: 12 }}>
                <Search size={16} aria-hidden="true" />
                <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search by title, description or person" aria-label="Search tasks" />
                {qInput && <button type="button" aria-label="Clear search" onClick={() => setQInput("")}><X size={14} /></button>}
            </label>

            <div className="st-tabs" role="group" aria-label="Filter tasks">
                {TABS.filter(([k]) => !(all && k === "unread")).map(([k, l]) => {
                    const n = list.counts[k] ?? 0;
                    return (
                        <button key={k} type="button" className={`st-tab ${k}${(k === "unread" || k === "pending" || k === "overdue") && n > 0 ? " has" : ""}`} aria-pressed={tab === k} onClick={() => setTab(k)}>
                            {l}<span className="n">{n}</span>
                        </button>
                    );
                })}
            </div>

            <div className="tk-filters" role="group" aria-label="Filters">
                <button type="button" className="tk-fchip" aria-pressed={!priority} onClick={() => setPriority("")}>Any priority</button>
                {PRIORITIES.map(([k, l]) => <button key={k} type="button" className="tk-fchip" aria-pressed={priority === k} onClick={() => setPriority(priority === k ? "" : k)}>{l}</button>)}
                {meta.types.length > 0 && (
                    <select className="st-in tk-sel" value={typeId} aria-label="Filter by type" onChange={(e) => setTypeId(e.target.value)}>
                        <option value="">All types</option>{meta.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="none">No type</option>
                    </select>
                )}
                {meta.statuses.length > 0 && (
                    <select className="st-in tk-sel" value={statusId} aria-label="Filter by status" onChange={(e) => setStatusId(e.target.value)}>
                        <option value="">All statuses</option>{meta.statuses.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="none">No status</option>
                    </select>
                )}
                {all && (
                    <select className="st-in tk-sel" value={assigneeId} aria-label="Filter by assignee" onChange={(e) => setAssigneeId(e.target.value)}>
                        <option value="">Anyone</option>{meta.people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
                    </select>
                )}
            </div>

            {!list.loading && !list.error && <p className="gd-note">{list.total} task{list.total === 1 ? "" : "s"}</p>}

            {list.loading && list.items.length === 0 ? (
                <div className="st-list">{[0, 1, 2, 3].map((i) => <div key={i} className="st-sk tall" />)}</div>
            ) : list.items.length > 0 ? (
                <ul className={`st-list${list.loading ? " busy" : ""}`}>
                    {list.items.map((t) => <Row key={t.id} t={t} from={from} threadBase={tb} typeById={meta.typeById} statusById={meta.statusById} />)}
                </ul>
            ) : !list.loading && !list.error && (
                <div className="st-empty-card" style={{ marginTop: 10 }}>
                    <Inbox size={22} />
                    <b>{filtered ? "No tasks match" : tab === "unread" ? "You're all caught up" : tab === "completed" ? "Nothing completed yet" : "No tasks here"}</b>
                    {filtered ? "Try different filters or another search." : "Create a task for yourself or assign one to a teammate."}
                    {filtered && <button type="button" className="st-btn" onClick={resetFilters}>Clear filters</button>}
                    {!filtered && tab === "active" && <button type="button" className="st-btn pri" onClick={() => setCreating(true)}><Plus size={16} />New task</button>}
                </div>
            )}

            {list.loadingMore && <p className="st-more" aria-live="polite"><Loader2 size={16} className="st-spin" />Loading more…</p>}
            {!list.loading && list.error && <div className="st-empty-card"><b>{list.error}</b><button type="button" className="st-btn" onClick={list.reload}>Try again</button></div>}
            {list.hasMore && !list.loading && <div ref={sentinelRef} style={{ height: 4 }} />}

            {creating && meta.ready && (
                <TaskCreateSheet token={token} meta={meta} onClose={() => setCreating(false)}
                    onCreated={(t) => { setCreating(false); say("Task created."); nav(`${tb}/${t.id}`, { state: { from } }); }} />
            )}
            {managing && <TaskCatalogManager token={token} meta={meta} onClose={() => { setManaging(false); list.refresh(); }} />}
            {toast}
        </div>
    );
}

// tiny local debounce (keeps the page free of extra deps)
import { useEffect } from "react";
function useDebounced(value, ms, set) {
    useEffect(() => { const t = setTimeout(() => set(String(value).trim()), ms); return () => clearTimeout(t); }, [value, ms, set]);
}