// components/home/HomeTopSellers.jsx — "Sellers" card on /buy, between the RFQ block and the pinned products.
//
// * Same card + paged, swipeable carousel as HomeTopBrands.
// * Round seller logos with the name under them (same look as SellersPage). Sellers without a logo show initials.
// * 8 per page on phones (4 x 2), 16 from `sm` up (8 x 2).
// * Tapping a seller opens /seller/<slug>; "View all" opens /sellers.
// * Cache per viewer for 5 minutes, re-fetched in the background when older than 10 seconds.
// * Renders nothing when the request fails or there are no sellers (it is an extra, never an error banner).
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { fetchSellersPage } from "../../utils/api";
import { useAuth } from "../../context/AuthContext.jsx";
import { resizedImageUrl } from "../../utils/imageUrl";

const FETCH_LIMIT = 48;
const CACHE_TTL_MS = 5 * 60 * 1000;
const REVALIDATE_AFTER_MS = 10 * 1000;
const HAIR = "#E3E8EC";
const HAIR_SOFT = "rgba(11,17,22,0.05)";
const INK = "#0B1116";
const MUTED = "#667077";
const ACCENT = "#53344D";

const cache = new Map(); // viewer -> { sellers, ts }

function readEntry(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.ts > CACHE_TTL_MS) { cache.delete(key); return null; }
    return hit;
}

function useTopSellers() {
    const { token } = useAuth();
    const key = token ? token.slice(-16) : "guest";
    const [state, setState] = useState(() => {
        const hit = readEntry(key);
        return { sellers: hit ? hit.sellers : [], loading: !hit };
    });

    useEffect(() => {
        const hit = readEntry(key);
        if (hit) {
            setState({ sellers: hit.sellers, loading: false });
            if (Date.now() - hit.ts < REVALIDATE_AFTER_MS) return undefined;
        } else {
            setState({ sellers: [], loading: true });
        }
        const controller = new AbortController();
        fetchSellersPage({ q: "", limit: FETCH_LIMIT, offset: 0, categoryId: null, subcategoryId: null, signal: controller.signal, token })
            .then((res) => {
                if (controller.signal.aborted) return;
                if (res?.success) {
                    const list = (res.sellers || []).filter((s) => s?.shop_slug && s?.display_name);
                    cache.set(key, { sellers: list, ts: Date.now() });
                    setState({ sellers: list, loading: false });
                } else if (!hit) setState({ sellers: [], loading: false });
            })
            .catch((err) => {
                if (err?.name === "AbortError") return;
                if (!hit) setState({ sellers: [], loading: false });
            });
        return () => controller.abort();
    }, [key, token]);

    return state;
}

function usePerPage() {
    const query = "(min-width: 640px)";
    const get = () => (typeof window !== "undefined" && window.matchMedia(query).matches ? 16 : 8);
    const [n, setN] = useState(get);
    useEffect(() => {
        const mq = window.matchMedia(query);
        const on = () => setN(get());
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    }, []);
    return n;
}

function chunk(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
}

const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function SellerTile({ seller, mine }) {
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const src = seller.logo_url;
    useEffect(() => { setFailed(false); setLoaded(false); }, [src]);
    const place = [seller.city, seller.state].filter(Boolean).join(", ");

    return (
        <Link
            to={`/seller/${encodeURIComponent(seller.shop_slug)}`}
            title={seller.display_name}
            className="flex min-w-0 flex-col items-center rounded-xl text-center outline-none active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-[#0B7285]"
        >
            <span
                className="relative block aspect-square w-full max-w-[72px] overflow-hidden rounded-full sm:max-w-[80px]"
                style={{ background: HAIR_SOFT, boxShadow: "inset 0 0 0 1px rgba(11,17,22,0.06)" }}
            >
                {src && !failed ? (
                    <img
                        src={resizedImageUrl(src, { width: 200 })}
                        alt={`${seller.display_name} logo`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onLoad={() => setLoaded(true)}
                        onError={() => setFailed(true)}
                        className={`h-full w-full object-cover transition-opacity duration-200 motion-reduce:transition-none ${loaded ? "opacity-100" : "opacity-0"}`}
                    />
                ) : (
                    <span className="flex h-full w-full items-center justify-center text-[15px] font-extrabold" style={{ color: ACCENT }}>
                        {initials(seller.display_name)}
                    </span>
                )}
            </span>
            <span className="mt-1.5 line-clamp-2 w-full px-0.5 text-[11.5px] font-extrabold capitalize leading-tight sm:text-[12.5px]" style={{ color: INK }}>
                {seller.display_name}
            </span>
            <span className="mt-0.5 w-full truncate px-0.5 text-[10.5px]" style={{ color: mine ? ACCENT : MUTED, fontWeight: mine ? 800 : 500 }}>
                {mine ? "Your shop" : place || "\u00A0"}
            </span>
        </Link>
    );
}

function Skeleton({ count }) {
    return (
        <section className="py-3" aria-hidden="true">
            <div className="rounded-3xl border bg-white p-3.5 sm:p-5" style={{ borderColor: HAIR }}>
                <div className="mb-3 h-5 w-32 animate-pulse rounded bg-slate-100" />
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
                    {Array.from({ length: count }).map((_, i) => (
                        <div key={i} className="flex flex-col items-center">
                            <div className="aspect-square w-full max-w-[72px] animate-pulse rounded-full bg-slate-100 sm:max-w-[80px]" />
                            <div className="mt-2 h-2.5 w-3/5 animate-pulse rounded-full bg-slate-100" />
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

export default function HomeTopSellers() {
    const { sellers, loading } = useTopSellers();
    const { profile } = useAuth();
    const myShop = profile?.shop_slug || null;
    const perPage = usePerPage();
    const scroller = useRef(null);
    const [page, setPage] = useState(0);

    const pages = chunk(sellers, perPage);

    const onScroll = useCallback(() => {
        const el = scroller.current;
        if (!el || !el.clientWidth) return;
        const i = Math.round(el.scrollLeft / el.clientWidth);
        setPage((cur) => (cur === i ? cur : i));
    }, []);

    const goTo = (i) => {
        const el = scroller.current;
        if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    };

    // Page size changes with the breakpoint, so start over at page 1.
    useEffect(() => { setPage(0); scroller.current?.scrollTo({ left: 0, behavior: "instant" }); }, [perPage]);

    if (loading && !sellers.length) return <Skeleton count={perPage} />;
    if (!sellers.length) return null;

    return (
        <section aria-labelledby="buy-top-sellers" className="py-3">
            <div className="rounded-3xl border bg-white p-3.5 sm:p-5" style={{ borderColor: HAIR }}>
                <div className="mb-3 flex items-start justify-between gap-3 px-0.5">
                    <div className="min-w-0">
                        <h2 id="buy-top-sellers" className="text-[19px] font-extrabold leading-tight tracking-tight sm:text-[21px]" style={{ color: INK }}>
                            Sellers
                        </h2>
                        <p className="mt-0.5 text-[12.5px] font-medium tracking-wide" style={{ color: MUTED }}>
                            Open a store to see its products and prices
                        </p>
                    </div>
                    <Link
                        to="/sellers"
                        className="mt-1 inline-flex shrink-0 items-center gap-0.5 rounded-md text-[13.5px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-[#0B7285]"
                        style={{ color: INK }}
                    >
                        View all <ChevronRight className="h-4 w-4" strokeWidth={2.6} />
                    </Link>
                </div>

                <div
                    ref={scroller}
                    onScroll={onScroll}
                    data-lenis-prevent-touch
                    className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    aria-roledescription={pages.length > 1 ? "carousel" : undefined}
                >
                    {pages.map((p, pi) => (
                        <div
                            key={pi}
                            className="grid w-full shrink-0 snap-center grid-cols-4 content-start gap-x-3 gap-y-4 sm:grid-cols-8"
                            role={pages.length > 1 ? "group" : undefined}
                            aria-label={pages.length > 1 ? `Sellers page ${pi + 1} of ${pages.length}` : undefined}
                        >
                            {p.map((s) => <SellerTile key={s.shop_slug} seller={s} mine={!!myShop && s.shop_slug === myShop} />)}
                        </div>
                    ))}
                </div>

                {pages.length > 1 && (
                    <div className="mt-3 flex items-center justify-center gap-1.5" role="group" aria-label="Choose sellers page">
                        {pages.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                aria-label={`Show sellers page ${i + 1}`}
                                aria-current={i === page}
                                onClick={() => goTo(i)}
                                className="h-1.5 transition-all duration-200"
                                style={{ width: i === page ? 22 : 6, background: i === page ? INK : "#CBD2D7" }}
                            />
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}