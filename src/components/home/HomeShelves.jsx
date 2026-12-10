// components/home/HomeShelves.jsx — Deal of the Day, Featured picks, Limited stock, New arrivals.
// The server (catalog_home_sections) decides what is in each shelf: paid products first (labelled
// "Sponsored"), then honest organic fill. Every card carries a "reason", so nothing is padded silently.
// A shelf with too few cards is dropped by the server; products stay reachable in the main feed below.
//
// How paid products look (the seller preview in Growth Center > Promote mirrors this exactly):
//   * Featured picks  : open to any number of sellers. Sponsored cards lead the row in the order the server returns
//                       them (highest bid per hour first), each with a dark "Sponsored" badge, then the organic picks.
//   * Deal of the Day : the top shelf on Home (most-seen spot) with LIMITED seats. Same card, but every sponsored card
//                       here gets an orange border and an orange "Deal of the Day" badge on a warm highlighted shelf.
//   * Other shelves   : unchanged.
// Order is decided by the server (catalog_home_sections); this component never re-sorts.
// Product images sit on a white background in every shelf card.
//
// PRICE (seller's basis, shown as a quantity, "from" on its own line):
// - The card's `price` is keyed to the seller's basis: per Pack, or per Master Pack when a master pack exists.
// - We show ONLY that final price, labelled with how many units it covers, same labels as HomeProductFeed:
//     1 pack = 10 Pc            ->  ₹120 /10 Pc
//     1 master pack = 100 Pc    ->  ₹1,200 /100 Pc
//     pack of 1 unit            ->  ₹12 /Pc
//   Without a unit it reads "/Pack" or "/M Pack".
// - Organic cards show a small "from" on its own line above the price; sponsored cards show an exact price, so no "from".
// - The GST toggle (includeGst) switches incl./excl., exactly like the feed.
// - Needs on each shelf item (from catalog_home_sections): price, gst_percent, master_pack_size, pack_size, unit.
//   Fallbacks: lowest_price_pack_size / lowest_price_unit / units_per_master_pack.
//
// PIN / FOLLOW:
// - Plain pin (same look + animation as the feed rows) at the TOP-RIGHT of the image; badges stay top-left.
// - The pin is a SIBLING of the card's <Link> (a button inside a link is invalid and would open the product).
// - State is NOT kept here: `isPinned(item)` / `onTogglePin(item)` come from HomeProductFeed
//   (pinnedNow / handleToggleFollow), so shelf pins behave exactly like feed-row pins.
//
// AFTER DEAL OF THE DAY:
// - `afterDeal` (a node, e.g. the "Shop Top Brands" card) is rendered right after the Deal of the Day shelf.
//   If the server returned no Deal shelf, it is rendered first (top of the shelves). If there are no shelves
//   at all, it is rendered on its own.
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { Flame, Sparkles, Timer, Star } from "lucide-react";
import { useHomeFilters } from "../../context/HomeFiltersContext.jsx";
import { resizedImageUrl } from "../../utils/imageUrl";
import { deriveDisplayPrices, hasOuterPack } from "../../shared/packUnits.js";
import ShelfPinButton from "./ShelfPinButton.jsx";

const SHELF_ICON = { deal: Flame, featured: Star, limited: Timer, new: Sparkles };

// Chip colour by what the reason says.
function reasonTone(reason) {
    const r = String(reason || "").toLowerCase();
    if (r.includes("below")) return { bg: "#E7F6EE", fg: "#12794A" };
    if (r.includes("only") || r.includes("low")) return { bg: "#FDECEA", fg: "#B3261E" };
    if (r === "new" || r.includes("recent")) return { bg: "#E6F3F5", fg: "#0B5563" };
    return { bg: "#F1F4F6", fg: "#34414A" };
}

const inr = (n) => (Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

const UNIT_SHORT = {
    pieces: "Pc", piece: "Pc", kg: "Kg", grams: "G", gram: "G",
    litres: "L", litre: "L", millilitres: "ml", millilitre: "ml",
    dozen: "doz", tons: "T", ton: "T",
};

// "Litres" -> "L", "Pieces" -> "Pc", ... Unknown units are returned unchanged.
function shortUnit(unit) {
    if (!unit) return "";
    return UNIT_SHORT[String(unit).trim().toLowerCase()] || String(unit);
}

// 10 -> "10", 1000 -> "1,000", 0.5 -> "0.5"
function fmtQty(n) {
    return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 3 });
}

// The ONE price to show: the seller's basis (master pack if one exists, otherwise pack),
// with a label saying how many units that price covers ("10 Pc", "100 Pc", "Pc").
function finalPrice(item, includeGst) {
    const price = Number(item.price);
    if (!(price > 0)) return null;

    const gst = Number(item.gst_percent) || 0;
    const shown = includeGst ? price : price / (1 + gst / 100);

    const packSize = item.pack_size ?? item.lowest_price_pack_size;
    const masterPackSize = item.master_pack_size ?? item.units_per_master_pack;
    const unit = item.unit ?? item.lowest_price_unit ?? null;

    const { perPack, perMasterPack } = deriveDisplayPrices(shown, packSize, masterPackSize);
    const outer = hasOuterPack(masterPackSize);
    const packQty = Number(packSize) > 0 ? Number(packSize) : 1;
    const masterQty = outer ? packQty * Number(masterPackSize) : null;

    const value = outer ? perMasterPack : perPack;
    const qty = outer ? masterQty : packQty;
    const short = shortUnit(unit);

    let label;
    if (unit) label = qty === 1 ? short : `${fmtQty(qty)} ${short}`;
    else label = outer ? "M Pack" : "Pack";

    return { value: value != null ? value : shown, label };
}

const itemHref = (item) => `/brand-item/${encodeURIComponent(item.slug || item.id)}/sellers`;

// The id the feed's pin system keys on (the brand-item id, same as feed rows).
const pinIdOf = (item) => item.brand_item_id ?? item.id;

function Card({ item, includeGst, priority, deal: inDeal = false, isPinned, onTogglePin }) {
    const deal = inDeal && !!item.sponsored; // highlight only the paid card, not the organic ones beside it
    const fp = finalPrice(item, includeGst);
    const tone = reasonTone(item.reason);

    const pinTarget = { id: pinIdOf(item) };
    const pinned = !!isPinned?.(pinTarget);

    return (
        // Wrapper only carries what the Link used to (width, shrink, snap). The Link fills it,
        // so the card itself looks exactly as before.
        <div className="relative flex w-[158px] shrink-0 snap-start sm:w-[190px]">
            <Link
                to={itemHref(item)}
                rel={item.sponsored ? "sponsored" : undefined}
                aria-label={`${item.name}${item.sponsored ? ", sponsored" : ""}.${fp ? ` From ₹${inr(fp.value)} per ${fp.label}.` : ""}`}
                className={`group flex w-full flex-col overflow-hidden rounded-2xl border bg-white outline-none transition-shadow hover:shadow-md focus-visible:ring-2 ${deal ? "border-2 shadow-[0_8px_20px_-12px_rgba(222,50,7,.7)] focus-visible:ring-[#de3207]" : "focus-visible:ring-[#0B7285]"}`}
                style={{ borderColor: deal ? "#de3207" : "rgba(20,27,34,.09)" }}
            >
                <div className="relative aspect-square w-full border-b border-slate-100 bg-white">
                    {item.image && (
                        <img
                            src={resizedImageUrl(item.image, { width: 400 })}
                            alt=""
                            loading={priority ? "eager" : "lazy"}
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="absolute inset-0 h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                    )}
                    {item.sponsored && !deal && (
                        <span className="absolute left-1.5 top-1.5 rounded-full bg-black/65 px-2 py-[2px] text-[9.5px] font-bold uppercase tracking-wide text-white">Sponsored</span>
                    )}
                    {item.sponsored && deal && (
                        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[#de3207] px-2 py-[3px] text-[9.5px] font-extrabold uppercase tracking-wide text-white">
                            <Flame className="h-3 w-3" strokeWidth={2.6} aria-hidden="true" />Deal of the Day
                        </span>
                    )}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-2.5">
                    {item.reason && !item.sponsored && (
                        <span className="self-start rounded-md px-1.5 py-[2px] text-[10.5px] font-bold" style={{ background: tone.bg, color: tone.fg }}>{item.reason}</span>
                    )}
                    <p className="line-clamp-2 text-[12.5px] font-bold leading-snug text-slate-900">{item.name}</p>
                    {item.brand_name && <p className="truncate text-[11px] text-slate-500">{item.brand_name}</p>}
                    {item.sponsored && deal && <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#de3207]">Sponsored</span>}
                    <div className="mt-auto pt-1">
                        {fp && (
                            <>
                                {!item.sponsored && (
                                    <p className="text-[10px] font-semibold uppercase leading-tight tracking-wider text-slate-500">from</p>
                                )}
                                <p className="flex flex-wrap items-baseline gap-x-1 leading-tight">
                                    <span className="whitespace-nowrap text-[15px] font-extrabold tabular-nums text-slate-900">₹{inr(fp.value)}</span>
                                    <span className="whitespace-nowrap text-[10.5px] font-semibold tracking-wide text-slate-500">/{fp.label}</span>
                                </p>
                            </>
                        )}
                        <p className="text-[10.5px] text-slate-500">
                            {includeGst ? "incl." : "excl."} GST{item.sponsored && item.shop_name ? ` · ${item.shop_name}` : ""}
                        </p>
                    </div>
                </div>
            </Link>

            {/* Top-right corner of the image; badges are top-left so they never collide.
                right/top 1.5 + the card's 1px border keeps it inside the image area. */}
            {onTogglePin && (
                <ShelfPinButton
                    className="absolute right-1 top-1 z-20"
                    pinned={pinned}
                    onToggle={() => onTogglePin(pinTarget)}
                />
            )}
        </div>
    );
}

function Shelf({ shelf, includeGst, first, isPinned, onTogglePin }) {
    const Icon = SHELF_ICON[shelf.key] || Star;
    const items = shelf.items || [];
    const isDeal = shelf.key === "deal";
    return (
        <section
            aria-labelledby={`shelf-${shelf.key}`}
            className={isDeal ? "mx-2.5 my-3 rounded-2xl px-2.5 py-3 sm:mx-3 sm:px-3" : "px-2.5 py-3 sm:px-3"}
        >
            <div className="mb-2 flex items-baseline justify-between gap-2 px-0.5">
                <h2 id={`shelf-${shelf.key}`} className="flex items-center gap-1.5 text-[17px] font-extrabold leading-tight tracking-tight text-slate-900">
                    <Icon className="h-4 w-4 text-[#de3207]" strokeWidth={2.4} aria-hidden="true" />
                    {shelf.title}
                </h2>
                {shelf.subtitle && <span className="text-[11px] font-semibold text-slate-400">{shelf.subtitle}</span>}
            </div>
            <div className="flex snap-x gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-3">
                {items.map((it, i) => (
                    <Card
                        key={`${it.submission_id}-${it.booking_id || "o"}`}
                        item={it}
                        includeGst={includeGst}
                        priority={first && i < 3}
                        deal={isDeal}
                        isPinned={isPinned}
                        onTogglePin={onTogglePin}
                    />
                ))}
            </div>
        </section>
    );
}

// Real loading state (data is genuinely being fetched), so this one keeps its pulse.
function ShelfSkeleton() {
    return (
        <section className="px-2.5 py-3 sm:px-3" aria-hidden="true">
            <div className="mb-2 h-4 w-32 animate-pulse rounded bg-slate-100" />
            <div className="flex gap-2.5 overflow-hidden">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[230px] w-[158px] shrink-0 animate-pulse rounded-2xl bg-slate-100 sm:w-[190px]" />)}
            </div>
        </section>
    );
}

export default function HomeShelves({ shelves, loading, isPinned, onTogglePin, afterDeal = null }) {
    const { includeGst } = useHomeFilters();

    // No shelves (yet): skeleton while loading, otherwise just the extra block (brands) if there is one.
    if (!shelves?.length) return loading ? <ShelfSkeleton /> : (afterDeal || null);

    // Right after the Deal of the Day shelf; with no Deal shelf, at the very top.
    const dealIdx = shelves.findIndex((s) => s.key === "deal");
    const insertAt = dealIdx >= 0 ? dealIdx + 1 : 0;

    return (
        <>
            {insertAt === 0 && afterDeal}
            {shelves.map((s, i) => (
                <Fragment key={s.key}>
                    <Shelf
                        shelf={s}
                        includeGst={includeGst}
                        first={i === 0}
                        isPinned={isPinned}
                        onTogglePin={onTogglePin}
                    />
                    {insertAt === i + 1 && afterDeal}
                </Fragment>
            ))}
        </>
    );
}