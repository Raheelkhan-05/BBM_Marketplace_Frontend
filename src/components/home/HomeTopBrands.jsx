// components/home/HomeTopBrands.jsx — "Shop Top Brands" card on Home, shown right after the Deal of the Day shelf.
//
// * Logo tiles in a paged, swipeable carousel. 16 brands per page: 4 x 4 on phones, 8 x 2 from `sm` up.
// * Logos are stored 1:1, so every tile is a SQUARE (aspect-square) and the logo is fitted inside it
//   with object-contain: never cropped, never stretched.
// * Only brands that have a logo are listed (a card of initials would look broken). Order is whatever
//   /brands returns, so it matches the Brands page.
// * Follows the active category filter: pass `categoryId` (HomeAdsTop does), so counts/brands match the feed below.
// * Tapping a brand opens the same view as the Brands page: /brand/<name> (category filter stays applied).
// * "View all" opens the full Brands page.
// * FRESHNESS: the cache (per viewer + category, 5 minutes) is only used for an instant first paint. When the cached
//   data is older than 10 seconds it is re-fetched in the background and replaced, so an updated brand logo
//   shows up without waiting for the cache to expire.
// * Renders nothing when there are fewer than 4 brands to show or the request fails (it is an extra, never an error banner).
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { fetchBrandsPage } from "../../utils/api";
import { useAuth } from "../../context/AuthContext.jsx";
import { resizedImageUrl } from "../../utils/imageUrl";

const PER_PAGE = 16;
const FETCH_LIMIT = 64;
const MIN_BRANDS = 4;
const CACHE_TTL_MS = 5 * 60 * 1000;
const REVALIDATE_AFTER_MS = 10 * 1000; // cached data younger than this is trusted as-is
const HAIR = "rgba(20,27,34,0.09)";
const INK = "#0B1116";
const MUTED = "#667077";

// viewer::category -> { brands, ts }
const cache = new Map();

function readEntry(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.ts > CACHE_TTL_MS) { cache.delete(key); return null; }
    return hit;
}

function useTopBrands(categoryId) {
    const { token } = useAuth();
    const key = `${token || "guest"}::${categoryId || "all"}`;
    const [state, setState] = useState(() => {
        const hit = readEntry(key);
        return { brands: hit ? hit.brands : [], loading: !hit };
    });

    useEffect(() => {
        const hit = readEntry(key);
        if (hit) {
            setState({ brands: hit.brands, loading: false });
            // Fresh enough: no request needed.
            if (Date.now() - hit.ts < REVALIDATE_AFTER_MS) return undefined;
        } else {
            // Never show another category's brands while this one loads.
            setState({ brands: [], loading: true });
        }

        const controller = new AbortController();
        fetchBrandsPage({ q: "", limit: FETCH_LIMIT, offset: 0, categoryId: categoryId || null, subcategoryId: null, signal: controller.signal, token })
            .then((res) => {
                if (controller.signal.aborted) return;
                if (res?.success) {
                    const list = (res.brands || []).filter((b) => b?.brand_name && b?.brand_image);
                    cache.set(key, { brands: list, ts: Date.now() });
                    setState({ brands: list, loading: false });
                } else if (!hit) {
                    setState({ brands: [], loading: false });
                }
            })
            .catch((err) => {
                if (err?.name === "AbortError") return;
                // A failed background refresh keeps what is already on screen.
                if (!hit) setState({ brands: [], loading: false });
            });
        return () => controller.abort();
    }, [key, categoryId, token]);

    return state;
}

function chunk(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
}

// Square tile (logos are 1:1). Small padding so the logo uses most of the tile.
function BrandTile({ brand }) {
    const [failed, setFailed] = useState(false);
    const name = brand.brand_name;

    // A new logo URL (brand updated its logo) must retry loading even if the old one had failed.
    useEffect(() => { setFailed(false); }, [brand.brand_image]);

    return (
        <Link
            to={`/brand/${encodeURIComponent(name)}`}
            state={{ brandImage: brand.brand_image || null }}
            aria-label={name}
            title={name}
            className="flex aspect-square min-w-0 items-center justify-center overflow-hidden rounded-2xl bg-white outline-none transition-shadow duration-150 hover:shadow-md focus-visible:ring-2 focus-visible:ring-[#0B7285] active:scale-[0.97]"
            style={{ borderColor: HAIR }}
        >
            {failed ? (
                <span className="line-clamp-2 px-1 text-center text-[10px] font-extrabold uppercase leading-tight tracking-wide" style={{ color: INK }}>{name}</span>
            ) : (
                <img
                    src={resizedImageUrl(brand.brand_image, { width: 1080 })}
                    alt={`${name} logo`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={() => setFailed(true)}
                    className="block h-full w-full object-contain"
                />
            )}
        </Link>
    );
}

function TopBrandsSkeleton() {
    return (
        <section className="px-2.5 py-3 sm:px-3" aria-hidden="true">
            <div className="rounded-3xl border bg-white p-3.5 sm:p-5" style={{ borderColor: HAIR }}>
                <div className="mb-3 h-5 w-40 animate-pulse rounded bg-slate-100" />
                <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-8">
                    {Array.from({ length: PER_PAGE }).map((_, i) => (
                        <div key={i} className="aspect-square animate-pulse rounded-2xl bg-slate-100" />
                    ))}
                </div>
            </div>
        </section>
    );
}

export default function HomeTopBrands({ categoryId = null }) {
    const { brands, loading } = useTopBrands(categoryId);
    const scroller = useRef(null);
    const [page, setPage] = useState(0);

    // Full pages only (a half-empty last page looks broken); a short list still gets its single page.
    const all = chunk(brands, PER_PAGE);
    const full = all.filter((p) => p.length === PER_PAGE);
    const pages = full.length ? full : all.slice(0, 1);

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

    // A category change can leave us past the last page.
    useEffect(() => { setPage(0); scroller.current?.scrollTo({ left: 0, behavior: "instant" }); }, [categoryId]);

    if (loading && !brands.length) return <TopBrandsSkeleton />;
    if (brands.length < MIN_BRANDS) return null;

    return (
        <section aria-labelledby="home-top-brands" className="px-2.5 py-3 sm:px-3">
            <div className="rounded-3xl border bg-white p-3.5 sm:p-5" style={{ borderColor: HAIR }}>
                <div className="mb-3 flex items-start justify-between gap-3 px-0.5">
                    <div className="min-w-0">
                        <h2 id="home-top-brands" className="text-[19px] font-extrabold leading-tight tracking-tight sm:text-[21px]" style={{ color: INK }}>
                            Shop Top Brands
                        </h2>
                        <p className="mt-0.5 text-[12.5px] font-medium tracking-wide" style={{ color: MUTED }}>
                            Trusted brands across industries
                        </p>
                    </div>
                    <Link
                        to="/brands"
                        className="mt-1 inline-flex shrink-0 items-center gap-0.5 rounded-md text-[13.5px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-[#0B7285]"
                        style={{ color: INK }}
                    >
                        View all <ChevronRight className="h-4 w-4" strokeWidth={2.6} />
                    </Link>
                </div>

                <div
                    ref={scroller}
                    onScroll={onScroll}
                    className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    aria-roledescription={pages.length > 1 ? "carousel" : undefined}
                >
                    {pages.map((p, pi) => (
                        <div
                            key={pi}
                            className="grid w-full shrink-0 snap-center grid-cols-4 p-1 content-start gap-5 sm:grid-cols-7"
                            role={pages.length > 1 ? "group" : undefined}
                            aria-label={pages.length > 1 ? `Brands page ${pi + 1} of ${pages.length}` : undefined}
                        >
                            {p.map((b) => <BrandTile key={b.brand_name.toLowerCase()} brand={b} />)}
                        </div>
                    ))}
                </div>

                {pages.length > 1 && (
                    <div className="mt-3 flex items-center justify-center gap-1.5" role="group" aria-label="Choose brands page">
                        {pages.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                aria-label={`Show brands page ${i + 1}`}
                                aria-current={i === page}
                                onClick={() => goTo(i)}
                                className="h-1.5 rounded-full transition-all duration-200"
                                style={{ width: i === page ? 22 : 6, background: i === page ? INK : "#CBD2D7" }}
                            />
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}