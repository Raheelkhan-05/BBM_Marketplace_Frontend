// components/home/HomeTopBrands.jsx — "Shop Top Brands" card on Home, shown right after the Deal of the Day shelf.
//
// * Logo tiles in a paged, swipeable carousel. 16 brands per page: 4 x 4 on phones, 8 x 2 from `sm` up.
// * UNIFORM TILES: logos come in different shapes (full-bleed squares, wide wordmarks, round badges), so every
//   logo sits inside the SAME padded white card (square on phones, 4:3 from `sm` up). The logo is fitted in the
//   padded area with object-contain and centred: never cropped, never stretched.
// * EDGE-TO-EDGE FIT: many logo files carry their own empty margin (white or transparent) around the artwork, so
//   object-contain fits the FILE to the box but the visible logo stays small. Each logo is therefore trimmed
//   in the browser to the bounding box of its artwork (only white / transparent margins are trimmed, so a logo on
//   a coloured square keeps its square). The trimmed logo then touches the padded area top-to-bottom or
//   left-to-right, whichever comes first. If the image host does not allow CORS reads, the original is shown.
// * The <img> is absolutely positioned inside the padded box, so its size never depends on percentage-height
//   resolution inside the aspect-ratio grid item (which some browsers collapse to the image's natural size).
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
const HAIR = "#E3E8EC";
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

// ---------- Logo trimming ----------
// src -> Promise<string|null>  (trimmed data URL, or null = show the original as-is)
const trimCache = new Map();

const ALPHA_EMPTY = 24;     // alpha below this counts as transparent margin
const BG_TOLERANCE = 38;    // how far (per channel) a pixel may differ from the corner colour and still be margin
const LIGHT_BG_MIN = 200;   // only trim a solid background this light (white, off-white, light grey)
const NOISE_RATIO = 0.004;  // a row/column needs more than this share of artwork pixels to count
const KEEP_MARGIN = 0.015;  // keep 1.5% around the artwork so anti-aliased edges are not clipped
const MAX_SIDE = 1024;
const STRONG_ALPHA = 110;   // pixels fainter than this (soft shadows, glows) don't count as artwork
const STRONG_DIFF = 60;     // ...nor do pixels this close to the background colour (tints, watermarks, noise)
const GROUP_GAP = 0.08;     // artwork pieces closer than 8% of the image are one logo (e.g. wordmark + tagline)
const SPECK_RATIO = 0.03;   // isolated pieces under 3% of the main artwork's size are dropped

function analyseAndTrim(source) {
    const w0 = source.naturalWidth || source.width;
    const h0 = source.naturalHeight || source.height;
    if (!w0 || !h0) return null;
    const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h); // throws on a CORS-tainted canvas

    // Background = the average of the four corners (3x3 px each), so off-white, light grey and JPEG-noisy
    // backgrounds are recognised too, not only pure white. A dark or coloured background (e.g. a red badge)
    // is part of the logo and is never trimmed.
    const samples = [];
    for (const [cx, cy] of [[0, 0], [w - 3, 0], [0, h - 3], [w - 3, h - 3]]) {
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
            const x = Math.min(w - 1, Math.max(0, cx + dx));
            const y = Math.min(h - 1, Math.max(0, cy + dy));
            samples.push((y * w + x) * 4);
        }
    }
    const transparentCorners = samples.filter((i) => data[i + 3] < ALPHA_EMPTY).length;
    const opaque = samples.filter((i) => data[i + 3] >= ALPHA_EMPTY);
    let bg = null;
    if (opaque.length) {
        const avg = [0, 1, 2].map((c) => opaque.reduce((s, i) => s + data[i + c], 0) / opaque.length);
        const uniform = opaque.every((i) => [0, 1, 2].every((c) => Math.abs(data[i + c] - avg[c]) <= BG_TOLERANCE));
        if (uniform && Math.min(...avg) >= LIGHT_BG_MIN) bg = avg;
        else if (transparentCorners < samples.length / 2) return null; // coloured background: keep as-is
    }

    // Only CLEARLY visible pixels decide the box: solid enough and clearly different from the background.
    // Soft drop shadows, faint watermarks, near-white tints and compression noise are ignored, so they can no
    // longer stretch the box and push the logo off-centre. (The kept margin restores anti-aliased edges.)
    const isArtwork = (i) => {
        if (data[i + 3] < STRONG_ALPHA) return false;
        if (!bg) return true;
        return Math.max(
            Math.abs(data[i] - bg[0]),
            Math.abs(data[i + 1] - bg[1]),
            Math.abs(data[i + 2] - bg[2]),
        ) > STRONG_DIFF;
    };

    const rowCount = new Uint32Array(h);
    const colCount = new Uint32Array(w);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (isArtwork((y * w + x) * 4)) { rowCount[y]++; colCount[x]++; }
        }
    }

    const span = (profile, len, minCount) => {
        // Runs of rows/columns containing artwork; runs separated by small gaps are one group.
        const maxGap = Math.max(2, Math.round(len * GROUP_GAP));
        const groups = [];
        let cur = null, gap = 0;
        for (let i = 0; i < len; i++) {
            if (profile[i] >= minCount) {
                if (cur && gap <= maxGap) { cur.end = i; cur.mass += profile[i]; }
                else { cur = { start: i, end: i, mass: profile[i] }; groups.push(cur); }
                gap = 0;
            } else if (cur) gap++;
        }
        if (!groups.length) return null;
        // Drop small isolated specks (a stray watermark, a dot of noise) far from the main artwork.
        const biggest = Math.max(...groups.map((g) => g.mass));
        const kept = groups.filter((g) => g.mass >= biggest * SPECK_RATIO);
        return [kept[0].start, kept[kept.length - 1].end];
    };

    const rows = span(rowCount, h, Math.max(1, w * NOISE_RATIO));
    const cols = span(colCount, w, Math.max(1, h * NOISE_RATIO));
    if (!rows || !cols) return null; // blank image
    let [top, bottom] = rows;
    let [left, right] = cols;

    const padX = Math.round((right - left + 1) * KEEP_MARGIN) + 1;
    const padY = Math.round((bottom - top + 1) * KEEP_MARGIN) + 1;
    left = Math.max(0, left - padX);
    top = Math.max(0, top - padY);
    right = Math.min(w - 1, right + padX);
    bottom = Math.min(h - 1, bottom + padY);

    const cw = right - left + 1;
    const ch = bottom - top + 1;
    if (cw >= w * 0.98 && ch >= h * 0.98) return null; // already tight: keep the original

    // Re-crop from the full-resolution source so the trimmed logo stays sharp.
    const sx = left / scale, sy = top / scale, sw = cw / scale, sh = ch / scale;
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(sw));
    out.height = Math.max(1, Math.round(sh));
    const octx = out.getContext("2d");
    if (!octx) return null;
    octx.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out.toDataURL("image/png"); // PNG keeps transparency
}

let warnedCors = false;
function warnCors(src, err) {
    if (warnedCors) return;
    warnedCors = true;
    console.warn(
        "[HomeTopBrands] Logos are shown untrimmed: the browser could not read their pixels. " +
        "The image host must send `Access-Control-Allow-Origin` on image responses. First failing URL:", src, err || ""
    );
}

// Path 1: fetch() with cache: "no-store" — a fresh CORS request without changing the URL (safe for signed URLs).
async function loadViaFetch(src) {
    const res = await fetch(src, { mode: "cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (typeof createImageBitmap === "function") return createImageBitmap(blob);
    const url = URL.createObjectURL(blob);
    try {
        return await new Promise((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = url;
        });
    } finally {
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }
}

// Path 2: crossOrigin <img> with a cache-busting param (the cached copy of the visible <img> has no CORS headers).
function loadViaImage(src) {
    return new Promise((resolve, reject) => {
        const probe = new Image();
        probe.crossOrigin = "anonymous";
        probe.referrerPolicy = "no-referrer";
        probe.onload = () => resolve(probe);
        probe.onerror = reject;
        probe.src = `${src}${src.includes("?") ? "&" : "?"}_cors=1`;
    });
}

function getTrimmedLogo(src) {
    if (!src || typeof document === "undefined") return Promise.resolve(null);
    if (trimCache.has(src)) return trimCache.get(src);
    const p = (async () => {
        let lastErr;
        for (const load of [loadViaFetch, loadViaImage]) {
            try {
                const source = await load(src);
                return analyseAndTrim(source); // null here means "nothing to trim", not a failure
            } catch (err) {
                lastErr = err;
            }
        }
        warnCors(src, lastErr);
        return null;
    })();
    trimCache.set(src, p);
    return p;
}

// One uniform card per brand. The padding is the same for every logo; the (trimmed) logo fills the padded box
// with object-contain, so it reaches the padding on top/bottom or left/right.
function BrandTile({ brand }) {
    const [failed, setFailed] = useState(false);
    const [loaded, setLoaded] = useState(false);   // the original (lazy) image has loaded
    const [trimmed, setTrimmed] = useState(null);  // data URL of the trimmed logo, if trimming worked
    const [ready, setReady] = useState(false);     // trimming settled: show the logo
    const name = brand.brand_name;
    const src = resizedImageUrl(brand.brand_image, { width: 480 });

    // A new logo URL (brand updated its logo) must retry loading even if the old one had failed.
    useEffect(() => { setFailed(false); setLoaded(false); setTrimmed(null); setReady(false); }, [src]);

    // Trim only once the visible image has loaded, so lazy loading still decides when work happens.
    // The logo stays hidden until trimming settles (max 1.5 s), so it never visibly jumps from the
    // untrimmed size to the trimmed size.
    useEffect(() => {
        if (!loaded) return undefined;
        let alive = true;
        const giveUp = setTimeout(() => { if (alive) setReady(true); }, 1500);
        getTrimmedLogo(src).then((url) => {
            if (!alive) return;
            if (url) setTrimmed(url);
            setReady(true);
        });
        return () => { alive = false; clearTimeout(giveUp); };
    }, [loaded, src]);

    return (
        <Link
            to={`/brand/${encodeURIComponent(name)}`}
            state={{ brandImage: brand.brand_image || null }}
            aria-label={name}
            title={name}
            className="flex aspect-square min-w-0 items-center justify-center overflow-hidden rounded-2xl border bg-white p-1.5 outline-none transition-shadow duration-150 hover:shadow-md focus-visible:ring-2 focus-visible:ring-[#0B7285] active:scale-[0.97] sm:aspect-[4/3] sm:p-2.5"
            style={{ borderColor: HAIR }}
        >
            {failed ? (
                <span className="line-clamp-2 px-1 text-center text-[10px] font-extrabold uppercase leading-tight tracking-wide sm:text-[11px]" style={{ color: INK }}>{name}</span>
            ) : (
                // The padded content box. The img is pinned to all four of its edges, so object-contain always
                // has the full padded area to fill, whatever the image's natural size.
                <span className="relative block h-full w-full">
                    <img
                        src={trimmed || src}
                        alt={`${name} logo`}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        draggable={false}
                        onLoad={() => setLoaded(true)}
                        onError={() => { if (trimmed) setTrimmed(null); else setFailed(true); }}
                        className={`absolute inset-0 h-full w-full rounded object-contain object-center transition-opacity duration-200 motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
                    />
                </span>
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
                        <div key={i} className="aspect-square animate-pulse rounded-2xl bg-slate-100 sm:aspect-[4/3]" />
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
                            className="grid w-full shrink-0 snap-center grid-cols-4 content-start gap-2.5 sm:grid-cols-8 sm:gap-3"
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