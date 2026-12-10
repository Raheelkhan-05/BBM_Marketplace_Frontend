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
    const pinned = active === "pinned";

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
        <section ref={ref} className="mt-4 scroll-mt-28">
            <div role="tablist" aria-label="Your products" className="relative grid grid-cols-2 gap-1 rounded-t-2xl bg-[#EEF3F5] p-1">
                {/* One highlight that slides between the tabs and moves its rounded corner with it. */}
                <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-1 left-1 top-1 w-[calc(50%-6px)] bg-[#1E78D6] shadow-md transition-[transform,border-radius] duration-500 ease-[cubic-bezier(0.34,1.3,0.64,1)] motion-reduce:transition-none ${pinned ? "translate-x-[calc(100%+4px)] rounded-tl-none rounded-tr-xl" : "translate-x-0 rounded-tl-xl rounded-tr-none"}`}
                />
                {TABS.map(({ id, label, Icon }) => {
                    const on = active === id;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            onClick={() => select(id)}
                            className={`relative flex h-11 min-w-0 items-center justify-center rounded-t-xl text-[13.5px] font-extrabold transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#08222B]/40 ${on ? "text-white" : "text-[#52686F]"}`}
                        >
                            <span className="flex min-w-0 items-center gap-1.5">
                                <Icon className="h-4 w-4 shrink-0" strokeWidth={2.4} />
                                <span className="truncate">{label}</span>
                            </span>
                        </button>
                    );
                })}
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