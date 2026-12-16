// src/pages/SavePinnedPage.jsx
// /buy for logged-in buyers: RFQ form, sellers, then two tabs: My price list (default) and Pinned products.
// Both lists stay mounted, so switching tabs never reloads them or collapses the page.
import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ClipboardList, Pin } from "lucide-react";
import { SmoothScrollProvider } from "../providers/SmoothScrollProvider";
import HomeProductFeed from "../components/home/HomeProductFeed.jsx";
import SaveRfqSummary from "../components/save/SaveRfqSummary.jsx";
import HomeTopSellers from "../components/home/HomeTopSellers.jsx";
import SaveHomePage from "./SaveHomePage.jsx";

const TABS = [
    { id: "list", label: "My price list", Icon: ClipboardList, from: "-100%" },
    { id: "pinned", label: "Pinned products", Icon: Pin, from: "100%" },
];

// Switch-style tabs: one visible track, a solid dark pill slides under the open tab.
const TAB_CSS = `
.bt{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:5px;border:1.5px solid #CBDADF;border-radius:999px;background:#EEF3F5}
.bt-ind{position:absolute;top:5px;bottom:5px;left:5px;width:calc(50% - 5px);border-radius:999px;background:#08222B;box-shadow:0 8px 14px -8px rgba(8,34,43,.3);transition:transform .45s cubic-bezier(.34,1.25,.64,1)}
.bt[data-second="true"] .bt-ind{transform:translateX(100%)}
.bt button{position:relative;display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;height:44px;padding:0 6px;border:0;border-radius:999px;background:none;color:#08222B;font-size:13.5px;font-weight:700;cursor:pointer;transition:color .25s}
.bt button[aria-selected="true"]{color:#fff;font-weight:800}
.bt button:focus-visible{outline:2px solid #1E78D6;outline-offset:1px}
.bt button svg{flex:none}
.bt button span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
@media (prefers-reduced-motion:reduce){.bt-ind,.bt button{transition:none}}
`;

function Panel({ on, from, reduce, children }) {
    return (
        <motion.div
            role="tabpanel"
            aria-hidden={!on}
            // The hidden list keeps its width and data, but takes no height and can't be tapped.
            className={on ? "w-full" : "invisible absolute inset-x-0 top-0 h-0 overflow-hidden"}
            initial={false}
            animate={on && !reduce ? { x: [from, "-3%", "1.2%", "0%"], opacity: [0, 1, 1, 1] } : { x: "0%", opacity: 1 }}
            transition={on && !reduce ? { duration: 0.55, times: [0, 0.65, 0.84, 1], ease: "easeInOut" } : { duration: 0 }}
            // No leftover transform at rest, so pop-ups stay fixed to the screen.
            transformTemplate={({ x }, generated) => (!x || parseFloat(x) === 0 ? "none" : generated)}
        >
            {children}
        </motion.div>
    );
}

function BuyTabs() {
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    const reduce = useReducedMotion();
    const ref = useRef(null);
    const active = searchParams.get("tab") === "pinned" ? "pinned" : "list";

    // "Your requests" buttons at the top ask us to scroll down to the list.
    useEffect(() => {
        if (!location.state?.jump) return undefined;
        const t = setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
        return () => clearTimeout(t);
    }, [location.key, location.state]);

    const select = (id) => {
        if (id === active) return;
        const next = new URLSearchParams(searchParams);
        next.set("tab", id);
        next.delete("status");
        setSearchParams(next, { replace: true, preventScrollReset: true });
    };

    return (
        <section ref={ref} className="mt-5 scroll-mt-28">
            <style>{TAB_CSS}</style>
            <div role="tablist" aria-label="Your products" className="bt" data-second={active === "pinned"}>
                <span className="bt-ind" aria-hidden="true" />
                {TABS.map(({ id, label, Icon }) => (
                    <button key={id} type="button" role="tab" aria-selected={active === id} onClick={() => select(id)}>
                        <Icon size={16} strokeWidth={2.4} />
                        <span>{label}</span>
                    </button>
                ))}
            </div>

            {/* At least one screen tall, so a short list can't pull the page upwards. */}
            <div className="relative mt-3 min-h-screen overflow-x-clip">
                {TABS.map(({ id, from }) => (
                    <Panel key={id} on={active === id} from={from} reduce={reduce}>
                        {id === "list" ? (
                            <SaveHomePage embedded />
                        ) : (
                            // Always the plain pinned list: no Home search or category leaks in.
                            <HomeProductFeed category={null} subcategory={null} q="" forcePinned />
                        )}
                    </Panel>
                ))}
            </div>
        </section>
    );
}

export default function SavePinnedPage() {
    return (
        <SmoothScrollProvider>
            <div className="lg:px-6">
                <div className="mx-auto min-w-0 max-w-[1240px] px-3 pb-28 pt-2 sm:px-4 md:pb-20 lg:px-0">
                    <SaveRfqSummary />
                    <HomeTopSellers />
                    <BuyTabs />
                </div>
            </div>
        </SmoothScrollProvider>
    );
}