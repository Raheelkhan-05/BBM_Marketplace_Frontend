// src/pages/SalesEnquiriesPage.jsx
// The salesperson's own enquiry threads, newest activity first.
// Lead heat (Hot / Warm / Cold / Dead) is set from each row and filterable in SQL on the server.
// City: every row shows its city, and the list can be filtered by one or many cities (server side).
// Lists: the COMPANY's lists + exclusive groups, created by the admin in the Sales monitor. Filter rail,
//        per-row tagging, and multi-select "Add to list". Only the OWNER of an enquiry can tag it;
//        threads shared with me show their lists read only.
// Opens instantly from cache and refreshes quietly; hovering/touching a row warms up its thread.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { saveSnap, takeSnap, restoreScroll } from "../utils/listSnapshot.js";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Plus, Search, X, Receipt, Inbox, Loader2, Trophy, XCircle, Users, Bell, PhoneCall, MapPin, Tag, ListChecks, Check } from "lucide-react";
import { dateTime, listTime, qty } from "../components/sales/salesThreadFmt.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocket } from "../context/SocketContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import useRfqLive from "../hooks/useRfqLive.js";
import useSalesLists, { nextTags, countDeltas } from "../hooks/useSalesLists.js";
import { fetchThreadList, fetchThreadCities, setThreadHeat } from "../utils/salesExtrasApi.js";
import { applyLists } from "../utils/salesListsApi.js";
import useListScrollRestore, { saveListScroll, peekListScroll } from "../hooks/useListScrollRestore.js";
import { cacheGet, cacheSet, nsOf, prefetchThread } from "../utils/salesThreadCache.js";
import { HEATS, HEAT_BY, EMPTY_HEAT, matchHeat } from "../components/sales/salesHeat.jsx";
import SalesNewEnquirySheet from "../components/sales/SalesNewEnquirySheet.jsx";
import SalesCityFilter from "../components/sales/SalesCityFilter.jsx";
import SalesListFilter from "../components/sales/lists/SalesListFilter.jsx";
import SalesListPicker from "../components/sales/lists/SalesListPicker.jsx";
import { ListChip } from "../components/sales/lists/ListUi.jsx";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.cold.css";
import "../components/sales/sales-chat.css";
import "../components/sales/sales-heat.css";
import "../components/sales/sales-city.css";
import "../components/sales/sales-lists.css";

const PAGE = 15;
const MAX_PAGE = 100; // server cap
const LIST_ID = "sales-enquiries";
const mergeUnique = (prev, inc) => { const s = new Set(prev.map((i) => i.id)); return [...prev, ...inc.filter((i) => !s.has(i.id))]; };
const TABS = [["all", "All"], ["unread", "Unread"], ["open", "Open"], ["reminder", "Reminders"], ["cold", "Cold calls"], ["won", "Won"], ["lost", "Lost"]];
const EMPTY_COUNTS = { all: 0, unread: 0, open: 0, reminder: 0, cold: 0, won: 0, lost: 0 };
const CHAT_EVENTS = ["salesChat:message", "salesChat:read", "salesChat:participants", "connect"];

const kindOf = (t) => (t.status !== "closed" ? "open" : t.outcome === "won" ? "won" : t.outcome === "lost" ? "lost" : "closed");
const matchLists = (ids, f) => !f.length || (ids || []).some((x) => f.includes(x));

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

// canEdit = I own the enquiry. A shared enquiry shows its lists but can't be changed by me.
const ListStrip = memo(function ListStrip({ id, tags, canEdit, onTag, onFilter }) {
    const shown = tags.slice(0, 3);
    const more = tags.length - shown.length;
    if (!canEdit && !tags.length) return null;
    return (
        <div className="lx-strip" role="group" aria-label="Lists">
            <span className="lx-lbl"><Tag size={12} aria-hidden="true" />Lists</span>
            {shown.map((l) => <ListChip key={l.id} l={l} small onClick={() => onFilter(l.id)} title={`Show only “${l.name}”`} />)}
            {more > 0 && <span className="lx-more">+{more}</span>}
            {canEdit && <button type="button" className="lx-add" onClick={() => onTag(id)}>{tags.length ? "Edit" : "+ Add to list"}</button>}
        </div>
    );
});

const ThreadRow = memo(function ThreadRow({ t, onWarm, onHeat, byId, selecting, picked, onPick, onTag, onFilterList }) {
    const kind = kindOf(t);
    const warm = () => onWarm(t.id);
    const due = !!t.reminderAt && new Date(t.reminderAt).getTime() <= Date.now();
    const hasProduct = t.hasProduct !== false;
    const cold = t.kind === "cold_call";
    const unread = t.unread > 0 ? t.unread : 0;
    const mentions = unread > 0 ? t.mentions || 0 : 0;
    const mine = !t.shared;                       // only the owner of an enquiry can put it in a list (lists are the company's)
    const tags = (t.listIds || []).map((id) => byId.get(id)).filter(Boolean);
    const open = (e) => { if (!selecting) return; e.preventDefault(); if (mine) onPick(t.id); };

    return (
        <li className={`sh-li lx-li${selecting ? " selecting" : ""}${picked ? " picked" : ""}${selecting && !mine ? " locked" : ""}`}>
            {selecting && (
                <button type="button" className={`lx-cb${picked ? " on" : ""}`} disabled={!mine} aria-pressed={picked}
                    title={mine ? "" : "Only the owner of this enquiry can add it to a list"}
                    aria-label={`Select ${t.displayName}`} onClick={() => onPick(t.id)}>
                    {picked && <Check size={14} strokeWidth={3} />}
                </button>
            )}
            <Link to={`/sales/enquiries/${t.id}`} className={`st-row${kind === "open" ? "" : " closed"}${unread ? " unread" : ""}`}
                onPointerEnter={warm} onFocus={warm} onClick={open}>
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
            <ListStrip id={t.id} tags={tags} canEdit={mine} onTag={onTag} onFilter={onFilterList} />
        </li >
    );
});

export default function SalesEnquiriesPage() {
    const { token } = useAuth();
    const { say } = useOutletContext();
    const { socket } = useSocket() || {};
    const nav = useNavigate();
    const [sp, setSp] = useSearchParams();
    const snapId = `${nsOf(token)}|sales-enquiries`;
    const snapRef = useRef(undefined);
    if (snapRef.current === undefined) snapRef.current = takeSnap(snapId);
    const snap = snapRef.current;
    const sd = snap?.d;

    const [qInput, setQInput] = useState(sd?.qInput ?? "");
    const [q, setQ] = useState((sd?.qInput ?? "").trim());
    const [filter, setFilter] = useState(sd?.filter ?? "all");
    const [heat, setHeat] = useState(sd?.heat ?? "");
    const [cities, setCities] = useState(sd?.cities ?? []);
    const [listF, setListF] = useState(sd?.listF ?? []);
    const [cityOpts, setCityOpts] = useState(sd?.cityOpts ?? { list: [], none: 0 });
    const [items, setItems] = useState(sd?.items ?? []);
    const [total, setTotal] = useState(sd?.total ?? 0);
    const [counts, setCounts] = useState(sd?.counts ?? EMPTY_COUNTS);
    const [heatCounts, setHeatCounts] = useState(sd?.heatCounts ?? EMPTY_HEAT);
    const [unreadMsgs, setUnreadMsgs] = useState(sd?.unreadMsgs ?? 0);
    const [hasMore, setHasMore] = useState(!!sd?.hasMore);
    const [loading, setLoading] = useState(!sd);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");
    const [creating, setCreating] = useState(false);

    const [selecting, setSelecting] = useState(false);
    const [sel, setSel] = useState(() => new Set());
    const [pick, setPick] = useState(null);          // { rows } while the "Add to list" sheet is open

    const cityParam = cities.join("|");
    const listParam = listF.join(",");

    const abortRef = useRef(null);
    const seqRef = useRef(0);
    const citySeq = useRef(0);
    const itemsRef = useRef([]); itemsRef.current = items;
    const filterRef = useRef(filter); filterRef.current = filter;
    const heatRef = useRef(heat); heatRef.current = heat;
    const listFRef = useRef(listF); listFRef.current = listF;
    const pendingRef = useRef(new Map());            // id -> heat still being saved: refreshes must not undo it
    const pendingTags = useRef(new Map());           // id -> list ids still being saved
    const reloadT = useRef(0);
    const refreshRef = useRef(() => { });
    const hasMoreRef = useRef(hasMore); hasMoreRef.current = hasMore;

    const L = useSalesLists(token, { onRemoteChange: () => refreshRef.current() });

    useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
    useEffect(() => { if (sp.get("new") === "1") { setCreating(true); setSp({}, { replace: true }); } }, [sp, setSp]);

    // a list that was deleted (here or on another device) must not stay selected as a filter
    useEffect(() => {
        if (!L.ready) return;
        setListF((f) => { const n = f.filter((id) => L.byId.has(id)); return n.length === f.length ? f : n; });
    }, [L.ready, L.byId]);

    // overlay not-yet-saved heat / list changes on whatever the server returns
    const fix = (list) => {
        const ph = pendingRef.current, pt = pendingTags.current;
        if (!ph.size && !pt.size) return list;
        return list
            .map((i) => {
                let n = i;
                if (ph.has(i.id)) { const h = ph.get(i.id); n = { ...n, heat: h, kind: h && n.kind === "cold_call" ? "enquiry" : n.kind }; }
                if (pt.has(i.id)) n = { ...n, listIds: pt.get(i.id) };
                return n;
            })
            .filter((i) => {
                if (ph.has(i.id) && !(matchHeat(i.heat, heatRef.current) && !(filterRef.current === "cold" && i.kind !== "cold_call"))) return false;
                if (pt.has(i.id) && !matchLists(i.listIds, listFRef.current)) return false;
                return true;
            });
    };

    const load = useCallback(async (offset, append, silent = false) => {
        abortRef.current?.abort();
        const ctl = new AbortController(); abortRef.current = ctl;
        const my = ++seqRef.current;
        const key = `${nsOf(token)}|list|${q}|${filter}|${heat}|${cityParam}|${listParam}`;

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
            const res = await fetchThreadList(token, { q, status: filter === "all" ? "" : filter, heat, cities: cityParam, lists: listParam, limit, offset, signal: ctl.signal });
            if (my !== seqRef.current) return;
            if (!res.success) { if (!silent) { setError(res.message || "Couldn't load your enquiries."); setHasMore(false); } return; }
            const incoming = fix(res.items || []);
            const old = itemsRef.current;
            const keepTail = silent && !append && old.length > incoming.length;
            const next = append ? mergeUnique(old, incoming) : keepTail ? [...incoming, ...old.slice(incoming.length)] : incoming;
            setItems(next);
            setTotal(res.total ?? 0); setHasMore(keepTail ? hasMoreRef.current : !!res.hasMore);
            if (res.counts) setCounts({ ...EMPTY_COUNTS, ...res.counts });
            if (res.heatCounts) setHeatCounts({ ...EMPTY_HEAT, ...res.heatCounts });
            if (typeof res.unreadMessages === "number") setUnreadMsgs(res.unreadMessages);
            setError("");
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, q, filter, heat, cityParam, listParam]);

    const loadRef = useRef(load); loadRef.current = load;
    const loadedKey = useRef(sd ? `${q}|${filter}|${heat}|${cityParam}|${listParam}` : null);
    useEffect(() => {
        if (!token) return undefined;
        const k = `${q}|${filter}|${heat}|${cityParam}|${listParam}`;
        const quiet = loadedKey.current === k && itemsRef.current.length > 0;
        loadedKey.current = k;
        load(0, false, quiet);
        return () => abortRef.current?.abort();
    }, [load, token]); // eslint-disable-line react-hooks/exhaustive-deps

    useLayoutEffect(() => { if (snap?.restore) restoreScroll(snap.y); }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const rememberPlace = (e) => {
        if (selecting || !e.target.closest?.("a.st-row")) return;
        saveSnap(snapId, "/sales/enquiries", { items, total, counts, heatCounts, unreadMsgs, hasMore, qInput, filter, heat, cities, listF, cityOpts });
    };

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
    refreshRef.current = refresh;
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

    useListScrollRestore(LIST_ID, {
        count: items.length,
        busy: loading || loadingMore,
        hasMore,
        loadMore: () => load(items.length, true),
    });
    const warm = useCallback((id) => prefetchThread(token, id), [token]);

    const settleSoon = useCallback(() => {
        clearTimeout(reloadT.current);
        reloadT.current = setTimeout(() => { if (!pendingRef.current.size && !pendingTags.current.size) loadRef.current(0, false, true); }, 500);
    }, []);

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
        settleSoon();
    }, [token, say, settleSoon]);

    // ---- lists ----
    // Instant: tags (and list counts) change on screen first, one atomic request saves them. Returns true on success.
    const applyTags = useCallback(async (ids, add, remove) => {
        const before = new Map(ids.map((id) => [id, itemsRef.current.find((i) => i.id === id)?.listIds || []]));
        const after = new Map(ids.map((id) => [id, nextTags(before.get(id), add, remove, L.get)]));
        const deltas = {};
        ids.forEach((id) => { const d = countDeltas(before.get(id), after.get(id)); for (const k in d) deltas[k] = (deltas[k] || 0) + d[k]; });

        after.forEach((v, id) => pendingTags.current.set(id, v));
        const f = listFRef.current;
        const dropped = f.length ? ids.filter((id) => matchLists(before.get(id), f) && !matchLists(after.get(id), f)).length : 0;
        setItems((list) => list
            .map((i) => (after.has(i.id) ? { ...i, listIds: after.get(i.id) } : i))
            .filter((i) => !after.has(i.id) || matchLists(i.listIds, f)));
        if (dropped) setTotal((n) => Math.max(0, n - dropped));
        L.bump(deltas);

        const res = await applyLists(token, { enquiryIds: ids, add, remove });
        const release = () => ids.forEach((id) => { if (pendingTags.current.get(id) === after.get(id)) pendingTags.current.delete(id); });
        release();
        if (!res.success) {
            say(res.message || "Couldn't update the lists. Please try again.");
            L.refresh();
            loadRef.current(0, false, true);
            return false;
        }
        if (res.tags) {
            setItems((list) => list.map((i) => (res.tags[i.id] && !pendingTags.current.has(i.id) ? { ...i, listIds: res.tags[i.id] } : i)));
        }
        if (res.skipped) { say("Some enquiries weren't yours, so they were skipped."); L.refresh(); }
        settleSoon();
        return true;
    }, [token, say, L, settleSoon]);

    const openPicker = useCallback((ids) => {
        const all = itemsRef.current.filter((i) => ids.includes(i.id));
        const rows = all.filter((i) => !i.shared);
        if (rows.length) setPick({ rows, skipped: all.length - rows.length });
    }, []);
    const onTagOne = useCallback((id) => openPicker([id]), [openPicker]);
    const onFilterList = useCallback((id) => setListF([id]), []);

    const togglePick = useCallback((id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
    const exitSelect = () => { setSelecting(false); setSel(new Set()); };
    const selectAll = () => setSel(new Set(items.filter((i) => !i.shared).map((i) => i.id)));

    const heatLabel = heat === "none" ? "unrated" : heat ? HEAT_BY[heat].label.toLowerCase() : "";
    const hasCity = cities.length > 0;
    const hasList = listF.length > 0;
    const cityNote = !hasCity ? "" : cities.length === 1 ? ` in ${cities[0] === "__none" ? "no city" : cities[0]}` : ` in ${cities.length} cities`;
    const listNote = !hasList ? "" : listF.length === 1 ? ` in “${L.byId.get(listF[0])?.name || "list"}”` : ` in ${listF.length} lists`;
    const emptyTitle = q ? "No enquiries match your search"
        : hasList ? `No enquiries${listNote}`
            : hasCity ? `No enquiries${cityNote}`
                : heat ? `No ${heatLabel} enquiries`
                    : filter === "unread" ? "You're all caught up"
                        : filter === "reminder" ? "No reminders set"
                            : filter === "cold" ? "No cold calls logged"
                                : filter === "won" ? "No won enquiries yet"
                                    : filter === "lost" ? "No lost enquiries"
                                        : filter === "open" ? "No open enquiries" : "No enquiries yet";
    const emptyText = q ? "Try a different company, product, city or GST number."
        : hasList ? "Nothing in the selected lists matches your other filters. Change or clear the list filter."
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
                <div className="lx-actions">
                    <button type="button" className={`st-btn${selecting ? " on" : ""}`} aria-pressed={selecting} onClick={() => (selecting ? exitSelect() : setSelecting(true))}>
                        <ListChecks size={16} />{selecting ? "Done" : "Select"}
                    </button>
                    <button type="button" className="st-btn pri" onClick={() => setCreating(true)}><Plus size={16} />New enquiry</button>
                </div>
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

            <SalesListFilter groups={L.groups} lists={L.lists} ready={L.ready} value={listF} onChange={setListF} readOnly />

            {!loading && !error && (
                <p className="gd-note">
                    {total} enquir{total === 1 ? "y" : "ies"}{listNote}{cityNote}
                    {unreadMsgs > 0 && <> · <b>{unreadMsgs > 99 ? "99+" : unreadMsgs} unread message{unreadMsgs === 1 ? "" : "s"}</b> in {counts.unread} enquir{counts.unread === 1 ? "y" : "ies"}</>}
                </p>
            )}

            {loading && items.length === 0 ? (
                <div className="st-list">{[0, 1, 2, 3].map((i) => <div key={i} className="st-sk tall" />)}</div>
            ) : items.length > 0 ? (
                <ul className={`st-list${loading && !snap ? " busy" : ""}`} onClickCapture={rememberPlace}>
                    {items.map((t) => (
                        <ThreadRow key={t.id} t={t} onWarm={warm} onHeat={changeHeat} byId={L.byId}
                            selecting={selecting} picked={sel.has(t.id)} onPick={togglePick} onTag={onTagOne} onFilterList={onFilterList} />
                    ))}
                </ul>
            ) : !loading && !error && (
                <div className="st-empty-card" style={{ marginTop: 10 }}>
                    <Inbox size={22} />
                    <b>{emptyTitle}</b>
                    {emptyText}
                    {hasList && <button type="button" className="st-btn" onClick={() => setListF([])}>Clear list filter</button>}
                    {hasCity && <button type="button" className="st-btn" onClick={() => setCities([])}>Clear city filter</button>}
                    {!q && !heat && !hasCity && !hasList && filter === "all" && <button type="button" className="st-btn pri" onClick={() => setCreating(true)}><Plus size={16} />New enquiry</button>}
                </div>
            )}

            {loadingMore && <p className="st-more" aria-live="polite"><Loader2 size={16} className="st-spin" />Loading more…</p>}
            {!loading && error && <div className="st-empty-card"><b>{error}</b><button type="button" className="st-btn" onClick={() => load(0, false)}>Try again</button></div>}
            {hasMore && !loading && <div ref={sentinelRef} style={{ height: 4 }} />}

            {selecting && (
                <div className="lx-selbar" role="region" aria-label="Selected enquiries">
                    <b>{sel.size}</b><span>selected</span>
                    <button type="button" className="lx-link" onClick={sel.size ? () => setSel(new Set()) : selectAll}>{sel.size ? "Clear" : "Select all loaded"}</button>
                    <span className="sp" />
                    <button type="button" className="st-btn pri" disabled={!sel.size} onClick={() => openPicker([...sel])}><Tag size={15} />Add to list</button>
                    <button type="button" className="st-btn" onClick={exitSelect}>Done</button>
                </div>
            )}

            {creating && (
                <SalesNewEnquirySheet token={token} onClose={() => setCreating(false)}
                    onCreated={(t) => { setCreating(false); say(t?.kind === "cold_call" ? "Cold call logged." : "Enquiry created."); nav(`/sales/enquiries/${t.id}`); }} />
            )}

            {pick && (
                <SalesListPicker targets={pick.rows} skipped={pick.skipped} L={L} onApply={applyTags}
                    onClose={() => { setPick(null); if (selecting) setSel(new Set()); }} />
            )}

        </div>
    );
}