// Buyer section navigation: one bar that morphs.
//   Top of page: line icons over labels on the header's own white surface, no container.
//   Scrolled down: icons fold away, leaving a slim row of text tabs.
//   One underline stretches from the old section to the new one.
// Tapping the open tab closes it and returns to /buy. Publishes --bbm-tabs-h. Styles: save-tabs.css.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Receipt, ShoppingCart, Truck, HandCoins, Tag } from "lucide-react";
import useSaveBadges from "./useSaveBadges.js";
import { useAccess } from "../../access/access.js";
import "../growSeller/grow-modules.css";

export const SAVE_TABS = [
    { key: "orders", to: "/buy/orders", label: "Orders", Icon: Receipt, a: "var(--gr, #22A06B)", ai: "var(--gt, #12794A)", match: ["/buy/orders"], badge: "orders" },
    { key: "cart", to: "/buy/cart", label: "Cart", Icon: ShoppingCart, a: "var(--or, #F4511E)", c: "#06161C", ai: "var(--ot, #C23A0B)", match: ["/buy/cart"], badge: "cart" },
    { key: "transport", to: "/buy/transport", label: "Transport", Icon: Truck, a: "var(--tt, #0D6E7E)", ai: "var(--tt, #0D6E7E)", match: ["/buy/transport"] },
    { key: "credit", to: "/buy/credit", label: "Credit", Icon: HandCoins, a: "var(--bl, #1E78D6)", ai: "var(--bt, #0F63B5)", match: ["/buy/credit"] },
];

// The /buy page's own tab. Kept out of SAVE_TABS so other files that import it are unaffected.
const PRICE_TAB = { key: "price", to: "/buy", label: "Get price", Icon: Tag, match: ["/buy"], exact: true };

const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const isActive = (tab, path) => tab.match.some((m) => path === m || (!tab.exact && path.startsWith(`${m}/`)));

export default function SaveTabs() {
    const { pathname } = useLocation();
    const counts = useSaveBadges();
    const { canPath } = useAccess();
    const panelRef = useRef(null);
    const [compact, setCompact] = useState(false);

    const tabs = [PRICE_TAB, ...SAVE_TABS.filter((t) => canPath(t.to))];
    const path = trim(pathname);
    const activeIdx = tabs.findIndex((t) => isActive(t, path));

    // Last open tab and travel direction, so the underline can stretch the right way.
    const [mark, setMark] = useState(() => ({ pos: Math.max(0, activeIdx), back: false }));
    useEffect(() => {
        if (activeIdx >= 0) setMark((m) => (m.pos === activeIdx ? m : { pos: activeIdx, back: activeIdx < m.pos }));
    }, [activeIdx]);

    useLayoutEffect(() => {
        const el = panelRef.current;
        if (!el || typeof ResizeObserver === "undefined") return undefined;
        const root = document.documentElement;
        const ro = new ResizeObserver(() => root.style.setProperty("--bbm-tabs-h", `${Math.round(el.offsetHeight)}px`));
        ro.observe(el);
        return () => { ro.disconnect(); root.style.removeProperty("--bbm-tabs-h"); };
    }, []);

    // The nav keeps a fixed height, so folding never shifts the page and needs no scroll lock.
    useEffect(() => {
        let last = window.scrollY;
        let frame = 0;
        const run = () => {
            frame = 0;
            const y = Math.max(0, window.scrollY);
            if (y < 40) setCompact(false);
            else if (Math.abs(y - last) <= 8) return;
            else setCompact(y > last && y > 90);
            last = y;
        };
        const onScroll = () => { if (!frame) frame = requestAnimationFrame(run); };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
    }, []);

    const section = pathname.split("/").slice(0, 3).join("/");
    useEffect(() => { setCompact(false); }, [section]);

    return (
        <nav className="svt" data-c={compact} aria-label="Buyer sections">
            <div className="svt-panel" ref={panelRef}>
                <div className="svt-row">
                    <div
                        className="svt-rail"
                        data-open={activeIdx >= 0}
                        data-back={mark.back}
                        style={{ "--n": tabs.length, "--pos": mark.pos }}
                    >
                        {tabs.map((t, i) => {
                            const active = i === activeIdx;
                            const n = t.badge ? counts[t.badge] || 0 : 0;
                            return (
                                <Link
                                    key={t.key}
                                    to={active ? "/buy" : t.to}
                                    className={`svt-tab svt-${t.key}`}
                                    aria-current={active ? "page" : undefined}
                                    aria-label={active && t.key !== "price" ? `Close ${t.label} and go to Get price` : n ? `${t.label} (${n})` : t.label}
                                    draggable={false}
                                >
                                    <span className="svt-ico">
                                        <t.Icon aria-hidden="true" strokeWidth={1.7} />
                                    </span>
                                    <span className="svt-lb">
                                        {t.label}
                                        {n > 0 && <sup key={n}>{n > 99 ? "99+" : n}</sup>}
                                    </span>
                                </Link>
                            );
                        })}
                        <span className="svt-line" aria-hidden="true" />
                    </div>
                </div>
            </div>
        </nav>
    );
}