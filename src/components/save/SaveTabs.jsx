// src/components/save/SaveTabs.jsx
// Buyer section navigation (same markup/classes as GrowTabs, styled by grow-modules.css).
// 8 tabs = two even rows of 4 on phones, one row of 8 on desktop.
// Also publishes its live height as --bbm-tabs-h so the feed's sticky toolbar can sit just below it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useHomeFilters } from "../../context/HomeFiltersContext.jsx";
import { LayoutGrid, Pin, Megaphone, Receipt, ShoppingCart, MessageSquare, Truck, HandCoins, Compass, ChevronDown, X } from "lucide-react";
import useSaveBadges from "./useSaveBadges.js";
import "../growSeller/grow-modules.css";

// `exact`: only highlight on the exact path (Home lives at /buy, the parent of every other tab).
export const SAVE_TABS = [
    { key: "dashboard", to: "/buy/dashboard", label: "Dashboard", Icon: LayoutGrid, a: "var(--bl, #1E78D6)", ai: "var(--bt, #0F63B5)", match: ["/buy/dashboard"] },
    // { key: "rfq", to: "/buy/rfq", label: "RFQ", Icon: Megaphone, a: "var(--or, #F4511E)", ai: "var(--ot, #C23A0B)", match: ["/buy/rfq"] },
    { key: "orders", to: "/buy/orders", label: "Orders", Icon: Receipt, a: "var(--gr, #22A06B)", ai: "var(--gt, #12794A)", match: ["/buy/orders"], badge: "orders" },
    { key: "cart", to: "/buy/cart", label: "Cart", Icon: ShoppingCart, a: "var(--go, #FFD60A)", c: "#06161C", ai: "#9A7400", match: ["/buy/cart"], badge: "cart" },
    { key: "chat", to: "/buy/chat", label: "Chat", Icon: MessageSquare, a: "var(--bl, #1E78D6)", ai: "var(--bt, #0F63B5)", match: ["/buy/chat"], badge: "chat" },
    { key: "transport", to: "/buy/transport", label: "Transport", Icon: Truck, a: "var(--tt, #0D6E7E)", ai: "var(--tt, #0D6E7E)", match: ["/buy/transport"] },
    { key: "credit", to: "/buy/credit", label: "Credit", Icon: HandCoins, a: "var(--gr, #22A06B)", ai: "var(--gt, #12794A)", match: ["/buy/credit"] },
    // Explore leaves the Buy area and opens the marketplace Home page.
    // { key: "explore", to: "/home", label: "Explore", Icon: Compass, a: "var(--or, #F4511E)", ai: "var(--ot, #C23A0B)", match: [] },
];

const NEUTRAL = { label: "Menu", Icon: LayoutGrid, a: "var(--bl, #1E78D6)", ai: "var(--bt, #0F63B5)" };
const PINNED = { label: "Pinned", Icon: Pin, a: "#7125C2", ai: "#7125C2" };

const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const isActive = (tab, rawPath) => {
    const path = trim(rawPath);
    return tab.match.some((m) => (tab.exact ? path === m : path === m || path.startsWith(`${m}/`)));
};
const tabStyle = (t) => ({ "--a": t.a, "--c": t.c || "#fff", "--ai": t.ai });

const COLLAPSE_AT = 90;      // px scrolled before the bar may collapse
const EXPAND_AT = 40;        // always expanded near the top
const DELTA = 6;             // ignore scroll jitter smaller than this
const LOCK_MS = 500;         // after a snap, ignore scroll events (they are caused by our own layout change)
const MIN_SCROLLABLE = 360;  // page must be long enough to still scroll after collapsing, or it would bounce back

export default function SaveTabs() {
    const { pathname } = useLocation();
    const counts = useSaveBadges();

    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const tilesRef = useRef(null);
    const [top, setTop] = useState(0);
    const [full, setFull] = useState(0);
    const [compact, setCompact] = useState(false);
    const [open, setOpen] = useState(false);

    const current = SAVE_TABS.find((t) => isActive(t, pathname)) || null;
    const navigate = useNavigate();
    const closeTab = () => { setOpen(false); navigate("/buy"); };
    const shown = current || (trim(pathname) === "/buy" ? PINNED : NEUTRAL);
    const dropdown = compact && open;

    const { includeGst, setIncludeGst } = useHomeFilters();
    const [pinCount, setPinCount] = useState(() => (typeof window !== "undefined" ? window.__bbmPinCount ?? null : null));
    useEffect(() => {
        const on = (e) => setPinCount(e.detail ?? null);
        window.addEventListener("bbm:pin-count", on);
        return () => window.removeEventListener("bbm:pin-count", on);
    }, []);
    const onPinned = !current && trim(pathname) === "/buy";

    // Stick directly under the header: SaveHeader (.hd) or the global Header (<header>) on the Buy home feed.
    // SaveLayout re-keys this component when the header type changes, so this always binds to the live one.
    useEffect(() => {
        const hd = rootRef.current?.parentElement?.querySelector(":scope > .hd, :scope > header");
        if (!hd) return undefined;
        const measure = () => {
            const cs = window.getComputedStyle(hd);
            const pinned = cs.position === "sticky" || cs.position === "fixed";
            setTop(pinned ? Math.round((parseFloat(cs.top) || 0) + hd.getBoundingClientRect().height) : 0);
        };
        measure();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        ro?.observe(hd);
        window.addEventListener("resize", measure);
        return () => { ro?.disconnect(); window.removeEventListener("resize", measure); };
    }, []);

    // Reserve the expanded height permanently so collapsing never shifts the page.
    useLayoutEffect(() => {
        const el = tilesRef.current;
        if (!el) return undefined;
        const measure = () => setFull(Math.ceil(el.getBoundingClientRect().height) + 1);
        measure();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        ro?.observe(el);
        return () => ro?.disconnect();
    }, []);

    // Publish the visible panel height (no React state, so no re-renders).
    // Skipped while the dropdown is open: the dropdown overlays content instead of pushing the feed toolbar.
    useLayoutEffect(() => {
        const el = panelRef.current;
        if (!el || typeof ResizeObserver === "undefined") return undefined;
        const root = document.documentElement;
        const publish = () => {
            if (rootRef.current?.dataset.o === "true") return;
            root.style.setProperty("--bbm-tabs-h", `${Math.round(el.getBoundingClientRect().height)}px`);
        };
        publish();
        const ro = new ResizeObserver(publish);
        ro.observe(el);
        return () => { ro.disconnect(); root.style.removeProperty("--bbm-tabs-h"); };
    }, []);

    // Collapse on scroll down, expand on scroll up. Snaps instantly, with a short lock after each snap so
    // the layout change it causes can never be mistaken for the user scrolling (that was the flicker loop).
    const lastRef = useRef(0);
    const lockUntilRef = useRef(0);
    const compactRef = useRef(false);

    useEffect(() => {
        compactRef.current = compact;
        // Every snap: start the lock and re-baseline once the new layout has settled.
        lockUntilRef.current = performance.now() + LOCK_MS;
        const id = requestAnimationFrame(() => requestAnimationFrame(() => { lastRef.current = window.scrollY; }));
        return () => cancelAnimationFrame(id);
    }, [compact]);

    useEffect(() => {
        lastRef.current = window.scrollY;
        let ticking = false;
        const run = () => {
            ticking = false;
            if (performance.now() < lockUntilRef.current) { lastRef.current = window.scrollY; return; }

            const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
            const y = Math.min(Math.max(0, window.scrollY), max);
            const dy = y - lastRef.current;
            const isCompact = compactRef.current;

            if (isCompact) {
                if (y < EXPAND_AT || dy < -DELTA) setCompact(false);
            } else if (y > COLLAPSE_AT && dy > DELTA && max >= MIN_SCROLLABLE) {
                setCompact(true);
            }

            if (Math.abs(dy) > DELTA) { setOpen(false); lastRef.current = y; }
            else if (y < EXPAND_AT) lastRef.current = y;
        };
        const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(run); } };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    const section = pathname.split("/").slice(0, 3).join("/");
    useEffect(() => { setOpen(false); setCompact(false); }, [section]);

    useEffect(() => {
        if (!dropdown) return undefined;
        const down = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
        const key = (e) => { if (e.key === "Escape") setOpen(false); };
        document.addEventListener("pointerdown", down);
        document.addEventListener("keydown", key);
        return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
    }, [dropdown]);

    const CurIcon = shown.Icon;

    return (
        <nav
            ref={rootRef}
            className="gk gn"
            data-c={compact}
            data-o={open}
            style={{ "--gn-top": `${top}px`, "--gn-full": full ? `${full}px` : "auto" }}
            aria-label="Buyer sections"
        >
            <div className="gn-panel" ref={panelRef}>
                <div className="gn-barwrap">
                    <div className="gn-clip">
                        <div className="gn-barin">
                            <div className="gn-bw">
                                <button
                                    type="button"
                                    className="gn-cbtn"
                                    style={tabStyle(shown)}
                                    aria-expanded={dropdown}
                                    aria-controls="gn-tiles"
                                    onClick={() => setOpen((o) => !o)}
                                >
                                    <span className="gn-cico"><CurIcon aria-hidden="true" /></span>
                                    <b>{shown.label}</b>
                                    {onPinned && pinCount != null && (
                                        <span className="gn-cnt">{pinCount} {pinCount === 1 ? "product" : "products"}</span>
                                    )}
                                    <span className="gn-chv">
                                        <span className="gn-chv-t">All sections</span>
                                        <ChevronDown aria-hidden="true" />
                                    </span>
                                </button>

                                {onPinned && (
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={includeGst}
                                        aria-label={`GST ${includeGst ? "included" : "excluded"}`}
                                        className="gn-gst"
                                        data-on={includeGst}
                                        onClick={() => setIncludeGst(!includeGst)}
                                    >
                                        <span>GST</span>
                                        <i aria-hidden="true"><b /></i>
                                    </button>
                                )}

                                {current && (
                                    <button type="button" className="gn-x-bar" onClick={closeTab} aria-label={`Close ${current.label} and go to pinned products`}>
                                        <X aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <div className="gn-gridwrap">
                    <div className="gn-clip">
                        <div ref={tilesRef} id="gn-tiles" className="gn-tiles-sv">
                            {SAVE_TABS.map((t) => {
                                const active = current === t;
                                const n = t.badge ? counts[t.badge] || 0 : 0;
                                return (
                                    <Link
                                        key={t.key}
                                        to={active ? "/buy" : t.to}
                                        className="gn-tab"
                                        style={tabStyle(t)}
                                        aria-current={active ? "page" : undefined}
                                        aria-label={active ? `Close ${t.label} and go to pinned products` : undefined}
                                        draggable={false}
                                        onClick={() => setOpen(false)}
                                    >
                                        {active && <X className="gn-xmark" aria-hidden="true" />}
                                        <span className="gn-ico2">
                                            <t.Icon aria-hidden="true" />
                                            {n > 0 && <em className="gn-badge">{n > 99 ? "99+" : n}<span className="gk-vh"> unread</span></em>}
                                        </span>
                                        <span className="gn-lb">{t.label}</span>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </nav>
    );
}