// src/components/orderBook/OrderBookFilterUi.jsx
// Custom filter UI for the Order Book list (no native select / date inputs):
//   FilterPill     compact pill (value shown inside, small ✕ to clear it)
//   Drawer         bottom drawer, PHONES ONLY (grab handle, close button, tap outside / Esc / swipe down to close)
//   FilterSelect   pill + custom dropdown under the pill on desktop, bottom drawer on phones (search appears for long lists)
//   DatePanel      compact calendar: tap a day = single date, tap a second day = range. Presets, month + year picker.
//   Presence       smooth mount / unmount for floating panels
//   helpers        ymd, daysAgo, monthStart, niceDay, dateLabel, useMedia
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useSheetBehavior } from "../../hooks/useSalesSheet.js";

/* ------------------------------ helpers ------------------------------ */
const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return { y, m: m - 1, d }; };
export const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
export const monthStart = () => { const d = new Date(); d.setDate(1); return ymd(d); };

// "12 Dec 2026" (used for screen readers)
export const niceDay = (s) => {
    const { y, m, d } = parseYmd(s);
    return new Date(y, m, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
// Short label for the pill: the year is left out for the current year.
const shortDay = (s) => {
    const { y, m, d } = parseYmd(s);
    return new Date(y, m, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(y === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
export function dateLabel(from, to) {
    if (from && to) return from === to ? shortDay(from) : `${shortDay(from)} – ${shortDay(to)}`;
    if (from) return `From ${shortDay(from)}`;
    if (to) return `Until ${shortDay(to)}`;
    return "";
}

export function useMedia(query) {
    const get = () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
    const [match, setMatch] = useState(get);
    useEffect(() => {
        if (!window.matchMedia) return undefined;
        const mq = window.matchMedia(query);
        const on = () => setMatch(mq.matches);
        on();
        mq.addEventListener?.("change", on);
        return () => mq.removeEventListener?.("change", on);
    }, [query]);
    return match;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["S", "M", "T", "W", "T", "F", "S"];

/* ------------------------------ Presence (smooth mount / unmount) ------------------------------ */
// variant: "pop" (floating panel) | "fade". Keeps the last content on screen while it animates out.
export function Presence({ show, variant = "fade", ms = 180, className = "", style, children }) {
    const [mounted, setMounted] = useState(show);
    const [vis, setVis] = useState(false);
    const last = useRef(children);
    if (show) last.current = children;

    useEffect(() => {
        if (show) {
            setMounted(true);
            let r2 = 0;
            const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setVis(true)); });
            return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
        }
        setVis(false);
        const t = setTimeout(() => setMounted(false), ms);
        return () => clearTimeout(t);
    }, [show, ms]);

    if (!show && !mounted) return null;
    return (
        <div className={`obf-pres ${variant}${vis ? " in" : ""}${className ? ` ${className}` : ""}`} style={{ "--ms": `${ms}ms`, ...style }}>
            {last.current}
        </div>
    );
}

/* ------------------------------ FilterPill ------------------------------ */
// Compact pill. The value is shown inside it. When a filter is active a small ✕ clears just that filter.
// children: anything that floats next to the pill (the date popover, the dropdown).
export function FilterPill({ icon: Icon, label, active, open, onOpen, onClear, clearLabel, ariaLabel, haspopup = "dialog", wrapRef, onKeyDown, children }) {
    return (
        <div className="obf-pillw" ref={wrapRef} onKeyDown={onKeyDown}>
            <div className={`obf-pill${active ? " on" : ""}${open ? " open" : ""}`}>
                <button type="button" className="obf-pill-b" aria-label={ariaLabel} aria-haspopup={haspopup} aria-expanded={!!open} onClick={onOpen}>
                    {Icon && <Icon size={14} aria-hidden="true" />}
                    <span className="obf-btn-t">{label}</span>
                    {!active && <ChevronDown size={14} className="obf-chev" aria-hidden="true" />}
                </button>
                {active && (
                    <button type="button" className="obf-pill-x" aria-label={clearLabel} onClick={onClear}><X size={13} aria-hidden="true" /></button>
                )}
            </div>
            {children}
        </div>
    );
}

/* ------------------------------ Drawer (bottom sheet, phones) ------------------------------ */
// children can be a function: ({ close }) => ...  (close slides the drawer away first, then calls onClose)
export function Drawer({ title, subtitle, onClose, children }) {
    const [shown, setShown] = useState(false);
    const closingRef = useRef(false);
    const timer = useRef(0);
    const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
    const panelRef = useRef(null);
    const drag = useRef(null);

    useEffect(() => {
        let r2 = 0;
        const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setShown(true)); });
        return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); clearTimeout(timer.current); };
    }, []);

    const close = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        setShown(false);
        timer.current = setTimeout(() => onCloseRef.current?.(), 260);
    }, []);
    useSheetBehavior(close);

    // swipe the top part (handle + title) down to close
    const onTS = (e) => {
        drag.current = { y: e.touches[0].clientY, dy: 0 };
        if (panelRef.current) panelRef.current.style.transition = "none";
    };
    const onTM = (e) => {
        const d = drag.current;
        if (!d || !panelRef.current) return;
        d.dy = Math.max(0, e.touches[0].clientY - d.y);
        panelRef.current.style.transform = `translateY(${d.dy}px)`;
    };
    const onTE = () => {
        const d = drag.current; drag.current = null;
        const p = panelRef.current;
        if (!p) return;
        p.style.transition = "";
        p.style.transform = "";
        if (d && d.dy > 90) close();
    };

    return createPortal(
        <div className={`st-ov obf-ov${shown ? " in" : ""}`} data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className="st-sheet obf-dr" ref={panelRef} role="dialog" aria-modal="true" aria-label={title}>
                <div className="obf-dr-top" onTouchStart={onTS} onTouchMove={onTM} onTouchEnd={onTE} onTouchCancel={onTE}>
                    <span className="obf-grab" aria-hidden="true" />
                    <div className="st-sh-h obf-dr-h">
                        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
                        <button type="button" className="st-ib" aria-label="Close" onClick={close}><X size={18} /></button>
                    </div>
                </div>
                <div className="st-sh-b" data-lenis-prevent>{typeof children === "function" ? children({ close }) : children}</div>
            </div>
        </div>,
        document.body,
    );
}

/* ------------------------------ FilterSelect ------------------------------ */
// Phone: the pill opens a bottom drawer with the list. Desktop: the pill opens a dropdown right under it.
// options: [{ value, label }]. A first "all" row (value "") is added with allLabel.
function DrawerOptions({ options, value, allLabel, onPick }) {
    const [query, setQuery] = useState("");
    const all = useMemo(() => [{ value: "", label: allLabel }, ...options], [options, allLabel]);
    const searchable = options.length > 7;
    const shown = useMemo(() => {
        const t = query.trim().toLowerCase();
        return t ? all.filter((o) => o.value !== "" && o.label.toLowerCase().includes(t)) : all;
    }, [all, query]);

    return (
        <>
            {searchable && (
                <label className="st-srch obf-dr-s">
                    <Search size={16} aria-hidden="true" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search the list" autoComplete="off" />
                    {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
                </label>
            )}
            <ul className="obf-opts" role="listbox">
                {shown.map((o) => {
                    const sel = o.value === value;
                    return (
                        <li key={o.value || "__all"} role="presentation">
                            <button type="button" role="option" aria-selected={sel} className={`obf-opt${sel ? " sel" : ""}`} onClick={() => onPick(o.value)}>
                                <span className="obf-opt-t">{o.label}</span>
                                {sel && <Check size={18} className="obf-opt-c" aria-hidden="true" />}
                            </button>
                        </li>
                    );
                })}
                {shown.length === 0 && <li className="obf-opt-none">No match</li>}
            </ul>
        </>
    );
}

export function FilterSelect({ value, onChange, options, allLabel, icon, title, ariaLabel, clearLabel }) {
    const isPhone = useMedia("(max-width: 640px)");
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [query, setQuery] = useState("");
    const [alignRight, setAlignRight] = useState(false);
    const wrapRef = useRef(null);
    const listRef = useRef(null);
    const searchRef = useRef(null);

    const all = useMemo(() => [{ value: "", label: allLabel }, ...options], [options, allLabel]);
    const searchable = options.length > 7;
    const shown = useMemo(() => {
        const t = query.trim().toLowerCase();
        return t ? all.filter((o) => o.value !== "" && o.label.toLowerCase().includes(t)) : all;
    }, [all, query]);
    const current = options.find((o) => o.value === value);

    const focusPill = () => wrapRef.current?.querySelector(".obf-pill-b")?.focus();
    const openList = () => {
        const r = wrapRef.current?.getBoundingClientRect();
        setAlignRight(!!r && r.left + 250 > window.innerWidth - 8);
        setQuery("");
        setActive(Math.max(0, all.findIndex((o) => o.value === value)));
        setOpen(true);
    };
    const closeMenu = (refocus) => { setOpen(false); if (refocus) focusPill(); };
    const pick = (v) => { onChange(v); closeMenu(true); };

    // desktop dropdown: a click / tap outside closes it
    useEffect(() => {
        if (!open || isPhone) return undefined;
        const away = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
        document.addEventListener("mousedown", away);
        document.addEventListener("touchstart", away, { passive: true });
        return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); };
    }, [open, isPhone]);

    // the search box gets the focus when the dropdown opens
    useEffect(() => {
        if (open && !isPhone && searchable) searchRef.current?.focus();
    }, [open, isPhone, searchable]);

    // keep the highlighted row visible inside the list
    useEffect(() => {
        const list = listRef.current;
        const el = list?.children[active];
        if (!open || isPhone || !list || !el) return;
        const top = el.offsetTop, bottom = top + el.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }, [active, open, isPhone, shown.length]);

    const onKey = (e) => {
        if (isPhone) return;
        const onPill = !!e.target.closest?.(".obf-pill-b");
        if (!open) {
            if (onPill && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); openList(); }
            return;
        }
        const last = shown.length - 1;
        if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
        else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(last, i + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
        else if (e.key === "Home" && !searchable) { e.preventDefault(); setActive(0); }
        else if (e.key === "End" && !searchable) { e.preventDefault(); setActive(Math.max(0, last)); }
        else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) pick(shown[active].value); }
        else if (e.key === "Tab") setOpen(false);
    };

    return (
        <>
            <FilterPill wrapRef={wrapRef} icon={icon} label={current?.label || allLabel} active={!!value} open={open} haspopup={isPhone ? "dialog" : "listbox"}
                ariaLabel={ariaLabel} clearLabel={clearLabel || "Clear filter"} onKeyDown={onKey}
                onOpen={() => (open ? closeMenu(false) : openList())} onClear={() => onChange("")}>
                {!isPhone && (
                    <Presence show={open} variant="pop" ms={170} className={alignRight ? "right" : ""}>
                        <div className="obf-menu">
                            {searchable && (
                                <label className="obf-menu-s">
                                    <Search size={14} aria-hidden="true" />
                                    <input ref={searchRef} value={query} placeholder="Search" aria-label="Search the list" autoComplete="off"
                                        onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
                                </label>
                            )}
                            <ul className="obf-menu-l" role="listbox" aria-label={ariaLabel} ref={listRef} data-lenis-prevent>
                                {shown.map((o, i) => (
                                    <li key={o.value || "__all"} role="option" aria-selected={o.value === value}
                                        className={`${i === active ? "obfu-act" : ""}${o.value === value ? " sel" : ""}`}
                                        onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.value)}>
                                        <span>{o.label}</span>
                                        {o.value === value && <Check size={15} aria-hidden="true" />}
                                    </li>
                                ))}
                                {shown.length === 0 && <li className="none" aria-disabled="true">No match</li>}
                            </ul>
                        </div>
                    </Presence>
                )}
            </FilterPill>

            {isPhone && open && (
                <Drawer title={title} onClose={() => setOpen(false)}>
                    {({ close }) => <DrawerOptions options={options} value={value} allLabel={allLabel} onPick={(v) => { onChange(v); close(); }} />}
                </Drawer>
            )}
        </>
    );
}

/* ------------------------------ DatePanel (compact calendar) ------------------------------ */
// value: { from, to } as "YYYY-MM-DD" ("" when empty). A single date has from === to.
// Tap a day = that single day. Then tap a second day = the range between them (tap the same day again to keep it single).
// onChange({ from, to }). today: "YYYY-MM-DD" (later days can't be picked). embedded: inside a drawer (no border, bigger cells).
export function DatePanel({ value, today, onChange, onClear, onDone, embedded = false }) {
    const { from, to } = value;
    const t = parseYmd(today);
    const [view, setView] = useState(() => { const p = parseYmd(from || today); return { y: p.y, m: p.m }; });
    const [dir, setDir] = useState("fwd");
    const [pane, setPane] = useState("days");          // "days" | "months"
    const [yearView, setYearView] = useState(view.y);
    const [hover, setHover] = useState("");
    const [anchor, setAnchor] = useState(false);       // true while the second day of a range is awaited

    // a preset (or anything outside the calendar) moves the calendar to the chosen month
    const lastFrom = useRef(from);
    useEffect(() => {
        if (!from) setAnchor(false);
        if (from && from !== lastFrom.current) {
            const p = parseYmd(from);
            if (p.y !== view.y || p.m !== view.m) {
                setDir(p.y * 12 + p.m > view.y * 12 + view.m ? "fwd" : "back");
                setView({ y: p.y, m: p.m });
            }
        }
        lastFrom.current = from;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from]);

    const canNext = view.y * 12 + view.m < t.y * 12 + t.m;
    const go = (delta) => {
        setDir(delta > 0 ? "fwd" : "back");
        const d = new Date(view.y, view.m + delta, 1);
        setView({ y: d.getFullYear(), m: d.getMonth() });
    };
    const prev = () => { if (pane === "months") { setDir("back"); setYearView((y) => y - 1); } else go(-1); };
    const next = () => {
        if (pane === "months") { if (yearView < t.y) { setDir("fwd"); setYearView((y) => y + 1); } } else if (canNext) go(1);
    };
    const nextOff = pane === "months" ? yearView >= t.y : !canNext;

    const pick = (d) => {
        if (anchor && from) {
            onChange(d < from ? { from: d, to: from } : { from, to: d });
            setAnchor(false);
        } else {
            onChange({ from: d, to: d });
            setAnchor(true);
        }
    };

    const preset = (kind) => {
        setAnchor(false);
        if (kind === "today") onChange({ from: today, to: today });
        else if (kind === "yesterday") { const y = daysAgo(1); onChange({ from: y, to: y }); }
        else if (kind === "7") onChange({ from: daysAgo(6), to: today });
        else if (kind === "30") onChange({ from: daysAgo(29), to: today });
        else onChange({ from: monthStart(), to: today });
    };

    // the days of the month shown (always 42 cells, so the panel never changes height)
    const first = new Date(view.y, view.m, 1).getDay();
    const count = new Date(view.y, view.m + 1, 0).getDate();
    const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
    while (cells.length < 42) cells.push(null);

    const previewEnd = anchor && from && hover && hover > from ? hover : "";
    const end = previewEnd || to;
    const showBand = !!from && !!end && end !== from;

    const hint = anchor ? "Tap an end day, or Done" : from ? dateLabel(from, to) : "Tap a day";

    return (
        <div className={`obf-panel${embedded ? " emb" : ""}`} role="group" aria-label="Filter by date">
            <div className="obf-presets">
                <button type="button" onClick={() => preset("today")}>Today</button>
                <button type="button" onClick={() => preset("yesterday")}>Yesterday</button>
                <button type="button" onClick={() => preset("7")}>Last 7 days</button>
                <button type="button" onClick={() => preset("30")}>Last 30 days</button>
                <button type="button" onClick={() => preset("month")}>This month</button>
            </div>

            <div className="obf-cal-h">
                <button type="button" className="obf-cal-n" aria-label={pane === "months" ? "Previous year" : "Previous month"} onClick={prev}><ChevronLeft size={17} /></button>
                <button type="button" className="obf-cal-t" aria-expanded={pane === "months"}
                    onClick={() => { setYearView(view.y); setDir("fwd"); setPane((p) => (p === "days" ? "months" : "days")); }}>
                    {pane === "months" ? yearView : `${MONTHS[view.m]} ${view.y}`}
                    <ChevronDown size={13} className="obf-chev" aria-hidden="true" />
                </button>
                <button type="button" className="obf-cal-n" aria-label={pane === "months" ? "Next year" : "Next month"} disabled={nextOff} onClick={next}><ChevronRight size={17} /></button>
            </div>

            <div className="obf-cal-body">
                {pane === "days" ? (
                    <div key={`d-${view.y}-${view.m}`} className={`obf-anim ${dir === "back" ? "bk" : "fwd"}`}>
                        <div className="obf-dow" aria-hidden="true">{DOW.map((d, i) => <span key={i}>{d}</span>)}</div>
                        <div className="obf-days" onMouseLeave={() => setHover("")}>
                            {cells.map((d, i) => {
                                if (d == null) return <span key={`b${i}`} className="obf-day blank" />;
                                const s = ymdOf(view.y, view.m, d);
                                const isSel = s === from || s === to;
                                const cls = [
                                    "obf-day",
                                    isSel ? "sel" : "",
                                    showBand && s > from && s < end ? "mid" : "",
                                    showBand && s === from ? "bs" : "",
                                    showBand && s === end ? "be" : "",
                                    previewEnd && s === previewEnd ? "pv" : "",
                                    s === today ? "today" : "",
                                ].filter(Boolean).join(" ");
                                return (
                                    <button key={s} type="button" className={cls} disabled={s > today} aria-pressed={isSel} aria-label={niceDay(s)}
                                        onMouseEnter={() => setHover(s)} onClick={() => pick(s)}>{d}</button>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <div key={`m-${yearView}`} className={`obf-anim ${dir}`}>
                        <div className="obf-months">
                            {MONTHS.map((name, i) => {
                                const future = yearView * 12 + i > t.y * 12 + t.m;
                                const cur = yearView === view.y && i === view.m;
                                return (
                                    <button key={name} type="button" className={cur ? "cur" : ""} disabled={future}
                                        onClick={() => { setDir(yearView * 12 + i >= view.y * 12 + view.m ? "fwd" : "back"); setView({ y: yearView, m: i }); setPane("days"); }}>
                                        {name.slice(0, 3)}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )
                }
            </div >

            <div className="obf-pf">
                <span className="obf-sum" aria-live="polite">{hint}</span>
                <button type="button" className="st-btn" disabled={!from && !to} onClick={() => { setAnchor(false); onClear(); }}>Clear</button>
                <button type="button" className="st-btn pri" onClick={onDone}>Done</button>
            </div>
        </div >
    );
}