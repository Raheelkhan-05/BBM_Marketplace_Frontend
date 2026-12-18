// src/components/home/NoResultsEnquiry.jsx
// Before asking the buyer to raise an enquiry, show the closest products we do have.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Tag } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { useHomeFilters } from "../../context/HomeFiltersContext.jsx";
import { fetchAutocomplete } from "../../utils/api";
import { track } from "../../lib/analytics.js";

const STEPS = ["Add quantity", "Get quotes", "Compare and buy"];

function useClosestProducts(term, enabled) {
    const [state, setState] = useState({ term: "", items: [] });
    useEffect(() => {
        if (!enabled || term.length < 2) return undefined;
        const c = new AbortController();
        const t = setTimeout(() => {
            fetchAutocomplete(term, 6, c.signal, { full: true })
                .then((r) => setState({ term, items: r?.success ? r.suggestions : [] }))
                .catch((e) => { if (e?.name !== "AbortError") setState({ term, items: [] }); });
        }, 250);
        return () => { clearTimeout(t); c.abort(); };
    }, [term, enabled]);
    const loading = enabled && term.length >= 2 && state.term !== term;
    const items = enabled && !loading ? state.items.filter((s) => s.name.toLowerCase() !== term.toLowerCase()) : [];
    return { loading, items };
}

export default function NoResultsEnquiry({ query = "", canEnquire = true }) {
    const navigate = useNavigate();
    const reduce = useReducedMotion();
    const { isLoggedIn } = useAuth();
    const { setQuery, setCategoryFilter, activeCategory, viewScope } = useHomeFilters();
    const product = query.trim();
    const inStore = !!(viewScope?.shopSlug || viewScope?.brandName);
    const { items } = useClosestProducts(product, canEnquire && !inStore);

    // Nothing was searched (or enquiries don't apply here): a calm, friendly note.
    if (!canEnquire || !product) {
        return (
            <div className="px-6 py-16 text-center">
                <p className="text-[15px] font-extrabold text-[#08222B]">More products are on the way</p>
                <p className="mt-1 text-[12.5px] font-medium text-[#52686F]">Explore other categories to keep shopping.</p>
            </div>
        );
    }

    const pick = (name) => {
        track("no_result_suggestion_clicked", { query: product.toLowerCase().slice(0, 80) });
        if (activeCategory) setCategoryFilter(null, null); // the match may be in another category
        setQuery(name);
    };

    const askPrices = () => {
        const target = `/buy?product=${encodeURIComponent(product)}`;
        track("no_result_enquiry_clicked", { query: product.toLowerCase().slice(0, 80) });
        if (isLoggedIn) navigate(target);
        else navigate("/login", { state: { from: target } });
    };

    return (
        <>
            {items.length > 0 && (
                <section className="mx-auto mt-4 w-[calc(100%-1.5rem)] max-w-[440px]">
                    <h2 className="px-1 text-[14px] font-extrabold text-[#08222B]">Similar products</h2>
                    <ul className="mt-2 overflow-hidden rounded-2xl border border-[#DCE6E9] bg-white">
                        {items.map((s) => (
                            <li key={s.id} className="border-b border-[#EEF3F4] last:border-b-0">
                                <button type="button" onClick={() => pick(s.name)}
                                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-black/[0.03]">
                                    {s.image && <img src={s.image} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-contain" />}
                                    <span className="min-w-0 flex-1 text-[12.5px] font-bold text-[#08222B]">{s.name}</span>
                                    <ArrowRight className="h-4 w-4 shrink-0 text-[#52686F]" />
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <motion.section
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
                className="mx-auto my-6 w-[calc(100%-1.5rem)] max-w-[440px] overflow-hidden rounded-3xl border border-[#DCE6E9] bg-white text-center shadow-[0_18px_40px_-22px_rgba(8,34,43,0.45)]"
            >
                <div className="bg-[linear-gradient(140deg,#08222B,#0B3A47_60%,#0D6E7E)] px-5 py-6 text-white">
                    <Tag className="mx-auto h-9 w-9 -rotate-12 text-[#FFD60A]" strokeWidth={1.8} aria-hidden="true" />
                    <h2 className="mt-3 text-[22px] font-extrabold leading-tight">{items.length ? "Not what you need?" : "Let sellers price it for you"}</h2>
                    <p className="mt-1.5 text-[13px] font-medium text-white/80">Tell us what you need and ask for quotes.</p>
                </div>

                <div className="p-4">
                    <p className="break-words rounded-2xl bg-[#F2F7F8] px-4 py-3 text-[15px] font-extrabold text-[#08222B]">
                        {product}
                    </p>

                    <ol className="mt-4 grid grid-cols-3 gap-2">
                        {STEPS.map((step, i) => (
                            <li key={step} className="flex flex-col items-center gap-1.5 text-[11.5px] font-bold leading-tight text-[#52686F]">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#E8F1FC] text-[11px] font-extrabold text-[#0F63B5]">{i + 1}</span>
                                {step}
                            </li>
                        ))}
                    </ol>

                    <button
                        type="button"
                        onClick={askPrices}
                        className="mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD60A] text-[16px] font-extrabold text-[#08222B] transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1E78D6]/40"
                    >
                        Get prices
                        <ArrowRight className="h-5 w-5" strokeWidth={2.6} />
                    </button>
                    {!isLoggedIn && <p className="mt-2 text-[12px] font-semibold text-[#52686F]">You’ll log in first, and we’ll keep the product name.</p>}
                </div>
            </motion.section>
        </>
    );
}