// src/components/orderBook/OrderBookList.jsx
// The order list, shared by the salesperson page (mode "sales") and the company page (mode "team").
// Opens instantly from cache, refreshes quietly, and stays live through useOrderBookLive.
// Search covers customer name, order number, GST number and PO number.
// TEAM MODE FILTERS (combinable): date (tap a day, tap a second day for a range; on the placed date), salesperson, and status (the tabs).
// One slim row of pills; each active filter has its own ✕ and there is "Clear all".
// The list REMEMBERS its filters, search and scroll position: opening an order and coming back lands exactly where you were.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Search, X, Inbox, Loader2, CalendarDays, User } from "lucide-react";
import useInfiniteScrollSentinel from "../../hooks/useInfiniteScrollSentinel";
import useOrderBookLive from "../../hooks/useOrderBookLive.js";
import { cacheGet, cacheSet, nsOf } from "../../utils/salesThreadCache.js";
import { inr, listTime, itemsSummary, STATUS_LABEL } from "./orderBookFmt.js";
import StatusChip from "./StatusChip.jsx";
import { Presence, FilterPill, FilterSelect, DatePanel, Drawer, useMedia, ymd, dateLabel } from "./OrderBookFilterUi.jsx";
import "../sales/sales-threads.css";
import "./order-book.css";
import "./order-book-filters.css";

const PAGE = 15;
const MAX_PAGE = 100;
const EMPTY_COUNTS = { all: 0, pending: 0, placed: 0, processed: 0, shipped: 0, completed: 0, cancelled: 0 };
const LABEL = { ...STATUS_LABEL, pending: "Pending" };
const n1 = (n) => `${n} order${n === 1 ? "" : "s"}`;
const money = (n) => {
    const x = Number(n) || 0;
    return "₹" + x.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 });
};
const OPEN_STAGES = ["placed", "processed", "shipped"];

// One tile: name + count badge on top, amount below. size: "big" | "mid" | "sm".
// state: "true" (selected) | "mixed" (a child inside it is selected) | "false".
function Tile({ v, label, size, state, count, amount, onClick, extra }) {
    return (
        <button type="button" className={`obfu-tile obfu-${size} obfu-t-${v}`} aria-pressed={state}
            aria-label={`${label}: ${n1(count)}, ${amount}`} onClick={onClick} {...extra}>
            <span className="obfu-tile-h">
                <span className="obfu-tile-l">{label}</span>
                <span className="obfu-tile-n">{count}</span>
            </span>
            <span className="obfu-tile-a">{amount}</span>
        </button>
    );
}
const mergeUnique = (prev, inc) => { const s = new Set(prev.map((i) => i.id)); return [...prev, ...inc.filter((i) => !s.has(i.id))]; };

/* ------------------------------ remembered view (survives opening an order and coming back) ------------------------------ */
const views = new Map();          // `${ns}|obview|${mode}` -> { qInput, filter, dFrom, dTo, person, scrollY }
const viewGet = (k) => views.get(k) || null;
const viewSet = (k, patch) => {
    views.set(k, { ...(views.get(k) || {}), ...patch });
    while (views.size > 12) views.delete(views.keys().next().value);
};
const peopleCache = new Map();    // ns -> [{ id, name }]

const makeKey = (token, mode, q, filter, from, to, person) => `${nsOf(token)}|ob|${mode}|${q}|${filter}|${from}|${to}|${person}`;

/* ------------------------------ scrolling ------------------------------ */
// The element that actually scrolls the page (a layout container), or null when the window scrolls.
function scrollerOf(el) {
    let n = el?.parentElement;
    while (n && n !== document.body && n !== document.documentElement) {
        const s = getComputedStyle(n);
        if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n;
        n = n.parentElement;
    }
    return null;
}

const Row = memo(function Row({ o, base, team, onOpen }) {
    return (
        <li>
            <Link to={`${base}/${o.id}`} className="ob-row" onClick={onOpen}>
                <span className="ob-r1"><b>{o.customerName}</b><time dateTime={o.lastActivityAt}>{listTime(o.lastActivityAt)}</time></span>
                <span className="ob-r2">{o.orderNo}{o.poNumber ? ` · PO ${o.poNumber}` : ""} · {itemsSummary(o.items)}</span>
                <span className="ob-r3">
                    <strong>{inr(o.total)}</strong>
                    {team && o.salespersonName && <small>by {o.salespersonName}</small>}
                    <StatusChip status={o.status} />
                </span>
            </Link>
        </li>
    );
});

export default function OrderBookList({ mode, api, token, base, title, subtitle, action }) {
    const team = mode === "team";
    const vkey = `${nsOf(token)}|obview|${mode}`;

    // Everything the list needs to open exactly as it was left: filters, search, and the cached rows for them.
    const init = useRef(null);
    if (init.current === null) {
        const s = viewGet(vkey) || {};
        const dFrom = team ? s.dFrom || "" : "";
        // older saved views had a "single" mode with no end date: a single date is from = to
        const dTo = team ? (s.dateMode === "single" ? s.dFrom || "" : s.dTo || "") : "";
        const person = team ? s.person || "" : "";
        const filter = s.filter || "all";
        const qInput = s.qInput || "";
        init.current = { s, dFrom, dTo, person, filter, qInput, cache: cacheGet(makeKey(token, mode, qInput.trim(), filter, dFrom, dTo, person)) };
    }
    const I = init.current;

    const [qInput, setQInput] = useState(I.qInput);
    const [q, setQ] = useState(I.qInput.trim());
    const [filter, setFilter] = useState(I.filter);
    const [dFrom, setDFrom] = useState(I.dFrom);
    const [dTo, setDTo] = useState(I.dTo);
    const [person, setPerson] = useState(I.person);
    const [dateOpen, setDateOpen] = useState(false);
    const [alignRight, setAlignRight] = useState(false);
    const [people, setPeople] = useState(() => peopleCache.get(nsOf(token)) || []);

    const [items, setItems] = useState(I.cache?.items || []);
    const [total, setTotal] = useState(I.cache?.total || 0);
    const [counts, setCounts] = useState(I.cache?.counts ? { ...EMPTY_COUNTS, ...I.cache.counts } : EMPTY_COUNTS);
    const [hasMore, setHasMore] = useState(!!I.cache?.hasMore);
    const [loading, setLoading] = useState(!I.cache);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");

    const [amount, setAmount] = useState(I.cache?.amount ?? null);
    const [amounts, setAmounts] = useState(I.cache?.amounts ?? null);

    const abortRef = useRef(null);
    const seqRef = useRef(0);
    const itemsRef = useRef([]); itemsRef.current = items;
    const rootRef = useRef(null);
    const dateWrapRef = useRef(null);
    const restoreRef = useRef(I.s.scrollY > 0 ? I.s.scrollY : null);

    const isPhone = useMedia("(max-width: 640px)");
    const from = dFrom;
    const to = dTo;
    const today = ymd(new Date());

    useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);

    // Remember the view (without the scroll position, which is saved when an order is opened).
    useEffect(() => { viewSet(vkey, { qInput, filter, dFrom, dTo, person, dateMode: undefined }); }, [vkey, qInput, filter, dFrom, dTo, person]);

    // The people in the Salesperson filter.
    useEffect(() => {
        if (!team || !token || !api.salespeople) return undefined;
        let live = true;
        api.salespeople(token).then((r) => {
            if (!live || !r?.success) return;
            const list = r.salespeople || [];
            peopleCache.set(nsOf(token), list);
            setPeople(list);
        });
        return () => { live = false; };
    }, [team, token, api]);

    const load = useCallback(async (offset, append, silent = false) => {
        abortRef.current?.abort();
        const ctl = new AbortController(); abortRef.current = ctl;
        const my = ++seqRef.current;
        const key = makeKey(token, mode, q, filter, from, to, person);

        let have = itemsRef.current.length;
        if (!append && !silent) {
            const c = cacheGet(key);
            if (c) {
                setItems(c.items); setTotal(c.total); setHasMore(c.hasMore);
                if (c.counts) setCounts({ ...EMPTY_COUNTS, ...c.counts });
                setAmount(c.amount ?? null); setAmounts(c.amounts ?? null);
                setError(""); setLoading(false);
                itemsRef.current = c.items; have = c.items.length; silent = true;
            }
        }

        if (append) setLoadingMore(true); else if (!silent) { setError(""); setLoading(true); }
        try {
            // a silent refresh re-reads what is on screen, so scrolled pages don't collapse
            const limit = silent && !append ? Math.min(Math.max(PAGE, have), MAX_PAGE) : PAGE;
            const res = await api.list(token, {
                q, status: filter === "all" ? "" : filter, from, to, salesperson: person, limit, offset, signal: ctl.signal,
            });
            if (my !== seqRef.current) return;
            if (!res.success) { if (!silent) { setError(res.message || "Couldn't load the orders."); setHasMore(false); } return; }
            const next = append ? mergeUnique(itemsRef.current, res.items || []) : res.items || [];
            setItems(next); setTotal(res.total ?? 0); setHasMore(!!res.hasMore);
            if (res.counts) setCounts({ ...EMPTY_COUNTS, ...res.counts });
            if (!append) { setAmount(res.amount ?? null); setAmounts(res.amounts ?? null); }   // later pages don't carry it
            setError("");
            cacheSet(key, {
                items: next, total: res.total ?? 0, hasMore: !!res.hasMore,
                counts: res.counts || cacheGet(key)?.counts || null,
                amount: append ? (cacheGet(key)?.amount ?? null) : (res.amount ?? null),
                amounts: append ? (cacheGet(key)?.amounts ?? null) : (res.amounts ?? null),
            });
        } catch (e) {
            if (e?.name !== "AbortError" && !silent && my === seqRef.current) setHasMore(false);
        } finally {
            if (my === seqRef.current) { setLoading(false); setLoadingMore(false); }
        }
    }, [api, token, mode, q, filter, from, to, person]);

    const loadRef = useRef(load); loadRef.current = load;
    useEffect(() => { if (!token) return undefined; load(0, false); return () => abortRef.current?.abort(); }, [load, token]);
    useOrderBookLive(() => loadRef.current(0, false, true), { enabled: !!token });

    const sentinelRef = useInfiniteScrollSentinel(
        () => !loadingMore && hasMore && load(items.length, true),
        { lookahead: 600, disabled: loading || loadingMore || !hasMore },
    );

    /* ------------------------------ scroll position ------------------------------ */
    // Saved at the moment an order is opened (before the page changes and the browser clamps the scroll).
    const rememberScroll = useCallback(() => {
        const sc = scrollerOf(rootRef.current);
        viewSet(vkey, { scrollY: sc ? sc.scrollTop : window.scrollY });
    }, [vkey]);

    // Put it back as soon as the rows are on screen. It retries for a moment because a "scroll to top on route change"
    // elsewhere in the app can run just after this; any touch / wheel / key press by the user cancels it at once.
    const hasItems = items.length > 0;
    useLayoutEffect(() => {
        const y = restoreRef.current;
        if (y == null || !hasItems) return undefined;
        const apply = () => {
            const sc = scrollerOf(rootRef.current);
            if (sc) sc.scrollTop = y; else window.scrollTo(0, y);
        };
        const timers = [];
        const stop = () => {
            timers.forEach(clearTimeout);
            window.removeEventListener("wheel", stop);
            window.removeEventListener("touchstart", stop);
            window.removeEventListener("keydown", stop);
        };
        const done = () => { stop(); restoreRef.current = null; viewSet(vkey, { scrollY: 0 }); };
        apply();
        [0, 60, 200, 500].forEach((ms) => timers.push(setTimeout(apply, ms)));
        timers.push(setTimeout(done, 600));
        window.addEventListener("wheel", stop, { passive: true });
        window.addEventListener("touchstart", stop, { passive: true });
        window.addEventListener("keydown", stop);
        const cancel = () => done();
        window.addEventListener("wheel", cancel, { passive: true, once: true });
        window.addEventListener("touchstart", cancel, { passive: true, once: true });
        return () => { stop(); window.removeEventListener("wheel", cancel); window.removeEventListener("touchstart", cancel); };
    }, [hasItems, vkey]);

    /* ------------------------------ filter actions ------------------------------ */
    const dateActive = !!(from || to);
    const personName = person ? (people.find((p) => p.id === person)?.name || "Salesperson") : "";
    const activeCount = (dateActive ? 1 : 0) + (person ? 1 : 0) + (filter !== "all" ? 1 : 0);
    const filtersOn = team && activeCount > 0;

    // Options of the drawer. A saved salesperson who is no longer in the list is kept so the pill and the drawer stay correct.
    const personOptions = useMemo(() => {
        const list = people.map((p) => ({ value: p.id, label: p.name }));
        if (person && !list.some((o) => o.value === person)) list.push({ value: person, label: personName });
        return list;
    }, [people, person, personName]);

    const clearDate = () => { setDFrom(""); setDTo(""); };
    const clearAll = () => { setDFrom(""); setDTo(""); setPerson(""); setFilter("all"); setDateOpen(false); };
    const onDateChange = ({ from: f, to: t }) => {
        if (!dateActive && (f || t) && filter === "all") setFilter("completed");
        setDFrom(f); setDTo(t);
    };

    // On a computer the calendar floats under the Date pill (no layout shift); on a phone it opens in the bottom drawer.
    const toggleDate = () => {
        if (!dateOpen) {
            const r = dateWrapRef.current?.getBoundingClientRect();
            setAlignRight(!!r && r.left + 304 > window.innerWidth - 8);
        }
        setDateOpen((o) => !o);
    };
    useEffect(() => {
        if (!dateOpen || isPhone) return undefined;
        const away = (e) => { if (!dateWrapRef.current?.contains(e.target)) setDateOpen(false); };
        const key = (e) => { if (e.key === "Escape") setDateOpen(false); };
        document.addEventListener("mousedown", away);
        document.addEventListener("touchstart", away, { passive: true });
        document.addEventListener("keydown", key);
        return () => {
            document.removeEventListener("mousedown", away);
            document.removeEventListener("touchstart", away);
            document.removeEventListener("keydown", key);
        };
    }, [dateOpen, isPhone]);

    // const exCancelled = filter === "all" && amount != null && amounts?.cancelled > 0
    //     ? Math.round((amount - amounts.cancelled) * 100) / 100 : null;

    const label = filter === "all" ? "" : LABEL[filter].toLowerCase();
    const emptyTitle = q ? "No orders match your search" : filtersOn ? "No orders match these filters" : filter === "all" ? "No orders yet" : `No ${label} orders`;
    const emptyText = q ? "Try a different customer, order number, PO number or GST number."
        : filtersOn ? "Try changing or clearing the filters."
            : filter !== "all" ? "Orders will show up here as they move through this step."
                : team ? "Orders your salespeople punch will appear here the moment they are placed."
                    : "When a customer gives you an order, punch it here so your team can process it.";

    const inPending = filter === "pending" || OPEN_STAGES.includes(filter);
    const tile = (v, size, state, onClick, extra) => (
        <Tile key={v} v={v} size={size} label={LABEL[v] || "All"} state={state}
            count={counts[v] ?? 0} amount={amounts ? money(amounts[v]) : "–"} onClick={onClick} extra={extra} />
    );

    return (
        <div className="ob st-listpage" ref={rootRef}>
            <div className="ob-ph">
                <div><h1>{title}</h1><p>{subtitle}</p></div>
                {action}
            </div>

            <label className="st-srch st-srch-l" style={{ marginTop: 14 }}>
                <Search size={16} aria-hidden="true" />
                <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search by customer, order no., PO number or GST number" aria-label="Search orders" />
                {qInput && <button type="button" aria-label="Clear search" onClick={() => setQInput("")}><X size={14} /></button>}
            </label>

            {team && (
                <div className="obf">
                    <div className="obf-bar">
                        <FilterPill wrapRef={dateWrapRef} icon={CalendarDays} label={dateActive ? dateLabel(from, to) : "Date"} active={dateActive} open={dateOpen}
                            ariaLabel="Filter by date" clearLabel="Clear date filter" onOpen={toggleDate} onClear={clearDate}>
                            {!isPhone && (
                                <Presence show={dateOpen} variant="pop" ms={170} className={alignRight ? "right" : ""}>
                                    <DatePanel value={{ from, to }} today={today} onChange={onDateChange} onClear={clearDate} onDone={() => setDateOpen(false)} />
                                </Presence>
                            )}
                        </FilterPill>

                        <FilterSelect value={person} onChange={setPerson} options={personOptions} allLabel="All salespeople" icon={User}
                            title="Filter by salesperson" ariaLabel="Filter by salesperson" clearLabel="Clear salesperson filter" />

                        {filter !== "all" && (
                            <div className="obf-pill on static obf-in">
                                <span className="obf-pill-b">Status: {LABEL[filter]}</span>
                                <button type="button" className="obf-pill-x" aria-label="Clear status filter" onClick={() => setFilter("all")}><X size={13} aria-hidden="true" /></button>
                            </div>
                        )}

                        {activeCount > 0 && <button type="button" className="st-lnk obf-clearall obf-in" onClick={clearAll}>Clear all</button>}
                    </div>

                    {isPhone && dateOpen && (
                        <Drawer title="Filter by date" onClose={() => setDateOpen(false)}>
                            {({ close }) => <DatePanel embedded value={{ from, to }} today={today} onChange={onDateChange} onClear={clearDate} onDone={close} />}
                        </Drawer>
                    )}
                </div>
            )}

            <div className={`obfu-tiles${loading ? " busy" : ""}`} role="group" aria-label="Filter orders">
                <div className="obfu-big-row">
                    {tile("completed", "big", String(filter === "completed"), () => setFilter("completed"))}
                    {tile("pending", "big", filter === "pending" ? "true" : inPending ? "mixed" : "false",
                        () => setFilter(filter === "pending" ? "all" : "pending"))}
                </div>

                <div className={`obfu-sub${inPending ? " on" : ""}`} role="group" aria-label="Pending orders by stage">
                    {OPEN_STAGES.map((k) => tile(k, "mid", String(filter === k), () => setFilter(filter === k ? "pending" : k)))}
                </div>

                <div className="obfu-small-row">
                    {tile("cancelled", "sm", String(filter === "cancelled"), () => setFilter("cancelled"))}
                    {tile("all", "sm", String(filter === "all"), () => setFilter("all"))}
                </div>
            </div>

            {!loading && !error && (
                <div className="obfu-note">
                    <span>{n1(total)}</span>
                    {amount != null && total > 0 && <span className="obfu-total">Total value<b>{inr(amount)}</b></span>}
                </div>
            )}
            {dateActive && (
                <div className="obfu-hint">
                    Completed and cancelled orders count on the day they were completed or cancelled.
                    Pending orders show their latest stage and carry forward until completed.
                </div>
            )}

            {loading && items.length === 0 ? (
                <div className="ob-list">{[0, 1, 2, 3].map((i) => <div key={i} className="st-sk tall" />)}</div>
            ) : items.length > 0 ? (
                <ul className={`ob-list fx${loading ? " busy" : ""}`} aria-busy={loading}>{items.map((o) => <Row key={o.id} o={o} base={base} team={team} onOpen={rememberScroll} />)}</ul>
            ) : !loading && !error && (
                <div className="st-empty-card obf-fade" style={{ marginTop: 10 }}>
                    <Inbox size={22} /><b>{emptyTitle}</b>{emptyText}
                    {filtersOn && !q && <button type="button" className="st-btn" onClick={clearAll}>Clear all filters</button>}
                </div>
            )}

            {loadingMore && <p className="st-more" aria-live="polite"><Loader2 size={16} className="st-spin" />Loading more…</p>}
            {!loading && error && <div className="st-empty-card"><b>{error}</b><button type="button" className="st-btn" onClick={() => load(0, false)}>Try again</button></div>}
            {hasMore && !loading && <div ref={sentinelRef} style={{ height: 4 }} />}
        </div>
    );
}