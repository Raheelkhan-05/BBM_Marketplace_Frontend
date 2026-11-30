// src/components/home/CategoryMegaBar.jsx
//
// Desktop (lg+) category navigation. Mobile keeps CategoryRail + CategorySheet.
//
//   [☰ All categories] | All  Cat1  Cat2  Cat3 ...  (scrolls, arrows + fades)      [sub pill ×] Clear | scope note
//
// Hover (with intent delay) or click a category -> a full-width two-pane panel:
//   left  = categories        right = subcategories of the one you point at
// Clicking "All categories" pins the panel open (it also focuses the search box on long lists).
//
// onSelect(category, subcategory):
//   onSelect(null, null) -> everything   onSelect(cat, null) -> whole category   onSelect(cat, sub) -> subcategory
//
// scope (optional): { shopSlug, brandName, kind: "shop" | "brand", name, onClear }
//
// NOTE: the header has backdrop-filter, which makes `position: fixed` children relative to the header,
// so the dimmed backdrop is an absolutely positioned full-height layer instead of fixed.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, LayoutGrid, ListFilter, Search, X } from "lucide-react";
import { shortLabel } from "../../hooks/useCategories.js";

const C = {
    ink: "#17202E", sub: "#3F4A57", muted: "#5B6575", accent: "#0765CD", activeBg: "#EAF2FD",
    notice: "#C9DDF7", hair: "rgba(20,27,34,0.09)", hairSoft: "rgba(20,27,34,0.06)",
};
const EASE = [0.16, 1, 0.3, 1];
const SEARCH_MIN_NODES = 15;
const HOVER_OPEN_MS = 140;
const HOVER_CLOSE_MS = 200;
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-[#0765CD]/50";

export default function CategoryMegaBar({
    categories = [], loading = false, error = null, onRetry,
    activeCategory = null, activeSubcategory = null, onSelect, scope = null,
}) {
    const wrapRef = useRef(null);
    const scrollerRef = useRef(null);
    const searchRef = useRef(null);
    const itemRefs = useRef({});
    const openTimer = useRef(null);
    const closeTimer = useRef(null);
    const pinnedRef = useRef(false); // opened by click -> stays open until outside click / Esc / pick

    const [open, setOpen] = useState(false);
    const [focusId, setFocusId] = useState(null);
    const [term, setTerm] = useState("");
    const [canL, setCanL] = useState(false);
    const [canR, setCanR] = useState(false);

    const activeId = activeCategory?.id ?? null;
    const activeSubId = activeSubcategory?.id ?? null;

    const nodeCount = useMemo(
        () => categories.reduce((n, c) => n + 1 + (c.subcategories || []).length, 0),
        [categories]
    );
    const showSearch = nodeCount >= SEARCH_MIN_NODES;

    const clearTimers = () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current); };
    useEffect(() => clearTimers, []);

    const close = useCallback(() => {
        clearTimeout(openTimer.current);
        clearTimeout(closeTimer.current);
        pinnedRef.current = false;
        setOpen(false);
        setTerm("");
    }, []);

    const pick = (cat, sub) => {
        onSelect?.(cat, sub);
        close();
    };

    // Hover on a bar item: open after a short delay (instantly switch if already open).
    const hoverItem = (e, id) => {
        if (e.pointerType && e.pointerType !== "mouse") return;
        clearTimeout(closeTimer.current);
        clearTimeout(openTimer.current);
        if (open) { setFocusId(id); return; }
        openTimer.current = setTimeout(() => {
            pinnedRef.current = false;
            setFocusId(id);
            setOpen(true);
        }, HOVER_OPEN_MS);
    };

    const leaveWrap = () => {
        clearTimeout(openTimer.current);
        if (pinnedRef.current) return;
        clearTimeout(closeTimer.current);
        closeTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
    };
    const enterWrap = () => clearTimeout(closeTimer.current);

    const toggleAll = () => {
        clearTimers();
        if (open && pinnedRef.current) { close(); return; }
        pinnedRef.current = true;
        setFocusId(activeId ?? categories[0]?.id ?? null);
        setOpen(true);
    };

    // Esc + outside click.
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === "Escape") close(); };
        const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) close(); };
        document.addEventListener("keydown", onKey);
        document.addEventListener("pointerdown", onDown);
        return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("pointerdown", onDown);
        };
    }, [open, close]);

    useEffect(() => {
        if (open && pinnedRef.current && showSearch) {
            const t = setTimeout(() => searchRef.current?.focus(), 30);
            return () => clearTimeout(t);
        }
        return undefined;
    }, [open, showSearch]);

    // Arrows + fades follow the scroller.
    const updateArrows = useCallback(() => {
        const el = scrollerRef.current;
        if (!el) return;
        setCanL(el.scrollLeft > 2);
        setCanR(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    }, []);
    useEffect(() => {
        updateArrows();
        const el = scrollerRef.current;
        if (!el || typeof ResizeObserver === "undefined") return undefined;
        const ro = new ResizeObserver(updateArrows);
        ro.observe(el);
        return () => ro.disconnect();
    }, [categories, loading, updateArrows]);

    const scrollByDir = (dir) => {
        const el = scrollerRef.current;
        if (el) el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: "smooth" });
    };

    // Keep the active category visible in the bar.
    useEffect(() => {
        const sc = scrollerRef.current;
        const el = itemRefs.current[activeId ?? "all"];
        if (!sc || !el) return;
        const left = el.offsetLeft;
        const right = left + el.offsetWidth;
        if (left < sc.scrollLeft + 40 || right > sc.scrollLeft + sc.clientWidth - 40) {
            sc.scrollTo({ left: Math.max(0, left - 48), behavior: "smooth" });
        }
    }, [activeId, categories.length]);

    // Search results (flat list: matching categories and matching subcategories).
    const t = term.trim().toLowerCase();
    const results = useMemo(() => {
        if (!t) return null;
        const out = [];
        for (const c of categories) {
            if (c.name.toLowerCase().includes(t)) out.push({ cat: c, sub: null });
            for (const s of c.subcategories || []) {
                if (s.name.toLowerCase().includes(t)) out.push({ cat: c, sub: s });
            }
        }
        return out.slice(0, 60);
    }, [categories, t]);

    const focusCat = categories.find((c) => c.id === focusId) || categories.find((c) => c.id === activeId) || categories[0] || null;
    const focusSubs = focusCat?.subcategories || [];

    const noneActive = !activeId;
    const hasScope = !!scope;

    return (
        <div
            ref={wrapRef}
            className="relative hidden border-t lg:block"
            style={{ borderColor: C.hairSoft }}
            onMouseEnter={enterWrap}
            onMouseLeave={leaveWrap}
        >
            <div className="flex h-11 items-center gap-2 px-6">
                {/* All categories trigger */}
                <button
                    type="button"
                    onClick={toggleAll}
                    aria-haspopup="true"
                    aria-expanded={open}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-extrabold tracking-wide transition active:scale-[0.98] ${FOCUS}`}
                    style={{
                        borderColor: open ? C.accent : C.hair,
                        background: open ? C.activeBg : "#fff",
                        color: open ? C.accent : C.ink,
                    }}
                >
                    <LayoutGrid className="h-3.5 w-3.5" strokeWidth={2.4} />
                    All categories
                </button>

                <span aria-hidden className="h-5 w-px shrink-0" style={{ background: C.hair }} />

                {/* Top-level categories */}
                <div className="relative min-w-0 flex-1">
                    {canL && (
                        <>
                            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-[1] w-10 bg-gradient-to-r from-white to-transparent" />
                            <button
                                type="button"
                                onClick={() => scrollByDir(-1)}
                                aria-label="Scroll categories left"
                                className={`absolute left-0 top-1/2 z-[2] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border bg-white shadow-sm transition hover:bg-black/[0.04] ${FOCUS}`}
                                style={{ borderColor: C.hair }}
                            >
                                <ChevronLeft className="h-4 w-4" style={{ color: C.ink }} strokeWidth={2.4} />
                            </button>
                        </>
                    )}
                    {canR && (
                        <>
                            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-[1] w-10 bg-gradient-to-l from-white to-transparent" />
                            <button
                                type="button"
                                onClick={() => scrollByDir(1)}
                                aria-label="Scroll categories right"
                                className={`absolute right-0 top-1/2 z-[2] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border bg-white shadow-sm transition hover:bg-black/[0.04] ${FOCUS}`}
                                style={{ borderColor: C.hair }}
                            >
                                <ChevronRight className="h-4 w-4" style={{ color: C.ink }} strokeWidth={2.4} />
                            </button>
                        </>
                    )}

                    <div
                        ref={scrollerRef}
                        onScroll={updateArrows}
                        role="menubar"
                        aria-label="Categories"
                        className="relative flex h-11 items-stretch gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                        {loading ? (
                            Array.from({ length: 7 }).map((_, i) => (
                                <span key={i} className="flex items-center px-3">
                                    <span className="h-3 w-20 animate-pulse rounded-full motion-reduce:animate-none" style={{ background: C.hairSoft }} />
                                </span>
                            ))
                        ) : error ? (
                            <span className="flex items-center gap-2 px-2 text-[12.5px] font-semibold" style={{ color: C.muted }}>
                                Couldn't load categories.
                                <button type="button" onClick={onRetry} className="font-extrabold underline-offset-2 hover:underline" style={{ color: C.accent }}>
                                    Try again
                                </button>
                            </span>
                        ) : (
                            <>
                                <BarItem
                                    refCb={(el) => { itemRefs.current.all = el; }}
                                    label="All"
                                    active={noneActive}
                                    onClick={() => pick(null, null)}
                                    onHover={() => { clearTimeout(openTimer.current); if (open && !pinnedRef.current) close(); }}
                                />
                                {categories.map((cat) => (
                                    <BarItem
                                        key={cat.id}
                                        refCb={(el) => { itemRefs.current[cat.id] = el; }}
                                        label={shortLabel(cat.name)}
                                        title={cat.name}
                                        active={activeId === cat.id}
                                        expanded={open && focusId === cat.id}
                                        onClick={() => pick(cat, null)}
                                        onHover={(e) => hoverItem(e, cat.id)}
                                    />
                                ))}
                            </>
                        )}
                    </div>
                </div>

                {/* Right side: active sub pill / clear / scope note */}
                {(activeCategory || hasScope) && (
                    <div className="flex shrink-0 items-center gap-2">
                        {activeSubcategory && (
                            <button
                                type="button"
                                onClick={() => onSelect?.(activeCategory, null)}
                                aria-label={`Remove subcategory filter ${activeSubcategory.name}`}
                                className={`inline-flex max-w-[200px] items-center gap-1.5 rounded-full border py-1 pl-3 pr-1.5 text-[12px] font-bold tracking-wide transition hover:bg-[#DDEAFB] active:scale-[0.98] ${FOCUS}`}
                                style={{ background: C.activeBg, borderColor: C.notice, color: C.accent }}
                            >
                                <span className="truncate">{shortLabel(activeSubcategory.name)}</span>
                                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white">
                                    <X className="h-2.5 w-2.5" strokeWidth={3.2} />
                                </span>
                            </button>
                        )}
                        {activeCategory && (
                            <button
                                type="button"
                                onClick={() => onSelect?.(null, null)}
                                className={`text-[12px] font-extrabold tracking-wide underline-offset-2 hover:underline ${FOCUS} rounded`}
                                style={{ color: C.muted }}
                            >
                                Clear
                            </button>
                        )}
                        {hasScope && (
                            <span
                                className="inline-flex max-w-[280px] items-center gap-1.5 rounded-full border py-1 pl-2.5 pr-1 text-[11.5px] font-semibold tracking-wide"
                                style={{ background: C.activeBg, borderColor: C.notice, color: C.ink }}
                                title={`Categories shown are based on ${scope.name}`}
                            >
                                <ListFilter className="h-3 w-3 shrink-0" style={{ color: C.accent }} strokeWidth={2.4} />
                                <span className="truncate">{scope.name}</span>
                                <button
                                    type="button"
                                    onClick={scope.onClear}
                                    className={`shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold transition hover:bg-[#F4F8FE] ${FOCUS}`}
                                    style={{ color: C.accent }}
                                >
                                    Show all
                                </button>
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Dim the feed behind the panel (absolute, not fixed: see header note). */}
            <AnimatePresence>
                {open && (
                    <motion.div
                        key="veil"
                        aria-hidden
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.15 }}
                        onClick={close}
                        className="absolute inset-x-0 top-full z-10 h-screen bg-black/25"
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {open && !loading && !error && categories.length > 0 && (
                    <motion.div
                        key="panel"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16, ease: EASE }}
                        className="absolute inset-x-0 top-full z-20 border-t bg-white shadow-[0_24px_40px_-20px_rgba(8,34,43,0.35)]"
                        style={{ borderColor: C.hair }}
                    >
                        <div
                            className="mx-auto flex w-full max-w-[1500px] px-6"
                            style={{ height: "min(30rem, calc(100dvh - var(--bbm-header-h, 120px) - 24px))" }}
                        >
                            {/* LEFT: categories (or search box + list) */}
                            <div
                                data-lenis-prevent
                                className="w-[270px] shrink-0 overflow-y-auto overscroll-contain border-r py-3 pr-3 [scrollbar-width:thin]"
                                style={{ borderColor: C.hair }}
                            >
                                {showSearch && (
                                    <div className="sticky top-0 z-10 bg-white p-1 pb-2">
                                        <div className="relative">
                                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} strokeWidth={2.2} />
                                            <input
                                                ref={searchRef}
                                                value={term}
                                                onChange={(e) => setTerm(e.target.value)}
                                                placeholder="Find a category"
                                                aria-label="Find a category"
                                                autoComplete="off"
                                                className="h-9 w-full rounded-lg border bg-[#F6F8FA] pl-8 pr-8 text-[13px] font-semibold tracking-wide outline-none placeholder:text-[#8A94A0] focus:border-[#0765CD] focus:bg-white focus:ring-2 focus:ring-[#0765CD]/20"
                                                style={{ borderColor: C.hair, color: C.ink }}
                                            />
                                            {term && (
                                                <button type="button" onClick={() => setTerm("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full hover:bg-black/[0.06]">
                                                    <X className="h-3.5 w-3.5" style={{ color: C.muted }} strokeWidth={2.4} />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                                <ul className="flex flex-col gap-px">
                                    {categories.map((cat) => {
                                        const isFocus = focusCat?.id === cat.id && !results;
                                        const isActive = activeId === cat.id;
                                        return (
                                            <li key={cat.id}>
                                                <button
                                                    type="button"
                                                    onMouseEnter={() => { setFocusId(cat.id); if (term) setTerm(""); }}
                                                    onFocus={() => setFocusId(cat.id)}
                                                    onClick={() => pick(cat, null)}
                                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] leading-tight tracking-wide transition-colors duration-100 hover:bg-black/[0.04] ${FOCUS}`}
                                                    style={{
                                                        background: isFocus ? C.activeBg : undefined,
                                                        color: isFocus || isActive ? C.accent : C.ink,
                                                        fontWeight: isFocus || isActive ? 800 : 600,
                                                    }}
                                                >
                                                    <span className="min-w-0 flex-1 truncate">{shortLabel(cat.name)}</span>
                                                    {(cat.subcategories || []).length > 0 && (
                                                        <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" strokeWidth={2.4} />
                                                    )}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>

                            {/* RIGHT: subcategories or search results */}
                            <div data-lenis-prevent className="min-w-0 flex-1 overflow-y-auto overscroll-contain py-4 pl-7 [scrollbar-width:thin]">
                                {results ? (
                                    results.length === 0 ? (
                                        <p className="py-10 text-center text-[13px] font-semibold" style={{ color: C.muted }}>
                                            No category matches “{term.trim()}”.
                                        </p>
                                    ) : (
                                        <>
                                            <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.12em]" style={{ color: C.muted }}>
                                                {results.length} {results.length === 1 ? "result" : "results"}
                                            </p>
                                            <ul className="grid grid-cols-2 gap-x-6 gap-y-0.5 xl:grid-cols-3">
                                                {results.map(({ cat, sub }) => {
                                                    const isActive = sub ? activeId === cat.id && activeSubId === sub.id : activeId === cat.id && !activeSubId;
                                                    return (
                                                        <li key={`${cat.id}:${sub?.id || "c"}`}>
                                                            <button
                                                                type="button"
                                                                onClick={() => pick(cat, sub)}
                                                                className={`block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-black/[0.04] ${FOCUS}`}
                                                                style={{ background: isActive ? C.activeBg : undefined }}
                                                            >

                                                                <span className="block truncate text-[13px] leading-snug tracking-wide" style={{ color: isActive ? C.accent : C.ink, fontWeight: isActive ? 800 : 700 }}>
                                                                    <span aria-hidden className="shrink-0 pe-3" style={{ color: C.accent }}>•</span>
                                                                    {shortLabel((sub || cat).name)}
                                                                </span>
                                                                {sub && (
                                                                    <span className="block truncate text-[11px] font-medium tracking-wide" style={{ color: C.muted }}>
                                                                        in {shortLabel(cat.name)}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </>
                                    )
                                ) : focusCat ? (
                                    <>
                                        <div className="mb-3 flex items-center justify-between gap-3 border-b pb-3" style={{ borderColor: C.hairSoft }}>
                                            <h3 className="min-w-0 truncate text-[16px] font-extrabold tracking-wide" style={{ color: C.ink }} title={focusCat.name}>
                                                {focusCat.name}
                                            </h3>
                                            <button
                                                type="button"
                                                onClick={() => pick(focusCat, null)}
                                                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-extrabold tracking-wide text-white transition active:scale-[0.98] ${FOCUS}`}
                                                style={{ background: C.accent }}
                                            >
                                                View all <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.8} />
                                            </button>
                                        </div>
                                        {focusSubs.length === 0 ? (
                                            <p className="py-6 text-[13px] font-semibold" style={{ color: C.muted }}>
                                                No subcategories here. Use “View all” to see every product in this category.
                                            </p>
                                        ) : (
                                            <ul className="grid grid-cols-3 gap-x-6 gap-y-0.5 xl:grid-cols-4">
                                                {focusSubs.map((sub) => {
                                                    const isActive = activeId === focusCat.id && activeSubId === sub.id;
                                                    return (
                                                        <li key={sub.id}>
                                                            <button
                                                                type="button"
                                                                onClick={() => pick(focusCat, sub)}
                                                                aria-current={isActive ? "true" : undefined}
                                                                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-snug tracking-wide transition-colors hover:bg-black/[0.04] hover:text-[#0765CD] ${FOCUS}`}
                                                                style={{ background: isActive ? C.activeBg : undefined, color: isActive ? C.accent : C.sub, fontWeight: isActive ? 800 : 600 }}
                                                                title={sub.name}
                                                            >
                                                                <span aria-hidden className="shrink-0" style={{ color: C.accent }}>•</span>
                                                                <span className="min-w-0 flex-1 truncate">{shortLabel(sub.name)}</span>
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

function BarItem({ label, title, active, expanded = false, onClick, onHover, refCb }) {
    return (
        <button
            ref={refCb}
            type="button"
            role="menuitem"
            onClick={onClick}
            onPointerEnter={onHover}
            aria-current={active ? "true" : undefined}
            aria-expanded={expanded || undefined}
            title={title || undefined}
            className={`relative shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] tracking-wide transition-colors duration-100 hover:bg-black/[0.04] ${FOCUS}`}
            style={{ color: active || expanded ? C.accent : C.sub, fontWeight: active ? 800 : 600 }}
        >
            {label}
            <span
                aria-hidden
                className="absolute inset-x-3 bottom-0 h-[3px] rounded-t-full transition-opacity duration-150"
                style={{ background: C.accent, opacity: active ? 1 : 0 }}
            />
        </button>
    );
}