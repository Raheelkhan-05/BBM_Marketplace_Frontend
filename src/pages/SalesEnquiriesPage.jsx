// The salesperson's own enquiry threads, newest activity first.
// Lead heat (Hot / Warm / Cold / Dead) is set from each row and filterable in SQL on the server.
// City: every row shows its city, and the list can be filtered by one or many cities (server side).
// Opens instantly from cache and refreshes quietly; hovering/touching a row warms up its thread.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Plus, Search, X, Receipt, Inbox, Loader2, Trophy, XCircle, Users, Bell, PhoneCall, MapPin } from "lucide-react";
import { dateTime, listTime, qty } from "../components/sales/salesThreadFmt.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocket } from "../context/SocketContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import useRfqLive from "../hooks/useRfqLive.js";
import { fetchThreadList, fetchThreadCities, setThreadHeat } from "../utils/salesExtrasApi.js";
import { cacheGet, cacheSet, nsOf, prefetchThread } from "../utils/salesThreadCache.js";
import { HEATS, HEAT_BY, EMPTY_HEAT, matchHeat } from "../components/sales/salesHeat.jsx";
import SalesNewEnquirySheet from "../components/sales/SalesNewEnquirySheet.jsx";
import SalesCityFilter from "../components/sales/SalesCityFilter.jsx";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.cold.css";
import "../components/sales/sales-chat.css";
import "../components/sales/sales-heat.css";
import "../components/sales/sales-city.css";

const PAGE = 15;
const MAX_PAGE = 100; // server cap
const mergeUnique = (prev, inc) => { const s = new Set(prev.map((i) => i.id)); return [...prev, ...inc.filter((i) => !s.has(i.id))]; };
const TABS = [["all", "All"], ["unread", "Unread"], ["open", "Open"], ["reminder", "Reminders"], ["cold", "Cold calls"], ["won", "Won"], ["lost", "Lost"]];
const EMPTY_COUNTS = { all: 0, unread: 0, open: 0, reminder: 0, cold: 0, won: 0, lost: 0 };
const CHAT_EVENTS = ["salesChat:message", "salesChat:read", "salesChat:participants", "connect"];

const kindOf = (t) => (t.status !== "closed" ? "open" : t.outcome === "won" ? "won" : t.outcome === "lost" ? "lost" : "closed");

const HeatStrip = memo(function HeatStrip({ id, value, onPick }) {
    return (
        <div className="sh-strip" role="group" aria-label="Lead heat">
            <span className="sh-lbl">Heat</span>
            {HEATS.map(({ key, label, Icon }) => (
                <button key={key} type="button" className={`sh-pill ${key}${value === key ? " on" : ""}`} aria-pressed={value === key}
                    onClick={() => onPick(id, value === key ? null : key)}>
                    <Icon size={14} aria-hidden="true" />{label}
                </button>
            ))}
        </div>
    );
});

const ThreadRow = memo(function ThreadRow({ t, onWarm, onHeat }) {
    const kind = kindOf(t);
    const warm = () => onWarm(t.id);
    const due = !!t.reminderAt && new Date(t.reminderAt).getTime() <= Date.now();
    const hasProduct = t.hasProduct !== false;
    const cold = t.kind === "cold_call";
    const unread = t.unread > 0 ? t.unread : 0;
    const mentions = unread > 0 ? t.mentions || 0 : 0;

    return (
        <li className="sh-li">
            <Link to={`/sales/enquiries/${t.id}`} className={`st-row${kind === "open" ? "" : " closed"}${unread ? " unread" : ""}`}
                onPointerEnter={warm} onFocus={warm}>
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
                    <span className={`ct-loc${t.city ? "" : " none"}`} title={t.city ? `City: ${t.city}` : "No city added yet"}>
                        <MapPin size={12} aria-hidden="true" />{t.city || "City not set"}
                    </span>
                    <span className="st-row-2">
                        {hasProduct ? `${t.productName} · ${qty(t.quantity)} ${t.unit}` : <span className="st-noprod-t">No product yet</span>}
                    </span>
                    {t.lastPreview && <span className="st-row-4" style={unread ? { fontWeight: 700, color: "var(--st-ink, #0a2730)" } : undefined}>{t.lastPreview}</span>}
                    <span className="st-row-3">
                        <small>{cold ? "Logged" : "Posted"} {dateTime(t.createdAt)}</small>
                        <span className="st-badges">
                            {t.shared && (
                                <span className="st-bd" title={`Shared with you${t.salespersonName ? ` by ${t.salespersonName}` : ""}`}>
                                    <Users size={12} />{t.salespersonName ? `By ${t.salespersonName}` : "Shared"}
                                </span>
                            )}
                            {cold && <span className="st-bd cold" title="Started as a cold call"><PhoneCall size={12} />Cold call</span>}
                            {t.reminderAt && kind === "open" && (
                                <span className={`st-bd rem${due ? " due" : ""}`} title={due ? "Reminder due" : "Reminder"}>
                                    <Bell size={12} />{due ? "Due " : ""}{dateTime(t.reminderAt)}
                                </span>
                            )}
                            {t.quotesCount > 0 && (
                                <span className="st-bd" title={`${t.quotesCount} quotation${t.quotesCount === 1 ? "" : "s"} sent`}>
                                    <Receipt size={12} />{t.quotesCount}
                                </span>
                            )}
                            {kind === "won" && <span className="st-bd won"><Trophy size={12} />Won</span>}
                            {kind === "lost" && <span className="st-bd lost"><XCircle size={12} />Lost</span>}
                            {kind === "closed" && <span className="st-bd mute">Closed</span>}
                        </span>
                    </span>
                </span>
            </Link>
            <HeatStrip id={t.id} value={t.heat || null} onPick={onHeat} />
        </li >
    );
});

export default function SalesEnquiriesPage() {
    const { token } = useAuth();
    const { say } = useOutletContext();
    const { socket } = useSocket() || {};
    const nav = useNavigate();
    const [sp, setSp] = useSearchParams();

    const [qInput, setQInput] = useState("");
    const [q, setQ] = useState("");
    const [filter, setFilter] = useState("all");
    const [heat, setHeat] = useState("");            // "" | hot | warm | cold | dead | none
    const [cities, setCities] = useState([]);        // selected city names ("__none" = no city)
    const [cityOpts, setCityOpts] = useState({ list: [], none: 0 });
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [counts, setCounts] = useState(EMPTY_COUNTS);
    const [heatCounts, setHeatCounts] = useState(EMPTY_HEAT);
    const [unreadMsgs, setUnreadMsgs] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");
    const [creating, setCreating] = useState(false);

    const cityParam = cities.join("|");

    const abortRef = useRef(null);
    const seqRef = useRef(0);
    const citySeq = useRef(0);
    const itemsRef = useRef([]); itemsRef.current = items;
    const filterRef = useRef(filter); filterRef.current = filter;
    const heatRef = useRef(heat); heatRef.current = heat;
    const pendingRef = useRef(new Map());            // id -> heat still being saved: refreshes must not undo it
    const reloadT = useRef(0);

    useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
    useEffect(() => { if (sp.get("new") === "1") { setCreating(true); setSp({}, { replace: true }); } }, [sp, setSp]);

    // overlay not-yet-saved heat changes on whatever the server returns
    const fix = (list) => {
        const p = pendingRef.current;
        if (!p.size) return list;
        return list
            .map((i) => {
                if (!p.has(i.id)) return i;
                const h = p.get(i.id);
                return { ...i, heat: h, kind: h && i.kind === "cold_call" ? "enquiry" : i.kind };
            })
            .filter((i) => !p.has(i.id) || (matchHeat(i.heat, heatRef.current) && !(filterRef.current === "cold" && i.kind !== "cold_call")));
    };

    const load = useCallback(async (offset, append, silent = false) => {
        abortRef.current?.abort();
        const ctl = new AbortController(); abortRef.current = ctl;
        const my = ++seqRef.current;
        const key = `${nsOf(token)}|list|${q}|${filter}|${heat}|${cityParam}`;

        let have = itemsRef.current.length;
        if (!append && !silent) {
            const c = cacheGet(key);
            if (c) {
                setItems(c.items); setTotal(c.total); setHasMore(c.hasMore);
                if (c.counts) setCounts({ ...EMPTY_COUNTS, ...c.counts });
                if (c.heatCounts) setHeatCounts({ ...EMPTY_HEAT, ...c.heatCounts });
                if (typeof c.unreadMessages === "number") setUnreadMsgs(c.unreadMessages);
                setError(""); setLoading(false);
                itemsRef.current = c.items; have = c.items.length; silent = true;
            }
        }

        if (append) setLoadingMore(true); else if (!silent) { setError(""); setLoading(true); }
        try {
            const limit = silent && !append ? Math.min(Math.max(PAGE, have), MAX_PAGE) : PAGE;
            const res = await fetchThreadList(token, { q, status: filter === "all" ? "" : filter, heat, cities: cityParam, limit, offset, signal: ctl.signal });
            if (my !== seqRef.current) return;
            if (!res.success) { if (!silent) { setError(res.message || "Couldn't load your enquiries."); setHasMore(false); } return; }
            const incoming = fix(res.items || []);
            const next = append ? mergeUnique(itemsRef.current, incoming) : incoming;
            setItems(next);
            setTotal(res.total ?? 0); setHasMore(!!res.hasMore);
            if (res.counts) setCounts({ ...EMPTY_COUNTS, ...res.counts });
            if (res.heatCounts) setHeatCounts({ ...EMPTY_HEAT, ...res.heatCounts });
            if (typeof res.unreadMessages === "number") setUnreadMsgs(res.unreadMessages);
            setError("");
            const old = cacheGet(key);
            cacheSet(key, {
                items: next, total: res.total ?? 0, hasMore: !!res.hasMore,
                unreadMessages: res.unreadMessages ?? old?.unreadMessages ?? 0,
                counts: res.counts || old?.counts || null, heatCounts: res.heatCounts || old?.heatCounts || null,
            });
        } catch (e) {
            if (e?.name !== "AbortError" && !silent && my === seqRef.current) setHasMore(false);
        } finally {
            if (my === seqRef.current) { setLoading(false); setLoadingMore(false); }
        }
    }, [token, q, filter, heat, cityParam]);

    const loadRef = useRef(load); loadRef.current = load;
    useEffect(() => { if (!token) return undefined; load(0, false); return () => abortRef.current?.abort(); }, [load, token]);

    // The cities that exist across my enquiries (for the filter), refreshed quietly together with the list.
    const loadCities = useCallback(async () => {
        const my = ++citySeq.current;
        const res = await fetchThreadCities(token);
        if (my !== citySeq.current || !res.success) return;
        setCityOpts({ list: res.cities || [], none: res.none || 0 });
    }, [token]);
    const loadCitiesRef = useRef(loadCities); loadCitiesRef.current = loadCities;
    useEffect(() => { if (token) loadCities(); }, [token, loadCities]);

    const refresh = useCallback(() => { loadRef.current(0, false, true); loadCitiesRef.current(); }, []);
    useRfqLive(refresh, { enabled: !!token });

    useEffect(() => {
        if (!socket || !token) return undefined;
        let t;
        const fire = () => { clearTimeout(t); t = setTimeout(refresh, 400); };
        CHAT_EVENTS.forEach((e) => socket.on(e, fire));
        return () => { clearTimeout(t); CHAT_EVENTS.forEach((e) => socket.off(e, fire)); };
    }, [socket, token, refresh]);

    useEffect(() => () => clearTimeout(reloadT.current), []);

    const sentinelRef = useInfiniteScrollSentinel(
        () => !loadingMore && hasMore && load(items.length, true),
        { lookahead: 600, disabled: loading || loadingMore || !hasMore },
    );

    const warm = useCallback((id) => prefetchThread(token, id), [token]);

    // Instant: the pill flips, the row leaves a heat-filtered list, counts move. The save runs behind it.
    const changeHeat = useCallback(async (id, next) => {
        const cur = itemsRef.current.find((i) => i.id === id);
        if (!cur) return;
        const prev = cur.heat || null;
        const wasCold = !!next && cur.kind === "cold_call";   // any heat makes a cold call a regular enquiry
        if (prev === next && !wasCold) return;

        pendingRef.current.set(id, next);
        const keep = (i) => matchHeat(i.heat, heatRef.current) && !(filterRef.current === "cold" && i.kind !== "cold_call");
        const gone = !matchHeat(next, heatRef.current) || (wasCold && filterRef.current === "cold");
        setItems((list) => list
            .map((i) => (i.id === id ? { ...i, heat: next, ...(wasCold ? { kind: "enquiry" } : {}) } : i))
            .filter(keep));
        if (gone) setTotal((n) => Math.max(0, n - 1));
        if (wasCold) setCounts((c) => ({ ...c, cold: Math.max(0, (c.cold || 0) - 1) }));
        if (prev !== next) {
            setHeatCounts((c) => ({
                ...c,
                [prev || "none"]: Math.max(0, (c[prev || "none"] || 0) - 1),
                [next || "none"]: (c[next || "none"] || 0) + 1,
            }));
        }

        const res = await setThreadHeat(token, id, next);
        if (pendingRef.current.get(id) === next) pendingRef.current.delete(id);
        if (!res.success) say(res.message || "Couldn't update the heat. Please try again.");
        clearTimeout(reloadT.current);
        reloadT.current = setTimeout(() => { if (!pendingRef.current.size) loadRef.current(0, false, true); }, 500);
    }, [token, say]);

    const heatLabel = heat === "none" ? "unrated" : heat ? HEAT_BY[heat].label.toLowerCase() : "";
    const hasCity = cities.length > 0;
    const cityNote = !hasCity ? "" : cities.length === 1 ? ` in ${cities[0] === "__none" ? "no city" : cities[0]}` : ` in ${cities.length} cities`;
    const emptyTitle = q ? "No enquiries match your search"
        : hasCity ? `No enquiries${cityNote}`
            : heat ? `No ${heatLabel} enquiries`
                : filter === "unread" ? "You're all caught up"
                    : filter === "reminder" ? "No reminders set"
                        : filter === "cold" ? "No cold calls logged"
                            : filter === "won" ? "No won enquiries yet"
                                : filter === "lost" ? "No lost enquiries"
                                    : filter === "open" ? "No open enquiries" : "No enquiries yet";
    const emptyText = q ? "Try a different company, product, city or GST number."
        : hasCity ? "Nothing matches the selected cities with your other filters. Change or clear the city filter."
            : heat ? "Change the heat on an enquiry from the list, or pick another filter."
                : filter === "unread" ? "When an admin or teammate writes in one of your enquiries, it will show up here until you open it."
                    : filter === "reminder" ? "Open an enquiry, tap + and choose Set reminder. Reminders clear when you add an update."
                        : filter === "cold" ? "Tap New enquiry, choose Cold call / other, and log the call. Add the product later when they ask for one."
                            : filter === "won" ? "Enquiries you mark as won will show up here."
                                : filter === "lost" ? "Enquiries you mark as lost will show up here."
                                    : filter === "open" ? "Everything is closed. Start a new enquiry when a customer asks for a price."
                                        : "When a customer asks for a price, start an enquiry. Spoke to someone who isn't ready yet? Log it as a cold call.";

    return (
        <div className="gd st-listpage">
            <div className="gk-ph" style={{ marginTop: 22 }}>
                <div><h1>RFQs</h1><p>Price requests and calls you take from customers. Only you and the people added to a chat can see them.</p></div>
                <button type="button" className="st-btn pri" onClick={() => setCreating(true)}><Plus size={16} />New enquiry</button>
            </div>

            <label className="st-srch st-srch-l" style={{ marginTop: 14 }}>
                <Search size={16} aria-hidden="true" />
                <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search by company, product, city or GST number" aria-label="Search enquiries" />
                {qInput && <button type="button" aria-label="Clear search" onClick={() => setQInput("")}><X size={14} /></button>}
            </label>

            <div className="st-tabs" role="group" aria-label="Filter enquiries">
                {TABS.map(([v, l]) => {
                    const n = counts[v] ?? 0;
                    return (
                        <button key={v} type="button" className={`st-tab ${v}${v === "unread" && n > 0 ? " has" : ""}`} aria-pressed={filter === v} onClick={() => setFilter(v)}>
                            {l}<span className="n">{n}</span>
                        </button>
                    );
                })}
            </div>

            <div className="sh-fl" role="group" aria-label="Filter by lead heat">
                <button type="button" className={`sh-chip${!heat ? " on" : ""}`} aria-pressed={!heat} onClick={() => setHeat("")}>Any heat</button>
                {HEATS.map(({ key, label, Icon }) => (
                    <button key={key} type="button" className={`sh-chip ${key}${heat === key ? " on" : ""}`} aria-pressed={heat === key} onClick={() => setHeat(heat === key ? "" : key)}>
                        <Icon size={14} aria-hidden="true" />{label}<span className="n">{heatCounts[key] ?? 0}</span>
                    </button>
                ))}
                <button type="button" className={`sh-chip${heat === "none" ? " on" : ""}`} aria-pressed={heat === "none"} onClick={() => setHeat(heat === "none" ? "" : "none")}>
                    Unrated<span className="n">{heatCounts.none ?? 0}</span>
                </button>
            </div>

            <SalesCityFilter value={cities} onChange={setCities} options={cityOpts.list} noneCount={cityOpts.none} />

            {!loading && !error && (
                <p className="gd-note">
                    {total} enquir{total === 1 ? "y" : "ies"}{cityNote}
                    {unreadMsgs > 0 && <> · <b>{unreadMsgs > 99 ? "99+" : unreadMsgs} unread message{unreadMsgs === 1 ? "" : "s"}</b> in {counts.unread} enquir{counts.unread === 1 ? "y" : "ies"}</>}
                </p>
            )}

            {loading && items.length === 0 ? (
                <div className="st-list">{[0, 1, 2, 3].map((i) => <div key={i} className="st-sk tall" />)}</div>
            ) : items.length > 0 ? (
                <ul className={`st-list${loading ? " busy" : ""}`}>
                    {items.map((t) => <ThreadRow key={t.id} t={t} onWarm={warm} onHeat={changeHeat} />)}
                </ul>
            ) : !loading && !error && (
                <div className="st-empty-card" style={{ marginTop: 10 }}>
                    <Inbox size={22} />
                    <b>{emptyTitle}</b>
                    {emptyText}
                    {hasCity && <button type="button" className="st-btn" onClick={() => setCities([])}>Clear city filter</button>}
                    {!q && !heat && !hasCity && filter === "all" && <button type="button" className="st-btn pri" onClick={() => setCreating(true)}><Plus size={16} />New enquiry</button>}
                </div>
            )}

            {loadingMore && <p className="st-more" aria-live="polite"><Loader2 size={16} className="st-spin" />Loading more…</p>}
            {!loading && error && <div className="st-empty-card"><b>{error}</b><button type="button" className="st-btn" onClick={() => load(0, false)}>Try again</button></div>}
            {hasMore && !loading && <div ref={sentinelRef} style={{ height: 4 }} />}

            {creating && (
                <SalesNewEnquirySheet token={token} onClose={() => setCreating(false)}
                    onCreated={(t) => { setCreating(false); say(t?.kind === "cold_call" ? "Cold call logged." : "Enquiry created."); nav(`/sales/enquiries/${t.id}`); }} />
            )}
        </div>
    );
}