// components/home/AdBannerBlock.jsx — PAID banner placements on Home (bought in Growth Center > Promote).
//
// Principles
//  * The banner is always shown IN FULL at its own ratio (never cropped, never stretched across a huge desktop width).
//  * One card design everywhere: image, small "Sponsored" tag, shop name, one link. The whole card is tappable.
//  * Spare room on desktop is filled with ORGANIC tiles (`fillers`, e.g. categories), never with other ads.
//
//   home_hero  (16:9, one at a time, rotating)
//       phone / tablet  full-width card
//       desktop (3+ feed columns)  banner at a fixed comfortable height (~250-350px) + "Featured ranges" panel beside it
//                                  (always a 2 x 2 grid of true 16:9 tiles, or one row of two when fewer exist)
//   home_duo   (4:3, 2 ads)   home_strip (1:1, 3 ads)
//       phone  swipe row with big cards (next one peeks), so text stays readable
//       wide   grid that matches the feed's column count: ads first, organic tiles fill the remaining cells
//
// Props: `columns` = the feed's current column count (from HomeProductFeed). `fillers` = admin group banners (organic images)
// that fill spare room beside the ads; `onFiller(banner)` opens that group's variants view.
// `preview` + `compact` (seller live preview) render non-clickable phone-layout cards with dashed "another advertiser" slots.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { resizedImageUrl } from "../../utils/imageUrl";
import { pickImage } from "./bannerShapes.js";

const RATIO = { home_hero: 16 / 9, home_duo: 4 / 3, home_strip: 1 };
const MAX = { home_hero: 3, home_duo: 2, home_strip: 3 };
// Banners per ROW, fixed by the layout: hero 1, spotlight pair 2, square tiles 3.
export const PER_ROW = { home_hero: 1, home_duo: 2, home_strip: 3 };
const AUTOPLAY_MS = 5500;
const HERO_H = "clamp(250px, 23vw, 350px)"; // desktop hero banner height; width follows from 16:9

// Where a tap goes: the advertiser's own shop, or the product the seller chose.
export function adHref(ad) {
    const l = ad?.creative?.link;
    if (l?.type === "brand_item" && l.brand_item_id) return `/brand-item/${encodeURIComponent(l.brand_item_id)}/sellers`;
    const slug = l?.shop_slug || ad?.shop_slug;
    return slug ? `/seller/${encodeURIComponent(slug)}` : "/home";
}
export const adCta = (ad) => (ad?.creative?.link?.type === "brand_item" ? "View product" : "Visit store");

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-[#de3207] focus-visible:ring-offset-2";
const initialOf = (ad) => (ad.shop_name || "S").trim().charAt(0).toUpperCase();
const adLabel = (ad) => `Sponsored: ad from ${ad.shop_name || "a seller"}${ad.creative?.alt ? `: ${ad.creative.alt}` : ""}`;
const clamp = (n) => ({ display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical", overflow: "hidden" });
const STRETCH = "after:absolute after:inset-0 after:content-['']";

/* ---------------- shared pieces ---------------- */

// Link that stretches over the whole (relative) card; inert in the seller preview.
function StretchLink({ preview, ad, className, children }) {
    if (preview) return <span className={className}>{children}</span>;
    return <Link to={adHref(ad)} rel="sponsored" aria-label={adLabel(ad)} className={`${className} ${STRETCH}`}>{children}</Link>;
}

// Shop logo for the caption. Falls back to the initial letter if there is no logo or it fails to load.
const logoOf = (ad) =>
    ad?.shop_logo_url || ad?.logo_url || ad?.shop_logo || ad?.creative?.logo_url || null;

function AdLogo({ ad, size = 28 }) {
    const src = logoOf(ad);
    console.log(src);

    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [src]);

    const box = { width: size, height: size };
    if (!src || failed) {
        return (
            <span aria-hidden="true" style={box}
                className="flex shrink-0 items-center justify-center rounded-full bg-[#FFF1E6] text-[12px] font-extrabold text-[#C44705] ring-1 ring-black/5">
                {initialOf(ad)}
            </span>
        );
    }
    return (
        <span aria-hidden="true" style={box} className="relative block shrink-0 overflow-hidden rounded-full bg-white">
            <img
                src={resizedImageUrl(src, { width: 128 })}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                draggable={false}
                onError={() => setFailed(true)}
                className="h-full w-full object-cover"
            />
        </span>
    );
}

function Media({ ad, pick, width, priority, className = "", style, ratio }) {
    // `ratio` locks the shape with the padding technique, so a stretching grid / flex parent can never change it.
    const box = ratio ? { height: 0, paddingTop: `${100 / ratio}%`, ...style } : style;
    return (
        <div className={`relative w-full overflow-hidden bg-[#F4F5F6] ${className}`} style={box}>
            <img
                src={resizedImageUrl(pick.url, { width })}
                alt={ad.creative?.alt || ad.shop_name || ""}
                loading={priority ? "eager" : "lazy"}
                decoding="async"
                referrerPolicy="no-referrer"
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
            />
        </div>
    );
}

// Under every banner: who it is (logo + name), a clear "Sponsored" label, and one action.
// The label lives here, never on top of the picture.
function Caption({ ad, preview }) {
    return (
        <div className="flex min-h-[52px] items-center justify-between gap-2 px-3 py-2">
            <span className="flex min-w-0 items-center gap-1">
                <AdLogo ad={ad} size={36} />
                <span className="flex min-w-0 flex-col justify-center leading-none">
                    <span className="truncate text-[13px] font-bold leading-[1.1] text-slate-900">{ad.shop_name || "Seller"}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase leading-none tracking-wide text-slate-400">
                        <span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full bg-slate-300" />
                        Sponsored
                    </span>
                </span>
            </span>
            <StretchLink preview={preview} ad={ad} className={`inline-flex shrink-0 items-center gap-0.5 rounded text-[12px] font-extrabold text-[#C44705] ${FOCUS}`}>
                {adCta(ad)} <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.8} />
            </StretchLink>
        </div>
    );
}

function Head({ title }) {
    return (
        <div className="mb-2 flex items-baseline justify-between gap-2 px-0.5">
            <h2 className="text-[15px] font-extrabold leading-tight tracking-tight text-slate-900">{title}</h2>
            <span className="text-[11px] font-semibold text-slate-400">Sponsored</span>
        </div>
    );
}

function Ghost({ ratio, label = "Another advertiser" }) {
    return (
        <div aria-hidden="true" className="flex w-full items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-2 text-center text-[11px] font-bold text-slate-400" style={{ aspectRatio: String(ratio) }}>
            {label}
        </div>
    );
}

// Organic card (an admin group banner) that fills spare room in a row. Same shape as the ad cards, calmer look.
function Filler({ b, placement, onOpen }) {
    if (b.placeholder) { // seller preview: stands for one of our own product-range banners
        return (
            <div aria-hidden="true" className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <span className="relative block w-full bg-slate-50" style={{ height: 0, paddingTop: `${100 / RATIO[placement]}%` }}>
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-slate-400">Featured range</span>
                </span>
                <span className="flex min-h-[44px] items-center px-3 py-2 text-[12px] font-semibold text-slate-400">Our product range</span>
            </div>
        );
    }
    const pick = pickImage(b, RATIO[placement]);
    if (!pick) return null;
    const n = Number(b.variant_count) || 0;
    return (
        <button
            type="button"
            onClick={() => onOpen?.(b)}
            aria-label={`${b.name}${n ? `, ${n} variants` : ""}. View all variants`}
            className={`group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition hover:shadow-md ${FOCUS}`}
        >
            <span className="relative block w-full overflow-hidden bg-[#F4F5F6]" style={{ height: 0, paddingTop: `${100 / RATIO[placement]}%` }}>
                <img src={resizedImageUrl(pick.url, { width: WIDTH[placement] })} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false}
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
            </span>
            <span className="flex min-h-[44px] items-center justify-between gap-2 px-3 py-2">
                <span className="truncate text-[13px] font-bold text-slate-800">{b.name}</span>
                <span className="shrink-0 text-[12px] font-semibold text-slate-500">{n ? `${n} variants` : "View"}</span>
            </span>
        </button>
    );
}

// Seller preview, desktop grid: a dashed card the same shape as an ad card.
function GhostCard({ placement }) {
    return (
        <div aria-hidden="true" className="flex h-full flex-col overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50">
            <span className="relative block w-full" style={{ height: 0, paddingTop: `${100 / RATIO[placement]}%` }}>
                <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-slate-400">Another advertiser</span>
            </span>
            <span className="min-h-[44px]" />
        </div>
    );
}

/* ---------------- hero (home_hero) ---------------- */
// "Featured ranges": ALWAYS a 2-column grid of true 16:9 tiles. 4 tiles = 2 x 2, fewer = one row of two.
// The columns are set inline and each tile locks its own 16:9 shape (padding technique), so no stylesheet rule and
// no stretching grid/flex parent can ever turn this into one column or change a tile's shape. The real Home and the
// seller's live preview both render exactly this component.
const TILE_PAD = `${(100 * 9) / 16}%`; // 16:9 -> 56.25%
const ASIDE_GRID = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, alignContent: "start", width: "100%" };

function AsideTile({ b, pick, onOpen }) {
    if (!pick) { // placeholder (seller preview, or a range without a usable image)
        return (
            <div aria-hidden="true" className="relative block w-full min-w-0 overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50" style={{ height: 0, paddingTop: TILE_PAD }}>
                <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-slate-400">Featured range</span>
            </div>
        );
    }
    return (
        <button type="button" onClick={() => onOpen?.(b)} aria-label={`${b.name}. View all variants`}
            className={`group block w-full min-w-0 overflow-hidden rounded-xl bg-[#F4F5F6] p-0 text-left ${FOCUS}`}>
            <span className="relative block w-full overflow-hidden" style={{ height: 0, paddingTop: TILE_PAD }}>
                <img src={resizedImageUrl(pick.url, { width: 640 })} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false}
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-7 text-left text-[12.5px] font-bold leading-snug text-white" style={clamp(1)}>{b.name}</span>
            </span>
        </button>
    );
}

function HeroAside({ items, onOpen }) {
    const n = items.length >= 4 ? 4 : 2;
    return (
        <aside aria-label="Featured ranges" className="flex min-w-0 flex-col">
            <p className="mb-2 text-[13px] font-extrabold tracking-tight text-slate-900">Featured ranges</p>
            <div style={ASIDE_GRID}>
                {items.slice(0, n).map(({ b, pick }) => <AsideTile key={b.group_id} b={b} pick={pick} onOpen={onOpen} />)}
            </div>
        </aside>
    );
}

function Hero({ items, priority, preview, compact, total, columns, fillers, onFiller }) {
    const scroller = useRef(null);
    const [idx, setIdx] = useState(0);
    const paused = useRef(false);
    const many = items.length > 1;
    const loop = many && !preview;                 // clone of slide 1 at the end, only for the live carousel
    const slides = loop ? [...items, items[0]] : items;
    const dots = Math.max(total || items.length, items.length);
    const wide = !compact && columns >= 3;
    // (asideItems / aside lines stay exactly as they are)

    const asideItems = !wide ? [] : preview
        ? Array.from({ length: 4 }).map((_, i) => ({ b: { group_id: `ph${i}` }, pick: null }))
        : (fillers || []).map((b) => ({ b, pick: pickImage(b, 16 / 9) })).filter((x) => x.pick);
    const aside = asideItems.length >= 2;

    const go = useCallback((i, behavior = "smooth") => {
        const el = scroller.current;
        if (el) el.scrollTo({ left: i * el.clientWidth, behavior });
    }, []);

    const onScroll = () => {
        const el = scroller.current;
        if (!el || !el.clientWidth) return;
        const raw = Math.round(el.scrollLeft / el.clientWidth);
        // Landed on the clone: jump back to the real first slide instantly (identical picture, so nothing is seen).
        if (loop && el.scrollLeft >= items.length * el.clientWidth - 1) {
            el.scrollTo({ left: 0, behavior: "instant" });
            setIdx(0);
            return;
        }
        const i = raw % items.length;
        setIdx((cur) => (cur === i ? cur : i));
    };

    useEffect(() => {
        if (!many || preview) return undefined;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
        const t = setInterval(() => {
            if (paused.current || document.visibilityState !== "visible") return;
            const el = scroller.current;
            if (!el || !el.clientWidth) return;
            go(Math.round(el.scrollLeft / el.clientWidth) + 1); // always one step to the right, never back
        }, AUTOPLAY_MS);
        return () => clearInterval(t);
    }, [many, preview, go]);

    useEffect(() => { if (idx >= items.length) { setIdx(0); scroller.current?.scrollTo({ left: 0, behavior: "instant" }); } }, [items.length, idx]);

    const step = (d) => {
        const el = scroller.current;
        if (!el) return;
        if (d > 0) { go(Math.round(el.scrollLeft / (el.clientWidth || 1)) + 1); return; }
        // "Previous" on the first ad: hop (unseen) to the clone, then slide one step to the last real ad.
        if (idx === 0 && loop) {
            go(items.length, "instant");
            requestAnimationFrame(() => go(items.length - 1));
            return;
        }
        go(Math.max(idx - 1, 0));
    };
    const mediaStyle = wide ? { height: "var(--h)" } : { aspectRatio: "16 / 9" };

    const card = (
        <div
            className="group relative min-w-0 overflow-hidden rounded-2xl border border-[#de3207]/25 bg-white shadow-[0_8px_22px_-14px_rgba(222,50,7,0.55)]"
            style={wide ? { width: "100%", maxWidth: "calc(var(--h) * 16 / 9)", justifySelf: aside ? "stretch" : "center" } : undefined}
            onMouseEnter={() => { paused.current = true; }}
            onMouseLeave={() => { paused.current = false; }}
            onFocus={() => { paused.current = true; }}
            onBlur={() => { paused.current = false; }}
            onTouchStart={() => { paused.current = true; }}
            onTouchEnd={() => { setTimeout(() => { paused.current = false; }, 4000); }}
        >
            <div
                ref={scroller}
                onScroll={onScroll}
                className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                aria-roledescription={many ? "carousel" : undefined}
            >
                {slides.map((it, i) => {
                    const isClone = loop && i === items.length;
                    return (
                        <div
                            key={isClone ? `${it.ad.booking_id}-clone` : it.ad.booking_id}
                            className="relative w-full shrink-0 snap-center"
                            role={many ? "group" : undefined}
                            aria-label={many ? `Ad ${(i % items.length) + 1} of ${items.length}` : undefined}
                            aria-hidden={isClone ? true : undefined}
                            inert={isClone ? true : undefined}   // the clone can't be tabbed to or clicked
                        >
                            <Media ad={it.ad} pick={it.pick} width={1280} priority={priority && i === 0} style={mediaStyle} />
                            <Caption ad={it.ad} preview={preview} />
                        </div>
                    );
                })}
            </div>

            {/* dots + arrows float over the picture, above the stretched link */}
            {dots > 1 && (
                <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={mediaStyle}>
                    {!preview && !compact && many && (
                        <>
                            <button type="button" aria-label="Previous ad" onClick={() => step(-1)} className={`pointer-events-auto absolute left-2 top-1/2 hidden h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-md ring-1 ring-black/5 transition hover:bg-white md:flex ${FOCUS}`}>
                                <ChevronLeft className="h-5 w-5" strokeWidth={2.4} />
                            </button>
                            <button type="button" aria-label="Next ad" onClick={() => step(1)} className={`pointer-events-auto absolute right-2 top-1/2 hidden h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-md ring-1 ring-black/5 transition hover:bg-white md:flex ${FOCUS}`}>
                                <ChevronRight className="h-5 w-5" strokeWidth={2.4} />
                            </button>
                        </>
                    )}
                    <div className="pointer-events-auto absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/35 px-2 py-1 backdrop-blur-sm" role="group" aria-label="Choose ad">
                        {Array.from({ length: dots }).map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                aria-label={`Show ad ${i + 1}`}
                                aria-current={i === idx}
                                disabled={i >= items.length}
                                onClick={() => go(i)}
                                className="h-1.5 rounded-full transition-all"
                                style={{ width: i === idx ? 16 : 6, background: i === idx ? "#fff" : "rgba(255,255,255,0.55)" }}
                            />
                        ))}
                    </div>
                </div>
            )}
        </div>
    );

    return (
        <div>
            {wide ? (
                <div style={{ containerType: "inline-size", width: "100%" }}>
                    {/* With the side panel, the hero height is tied to the width so the banner and the 2x2 of 16:9 tiles end together. */}
                    <div className="grid items-start gap-4" style={{ "--h": aside ? "clamp(240px, calc(28cqw - 10px), 400px)" : HERO_H, gridTemplateColumns: aside ? "calc(var(--h) * 16 / 9) minmax(0, 1fr)" : "minmax(0, 1fr)" }}>
                        {card}
                        {aside && <HeroAside items={asideItems} onOpen={onFiller} />}
                    </div>
                </div>
            ) : card}
            {preview && dots > 1 && <p className="mt-1 text-center text-[10px] font-semibold text-slate-500">Ad 1 of {dots} · rotates automatically</p>}
        </div>
    );
}

/* ---------------- duo (home_duo) and strip (home_strip) ---------------- */
const TITLE = { home_duo: "Spotlight", home_strip: "Sponsored stores" };
const WIDTH = { home_duo: 800, home_strip: 520 };

// Phone swipe-row width: big enough to read, with the next card peeking so people know to swipe.
function phoneBasis(placement, count) {
    if (placement === "home_duo") return count <= 1 ? "basis-full" : "basis-[84%]";
    if (count <= 1) return "basis-[62%]";
    return "basis-[58%]";
}

function AdCard({ item, placement, preview }) {
    const { ad, pick } = item;
    return (
        <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[#de3207]/25 bg-white shadow-[0_8px_22px_-14px_rgba(222,50,7,0.55)] transition-shadow duration-200 hover:shadow-[0_12px_28px_-14px_rgba(222,50,7,0.7)]">
            <Media ad={ad} pick={pick} width={WIDTH[placement]} priority={false} ratio={RATIO[placement]} />
            <Caption ad={ad} preview={preview} />
        </div>
    );
}

function CardRow({ placement, items, preview, compact, ghosts, columns, fillers, onFiller }) {
    const per = PER_ROW[placement];
    const grid = !compact && columns >= per;
    const cols = Math.min(Math.max(columns, per), 3); // never more than 3 cards per row, each in its own true ratio
    const ghostN = preview ? ghosts : 0;
    const fill = !grid ? []
        : preview ? Array.from({ length: Math.max(0, cols - items.length - ghostN) }).map((_, i) => ({ group_id: `ph${i}`, placeholder: true }))
            : fillers?.length ? fillers.slice(0, Math.max(0, cols - items.length)) : [];

    if (grid) {
        return (
            <>
                <Head title={TITLE[placement]} />
                <div className="grid items-stretch gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {items.map((it) => <AdCard key={it.ad.booking_id} item={it} placement={placement} preview={preview} />)}
                    {Array.from({ length: ghostN }).map((_, i) => <GhostCard key={`g${i}`} placement={placement} />)}
                    {fill.map((b) => <Filler key={b.group_id} b={b} placement={placement} onOpen={onFiller} />)}
                </div>
            </>
        );
    }

    const count = items.length + (preview ? ghosts : 0);
    const cell = `${phoneBasis(placement, count)} min-w-0 shrink-0 snap-start`;
    return (
        <>
            <Head title={TITLE[placement]} />
            <div className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {items.map((it) => (
                    <div key={it.ad.booking_id} className={cell}>
                        <AdCard item={it} placement={placement} preview={preview} />
                    </div>
                ))}
                {Array.from({ length: preview ? ghosts : 0 }).map((_, i) => (
                    <div key={`g${i}`} className={cell}>
                        <Ghost ratio={RATIO[placement]} label={placement === "home_strip" ? "Open" : "Another advertiser"} />
                    </div>
                ))}
            </div>
        </>
    );
}

/* ---------------- block ---------------- */
export default function AdBannerBlock({ placement, ads, priority = false, preview = false, compact = false, lanes, ghosts = 0, columns = 1, fillers = null, onFiller }) {
    const ratio = RATIO[placement];
    console.log("AD PAYLOAD", ads);
    if (!ratio) return null;
    const items = (ads || [])
        .map((ad) => ({ ad, pick: pickImage({ images: ad.creative?.images || {} }, ratio) }))
        .filter((x) => x.pick)
        .slice(0, MAX[placement]);
    if (!items.length) return null;

    const body = placement === "home_hero"
        ? <Hero items={items} priority={priority} preview={preview} compact={compact} columns={columns} fillers={fillers} onFiller={onFiller} total={preview ? Math.max(items.length, Number(lanes) || MAX.home_hero) : items.length} />
        : <CardRow placement={placement} items={items} preview={preview} compact={compact} ghosts={ghosts} columns={columns} fillers={fillers} onFiller={onFiller} />;

    return (
        <section aria-label="Sponsored" className={preview ? "" : "px-2.5 py-3 sm:px-3"}>
            {body}
        </section>
    );
}