// components/home/HomeProductFeed.jsx
//
// PRICE BREAKDOWN + GST TOGGLE:
// - The seller's stored `price` is the source of truth, always keyed to
//   whatever basis that seller sells in (per Pack, or per Master Pack when
//   masterPackSize >= 1 — same convention as priceUnitLabel/packagingLabel
//   already used). From that single number we derive the other two prices:
//   unit price, pack price, and master-pack price (when applicable).
// - That stored price is GST-inclusive by convention (confirmed by seller
//   at listing time, using that same listing's gst_percent). A single
//   toggle — replacing the old static "X products" label — switches the
//   whole feed (rows + open seller dropdown) between showing GST-inclusive
//   and GST-exclusive prices. Exclusive is derived by reversing the GST
//   percent on the stored (inclusive) price: excl = incl / (1 + gst/100).
// - All of this is pure client-side arithmetic on numbers already present
//   in the row/seller payload (or, for the feed rows, one added field
//   `lowest_price_gst_percent` — see catalog_browse SQL), so toggling is
//   instant with no refetch.
//
// DUPLICATE-FETCH GUARD:
// - React 18 StrictMode (dev only) intentionally mounts every component
//   twice — mount, cleanup, mount — to help surface effect bugs. Without a
//   guard, that means this feed's main fetch effect fires twice back to
//   back on first load: fetch A starts, then almost immediately fetch B
//   starts too, setting loading=true again and hiding the rows fetch A
//   just rendered — visible as a "flicker" a moment after the page loads.
//   `lastRunRef` remembers the (category, q) key + timestamp of the last
//   run; if the exact same key shows up again within DUPLICATE_GUARD_MS,
//   it's treated as a spurious re-invocation and skipped, so only one
//   request actually goes out. A genuine category/search change always
//   produces a different key, so this never blocks real navigation.
//
// "SELL THIS PRODUCT" SELF-LISTING GUARD:
// - The CTA at the bottom of the seller dropdown used to show up
//   unconditionally once the sellers fetch settled — including for a
//   seller who already has their own listing for that exact product,
//   where "Sell this product" makes no sense (they're already selling
//   it). Fixed by reading `item.has_own_listing` straight off the feed
//   row instead of scanning the (wallet-filtered) sellers list — see
//   catalog_browse in fix_wallet_hidden_sellers.sql.
//
// FASTEST DELIVERY / MIN MOQ SORTING:
// - "Min MOQ" and "Fastest delivery" are sorted SERVER-SIDE, across the
//   FULL set of matching sellers for that product, by
//   catalog_brand_item_sellers. The page we fetch here is therefore already
//   correctly ordered; nothing is re-sorted in the browser for these two tabs.
// - "Best price" is still sorted client-side, over the loaded page only
//   (known, accepted limitation — slab/discount math is not in SQL).
// - The "Fastest delivery" tab only appears once we know the buyer's
//   destination city/state.
// - Refetching sellers ONLY happens when the buyer switches tabs, or when
//   their address becomes known after a dropdown was already open — never
//   silently in the background (exception: realtime updates).
//
// MOBILE FULL-WIDTH LAYOUT:
// - On mobile the feed wrapper bleeds edge-to-edge (`-mx-3` cancels a
//   parent's assumed `px-3`), no rounded card. The card look returns at `sm:`.
//
// SWIPE TO BUY:
// - Below `md`, each seller row in the dropdown is split in two columns:
//   seller info on the left, price block + a compact "Swipe to buy" slider
//   on the right. "Buy now" only renders from `md` up.
// - The slider is marked `data-swipe-buy` so useLenisPreventToggle's
//   capture-phase touch listeners leave its horizontal drag alone.
// - The dropdown closes as soon as a purchase starts (handleBuySeller).
//
// SELLER ROW PRICE LABELS + REALTIME RELIABILITY:
// - SellerPriceBlock / OwnListingPriceCell label prices exactly like the
//   product header's PriceBreakdown ("/Pc", "/10 Pc", "/50 Pc").
// - Realtime: header price only trusts the OPEN product's FULLY loaded list;
//   refreshLowest probes LOWEST_PROBE_SIZE sellers with a sequence guard;
//   the open dropdown silently reconciles after an in-place socket patch;
//   the out-of-order timestamp map is cleared on reconnect.
//
// LOGIN RETURN URL:
// - confirmLogin sends logged-out visitors to /login with
//   `state: { from: "<pathname><search>" }` so AuthPage returns them here.
//
// PROMOTION FLOW:
// - The own-listing price modal opens PromotionPlanModal (a PICKER only).
//   Done stages the selection; the modal's single slide-to-confirm saves
//   price and/or promotion together.
//
// PINNED-FIRST FEED + STICKY TOOLBAR:
// - Pinned (followed) products are ALWAYS listed first (server-side).
// - The `toolbar` prop + this component's Deliver-to / GST row form ONE
//   sticky block. No ancestor may have overflow-x:hidden.
//
// ACTION COLOURS:
// - GST switch = green, purchase actions = orange, "Sell this product" = blue.
//   Tokens live in the `C` object below.
//
// SELLER (SHOP) VIEW — THIS REVISION:
// - Opening a seller by URL (/seller/<slug> or ?shop=) now renders the SAME
//   rows as normal Home. Tapping a row opens the SAME dropdown, but it holds
//   ONLY that seller's offer (fetched via getOffer / fetchBrandItemSellerOffer),
//   and the seller's name / city are hidden (`shopMode`) since the
//   whole page is already that seller's. The row header drops the "from"
//   label (it's one seller's exact price, not a minimum).
// - The old ShopOfferStrip / handleShopBuy / handleShareProduct flow is gone.
//   "Share shop" at the top is unchanged.
//
// GROUP BANNERS — THIS REVISION:
// - Group rows without a price are no longer hidden by the "no visible
//   seller" filter (they never have a price of their own).
// - Banners are now also available in seller view.
// - A group is only pulled out of the grid if a banner block actually shows
//   it, so it can never disappear from both places.
// - The first banner block shows after the first section even if that
//   section isn't full (with 3 columns and PAGE_SIZE=12 it never filled).
//
// SELLER VIEW, ROUND 2:
// - In a seller's store the dropdown shows ShopOfferPanel: MOQ / Delivery /
//   Freight grid + that seller's price + a single "Buy now" button on ALL
//   screens (no swipe slider), and NO "Sell this product". The owner sees
//   Share + Edit listing instead of Buy now.
// - Variants view (?group=) now starts with GroupBannerGallery: banners of any
//   mix of 16:9 / 4:3 / 1:1 / 3:4 packed into justified rows, responsive.
//
// SKELETONS — THIS REVISION:
// - RowSkeleton now mirrors the real row (96px image, 3 columns). Added
//   BannerBlockSkeleton (while the banner plan loads) and SellerRowSkeleton
//   (inside the dropdown while sellers load).

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { useNavigate, useLocation, Link, useSearchParams, useParams } from "react-router-dom";
import Seo from "../Seo.jsx";
import FeedQuickActions from "./FeedQuickActions.jsx";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useMotionValue, useTransform, animate, useReducedMotion } from "framer-motion";
import { ChevronDown, Layers, ArrowLeft, Package, Info, Store, Share2, Pointer, ChevronsUp, X, FileText, ChevronRight, ShieldCheck, LayoutGrid, Loader2, Pencil, Truck, ArrowDown, ArrowUp, Lock, Zap, MapPin, Pin, Ban, Clock } from "lucide-react";
import useFollowedItems from "../../hooks/useFollowedItems";
import { fetchBrandItemsFeed, fetchBrandItemSellers, observePriceTrends, fetchProductSearchMerged, updateSellerProductSubmission, fetchBrandItemSellerOffer, fetchOrderConstraints, fetchShopInfo } from "../../utils/api";
import { useBuyerAddress } from "../../context/BuyerAddressContext.jsx";
import useInfiniteScrollSentinel from "../../hooks/useInfiniteScrollSentinel";
import ImageLightbox from "../ImageLightbox.jsx";
import PromotionPlanModal, { PromotionRow, savePromotionPlan, saveResultMessage } from "../seller/listingForm/PromotionPlanModal.jsx";
import BrandItemDetailModal from "../catalog/BrandItemDetailModal";

import useCategoryTree from "../../hooks/useCategoryTree.js"; // default import in your code: import useCategoryTree from ...
import { shortLabel } from "../../hooks/useCategories.js";
import StoreCheckoutBar from "./StoreCheckoutBar.jsx";
import SearchNotice from "./SearchNotice.jsx";
import ProductQA from "../qa/ProductQA.jsx";

import BuyNowModal from "../BuyNowModal";
import { shareProductLink } from "../../utils/share.js";
import { useSocket } from "../../context/SocketContext.jsx";
import { resizedImageUrl } from "../../utils/imageUrl";
import { useAuth } from "../../context/AuthContext.jsx";
// import DeliverToBar from "../shipping/DeliverToBar.jsx";
import { round2 } from "../../shared/packUnits.js";
import { checkLocationServiceable } from "../../shared/orderConstraints.js";
import { InlineWheelField } from "../seller/listingForm/PriceWheelPicker.jsx";
import EditListingModal from "../seller/listingForm/EditListingModal.jsx";
import { useLenis } from "../../providers/SmoothScrollProvider.jsx";
import { toBuyerSellerPayload } from "../../utils/buyerSellerPayload";
import ActiveViewStrip from "./ActiveViewStrip.jsx";
import { GroupBannerCard } from "./GroupBannerCarousel.jsx";
import GroupBannerBlock from "./GroupBannerBlock.jsx";
import useHomeBannerPlan from "../../hooks/useHomeBannerPlan";
import HomeAdsTop from "./HomeAdsTop.jsx";
import AdBannerBlock from "./AdBannerBlock.jsx";
import useLiveAds from "../../hooks/useLiveAds.js";
import { track } from "../../lib/analytics.js";
// import HomeCartButton from "./HomeCartButton.jsx";
import { useHomeFilters } from "../../context/HomeFiltersContext.jsx";
import OfferActions from "./OfferActions.jsx";
import NoResultsEnquiry from "./NoResultsEnquiry.jsx";

import useBrandLogo from "../../hooks/useBrandLogo";

const C = {
    ink: "#0B1116", muted: "#667077", primary: "#000000", secondary: "#000000",
    hair: "rgba(11,17,22,0.09)", hairSoft: "rgba(11,17,22,0.05)", imgBg: "#F4F5F6",
    // RAL 2009 traffic orange
    brand: "#de3207ff", brandDeep: "#C44705", brandInk: "#8F3200",
    brandTint: "#FFF3EB", brandTint2: "#FFE2D1", brandHair: "rgba(222,83,7,0.25)",
    // Action colours (Grow palette)
    buy: "#D8420F",        // Swipe to buy knob + Buy now buttons (--orange)
    buyDeep: "#D2400E",    // pressed / hover shade of buy
    sell: "#1E78D6",       // "Sell this product" (--blue)
    sellDeep: "#1666B8",   // hover shade of sell
    green: "#22A06B",      // GST switch ON (--green)
    greenInk: "#12794A",   // GST label ON (readable dark green)
};
const EASE = [0.16, 1, 0.3, 1];
// Fewer rows per page means fewer images requested on first paint (each
// row can carry a product image + a brand badge). Infinite scroll still
// tops the list up as the user scrolls.
const PAGE_SIZE = 12;
const SELLER_PAGE_SIZE = 30;

// A banner block is inserted after this many product ROWS (so 5 / 10 / 15 products on 1 / 2 / 3 columns).
const SECTION_ROWS = 6;

// How many sellers the header-price refresh looks at (price_asc). More than
// 1 so an out-of-stock cheapest seller doesn't hide an in-stock one.
const LOWEST_PROBE_SIZE = 10;
// After a realtime in-place patch, wait this long then silently re-sync the
// open dropdown with the server (picks up slabs/discounts the patch lacked).
const RECONCILE_DELAY_MS = 800;
const DEBOUNCE_MS = 250;
// See "DUPLICATE-FETCH GUARD" note above.
const DUPLICATE_GUARD_MS = 300;

// How long the feed (items + scroll position) is remembered while a variants view is open.
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;

const OFFER_CACHE_MS = 15000;
const SHOP_REFRESH_DELAY_MS = 400;

const FOLLOW_TIP_KEY = "bbm_follow_tip_dismissed_v1";

const EMPTY = [];

function readFlag(k) { try { return localStorage.getItem(k) === "1"; } catch { return false; } }
function writeFlag(k) { try { localStorage.setItem(k, "1"); } catch { /* private mode */ } }

// Tap-hint: dismissed => hidden for the rest of TODAY (local day), shows again tomorrow.
// For "never show again", store "1" instead of dayStamp().
const HINT_KEY = "bbm_tap_hint_day_v1";
const dayStamp = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
// NOTE: this used to read the literal string "HINT_KEY" (a typo), so the hint never stayed dismissed.
function readHintDismissedToday() { try { return localStorage.getItem(HINT_KEY) === dayStamp(); } catch { return false; } }
function writeHintDismissedToday() { try { localStorage.setItem(HINT_KEY, dayStamp()); } catch { /* private mode */ } }

const DEBUG_RT = false;
const rtLog = (...args) => { if (DEBUG_RT) console.log("[RT]", ...args); };

// Deterministic-but-fake price per item, so it doesn't jump around on
// re-render — never derived from the real price, purely cosmetic.
function dummyPriceFor(seed) {
    const str = String(seed || "x");
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return 199 + (h % 4300);
}

function inr(n) {
    const val = Number(n) || 0;
    return val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

const UNIT_SHORT = {
    pieces: "Pc",
    piece: "Pc",
    kg: "Kg",
    grams: "G",
    gram: "G",
    litres: "L",
    litre: "L",
    millilitres: "ml",
    millilitre: "ml",
    dozen: "doz",
    tons: "T",
    ton: "T",
};

// "Litres" -> "L", "Pieces" -> "pc", ... Unknown units are returned unchanged.
function shortUnit(unit) {
    if (!unit) return "";
    return UNIT_SHORT[String(unit).trim().toLowerCase()] || String(unit);
}

// 10 -> "10", 1000 -> "1,000", 0.5 -> "0.5" (max 3 decimals, no trailing zeros)
function fmtQty(n) {
    return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 3 });
}

// Same slab/discount resolution logic as BuyNowModal.js — kept in sync
// on purpose so "how much you'll actually pay" never disagrees between
// the feed dropdown and the checkout modal.
function resolveSlabUnitPrice(priceSlabs, quantity, fallbackPrice) {
    if (!Array.isArray(priceSlabs) || !priceSlabs.length) return fallbackPrice;
    const applicable = priceSlabs
        .filter((s) => Number(s.minQty) > 0 && quantity >= Number(s.minQty) && (!s.maxQty || quantity <= Number(s.maxQty)))
        .sort((a, b) => Number(b.minQty) - Number(a.minQty));
    return applicable.length ? Number(applicable[0].price) : fallbackPrice;
}
function resolveDiscountPercent(quantityDiscounts, quantity) {
    if (!Array.isArray(quantityDiscounts) || !quantityDiscounts.length) return 0;
    const applicable = quantityDiscounts
        .filter((d) => Number(d.minQty) > 0 && quantity >= Number(d.minQty))
        .sort((a, b) => Number(b.minQty) - Number(a.minQty));
    return applicable.length ? Number(applicable[0].discountPercent) || 0 : 0;
}

// Superset of every selectable tab. The caller (SellerDropdown) decides
// which subset is actually shown, based on whether we know the buyer's
// destination yet.
const SELLER_SORT_OPTIONS = [
    { value: "min_moq", label: "Min MOQ" },
    { value: "best_price", label: "Best price" },
    { value: "fastest_delivery", label: "Fastest delivery" },
];

// Maps our UI sort tab to the `sort` value the backend RPC understands.
function sortModeToApiSort(sortMode) {
    if (sortMode === "min_moq") return "moq_asc";
    if (sortMode === "fastest_delivery") return "fastest_delivery";
    return "price_asc";
}

// One grid cell whose text content animates in/out — used as a direct
// grid child, so it never disturbs the surrounding grid's columns.
function AnimatedPriceValue({ value, direction, className, style }) {
    return (
        <span className="relative inline-block overflow-hidden align-bottom" style={{ height: "1.15em" }}>
            <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                    key={value}
                    initial={{ y: direction >= 0 ? 14 : -14, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: direction >= 0 ? -14 : 14, opacity: 0 }}
                    transition={{ duration: 0.16, ease: EASE }}
                    className={className}
                    style={{ ...style, display: "block", whiteSpace: "nowrap" }}
                >
                    {value}
                </motion.span>
            </AnimatePresence>
        </span>
    );
}

// Own-listing price modal. Edits price AND can stage a promotion-services
// change via the picker (PromotionPlanModal). The single slide-to-confirm at
// the bottom saves whatever is pending — price, promotion, or both.
function OwnListingPriceModal({ seller, includeGst, submitting, token, onApply, onClose }) {
    const packSize = Number(seller.pack_size) > 0 ? Number(seller.pack_size) : 1;
    const masterPackSize = Number(seller.units_per_master_pack) > 0 ? Number(seller.units_per_master_pack) : 1;
    const hasOuter = hasOuterPack(seller.units_per_master_pack);
    const gst = Number(seller.gst_percent) || 0;
    const saleUnitLabelText = hasOuter ? "Master Pack" : "Pack";

    const canonicalInclusive = round2(Number(seller.price) || 0);
    const canonicalPerSaleUnit = round2(includeGst ? canonicalInclusive : canonicalInclusive / (1 + gst / 100));

    const reference = useMemo(
        () => threeTierFromSaleUnit(canonicalPerSaleUnit, packSize, masterPackSize, hasOuter),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    const rawPerSaleUnitRef = useRef(canonicalPerSaleUnit);
    const [values, setValues] = useState(reference);
    const [perSaleUnit, setPerSaleUnit] = useState(canonicalPerSaleUnit);
    const [promoOpen, setPromoOpen] = useState(false);
    const [pendingPromo, setPendingPromo] = useState(null); // { keys, percent } — staged, not saved yet

    const commitLevel = (level) => (v) => {
        const rawNext = saleUnitFromLevel(level, v, packSize, masterPackSize, hasOuter);
        rawPerSaleUnitRef.current = rawNext;
        const rounded = round2(rawNext);
        setPerSaleUnit(rounded);
        setValues((prev) => ({ ...threeTierFromSaleUnit(rawNext, packSize, masterPackSize, hasOuter), [level]: v }));
    };

    const priceDirty = round2(perSaleUnit) !== canonicalPerSaleUnit;
    const dirty = priceDirty || !!pendingPromo;
    const resetKey = `${perSaleUnit}|${pendingPromo ? pendingPromo.keys.join(",") : ""}`;

    useEffect(() => {
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { document.body.style.overflow = prevOverflow; };
    }, []);

    const handleConfirm = () => {
        const exactPerSaleUnit = rawPerSaleUnitRef.current;
        const finalInclusive = round2(includeGst ? exactPerSaleUnit : exactPerSaleUnit * (1 + gst / 100));
        const newBasePrice = round2(finalInclusive / (1 + gst / 100));
        onApply({
            basePrice: newBasePrice,
            priceBasis: hasOuter ? "per_master_pack" : "per_pack",
            finalInclusive,
            priceChanged: priceDirty,
            promotionServices: pendingPromo ? pendingPromo.keys : null,
        });
    };

    const fields = [
        seller.unit ? { level: "unit", label: `Per ${seller.unit}`, value: values.unit, refValue: reference.unit } : null,
        { level: "pack", label: "Per Pack", value: values.pack, refValue: reference.pack },
        hasOuter ? { level: "master", label: "Per Master Pack", value: values.master, refValue: reference.master } : null,
    ].filter(Boolean);

    return createPortal(
        <motion.div
            className="fixed inset-0 z-[999] flex items-center justify-center bg-black/50 backdrop-blur-sm px-4 py-6 overflow-y-auto"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={submitting ? undefined : onClose}
        >
            <motion.div
                initial={{ y: 24, opacity: 0, scale: 0.97 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 16, opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.2, ease: EASE }}
                onClick={(e) => e.stopPropagation()}
                className="my-auto w-full max-w-sm rounded-[22px] bg-white p-5"
            >
                <div className="flex items-center justify-between">
                    <p className="text-[15px] font-extrabold tracking-wide" style={{ color: C.ink }}>Update your listing</p>
                    <button onClick={onClose} disabled={submitting} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/[0.05] disabled:opacity-40">
                        <X className="h-4 w-4" style={{ color: C.muted }} />
                    </button>
                </div>
                <p className="mt-1 text-[11.5px] font-semibold leading-snug tracking-wide" style={{ color: C.muted }}>
                    MOQ {seller.moq} {saleUnitLabelText}{Number(seller.moq) === 1 ? "" : "s"} · {includeGst ? "GST included" : "GST excluded"}
                </p>

                <div className="mt-4">
                    <div className={`grid gap-2.5 ${fields.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                        {fields.map((f) => (
                            <div key={f.level} className="flex flex-col gap-1">
                                <span className="truncate text-center text-[9.5px] font-bold uppercase tracking-wider" style={{ color: C.muted }}>
                                    {f.label}
                                </span>
                                <InlineWheelField
                                    seed={f.value}
                                    step={round2((f.refValue || 1) * 0.02) || 1}
                                    gridAnchor={f.refValue || 1}
                                    filterFn={(v) => v > 0}
                                    formatValue={(v) => `₹${v.toLocaleString("en-IN")}`}
                                    prefix="₹" suffix={null}
                                    rangeMessage="Enter a price greater than ₹0."
                                    onCommit={commitLevel(f.level)}
                                />
                            </div>
                        ))}
                    </div>
                </div>

                <PromotionRow
                    currentPercent={seller.marketing_commission_percent}
                    pending={pendingPromo}
                    disabled={submitting}
                    onClick={() => setPromoOpen(true)}
                />

                <div className="mt-5">
                    <SlideToConfirm
                        resetKey={resetKey}
                        busy={submitting}
                        disabled={!dirty}
                        label={dirty ? "Slide to confirm changes" : "Change the price or promotion first"}
                        onConfirm={handleConfirm}
                    />
                </div>
            </motion.div>

            <AnimatePresence>
                {promoOpen && (
                    <PromotionPlanModal
                        submission={{
                            id: seller.submission_id,
                            ...(Object.prototype.hasOwnProperty.call(seller, "marketing_services") ? { marketing_services: seller.marketing_services } : {}),
                            marketing_commission_percent: seller.marketing_commission_percent,
                            marketing_legacy_percent: seller.marketing_legacy_percent,
                        }}
                        token={token}
                        title={seller.display_name}
                        stagedKeys={pendingPromo ? pendingPromo.keys : null}
                        onClose={() => setPromoOpen(false)}
                        onDone={(keys, percent) => {
                            setPendingPromo(keys ? { keys, percent } : null);
                            setPromoOpen(false);
                        }}
                    />
                )}
            </AnimatePresence>
        </motion.div>,
        document.body
    );
}

// Shares the public store link (same format the login-return note uses).
async function shareShopLink({ shopSlug, shopName }) {

    const url = `${window.location.origin}/seller/${encodeURIComponent(shopSlug)}`;
    try {
        if (navigator.share) {
            await navigator.share({ title: shopName || "My shop", text: `Check out ${shopName || "my shop"} on BBM`, url });
            return "shared";
        }
        await navigator.clipboard.writeText(url);
        return "copied";
    } catch (e) {
        return e?.name === "AbortError" ? "cancelled" : "failed";
    }
}

// Compact trigger shown inline in the seller row — shows price breakdown
// AND the current commission %. Clicking either opens OwnListingPriceModal.
// Price labels follow the same rules as the product header's PriceBreakdown
// ("/Pc", "/10 Pc", "/50 Pc"; pack row skipped when a pack is 1 unit).
function OwnListingPriceCell({ seller, includeGst, submitting, token, onApply }) {
    const [open, setOpen] = useState(false);
    const [pressed, setPressed] = useState(false);
    const packSize = Number(seller.pack_size) > 0 ? Number(seller.pack_size) : 1;
    const masterPackSize = Number(seller.units_per_master_pack) > 0 ? Number(seller.units_per_master_pack) : 1;
    const hasOuter = hasOuterPack(seller.units_per_master_pack);
    const gst = Number(seller.gst_percent) || 0;

    const canonicalInclusive = round2(Number(seller.price) || 0);
    const canonicalDisplayed = round2(includeGst ? canonicalInclusive : canonicalInclusive / (1 + gst / 100));
    const derived = deriveDisplayPrices(canonicalDisplayed, packSize, masterPackSize);
    const commissionPercent = Number(seller.marketing_commission_percent) || 0.25;

    const short = shortUnit(seller.unit);
    const masterQty = hasOuter ? packSize * masterPackSize : null;
    const packDuplicatesUnit = !!seller.unit && packSize === 1;

    const priceRows = [
        seller.unit ? { label: short, value: `₹${inr(derived.perBaseUnit)}` } : null,
        !packDuplicatesUnit
            ? { label: seller.unit ? `${fmtQty(packSize)} ${short}` : "Pack", value: `₹${inr(derived.perPack)}` }
            : null,
        hasOuter
            ? { label: seller.unit ? `${fmtQty(masterQty)} ${short}` : "M Pack", value: `₹${inr(derived.perMasterPack)}` }
            : null,
    ].filter(Boolean);

    return (
        <>
            <button
                type="button"
                data-price-editor=""
                onClick={(e) => { e.stopPropagation(); setOpen(true); }}
                onMouseDown={() => setPressed(true)}
                onMouseUp={() => setPressed(false)}
                onMouseLeave={() => setPressed(false)}
                className="group relative z-10 flex flex-col items-end gap-1 rounded-xl border px-2.5 py-2 text-left transition-all duration-150"
                style={{
                    borderColor: C.hair,
                    background: pressed ? C.hairSoft : "#fff",
                    transform: pressed ? "scale(0.98)" : "scale(1)",
                }}
            >
                {/* Price rows — high-contrast, the actual information */}
                <div className="grid items-baseline gap-x-1 gap-y-0.5" style={{ gridTemplateColumns: "auto auto" }}>
                    {priceRows.map((r) => (
                        <div key={r.label} className="contents">
                            <span className="text-right text-[13px] font-extrabold tabular-nums whitespace-nowrap" style={{ color: C.ink }}>
                                {r.value}
                            </span>
                            <span className="text-left text-[9px] font-semibold tracking-wide whitespace-nowrap" style={{ color: C.muted }}>
                                /{r.label}
                            </span>
                        </div>
                    ))}
                </div>

                {/* Divider + Promo row, visually subordinate to price */}
                <div className="flex w-full items-center gap-1.5 border-t pt-1" style={{ borderColor: C.hairSoft }}>
                    <span className="text-[9.5px] font-bold tracking-wide" style={{ color: C.muted }}>Promo</span>
                    <span className="text-[10.5px] font-extrabold tabular-nums" style={{ color: C.ink }}>{commissionPercent}%</span>
                </div>

                {/* The ONE clear edit affordance — small, quiet, unmistakable */}
                <span
                    className="mt-0.5 flex items-center gap-1 self-stretch justify-center rounded-lg px-2 py-1 text-[9.5px] font-bold tracking-wide transition-colors duration-150"
                    style={{
                        background: pressed ? `${C.secondary}14` : C.hairSoft,
                        color: C.secondary,
                    }}
                >
                    <Pencil className="h-2.5 w-2.5" strokeWidth={2.5} />
                    Edit
                </span>
            </button>

            <AnimatePresence>
                {open && (
                    <OwnListingPriceModal
                        seller={seller}
                        includeGst={includeGst}
                        submitting={submitting}
                        token={token}
                        onClose={() => setOpen(false)}
                        onApply={(payload) => { onApply(payload); setOpen(false); }}
                    />
                )}
            </AnimatePresence>
        </>
    );
}

function threeTierFromSaleUnit(perSaleUnit, packSize, masterPackSize, hasOuter) {
    const d = deriveDisplayPrices(perSaleUnit, packSize, masterPackSize);
    return { unit: d.perBaseUnit, pack: d.perPack, master: hasOuter ? d.perMasterPack : null };
}
function saleUnitFromLevel(level, value, packSize, masterPackSize, hasOuter) {
    if (level === "unit") return hasOuter ? value * packSize * masterPackSize : value * packSize;
    if (level === "pack") return hasOuter ? value * masterPackSize : value;
    return value;
}

function SellerSortToggle({ value, onChange, options = SELLER_SORT_OPTIONS }) {
    return (
        <div className="flex gap-1 rounded-full p-0.5" style={{ background: C.hairSoft }}>
            {options.map((opt) => (
                <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChange(opt.value)}
                    className="rounded-full px-2 py-1 text-[10px] font-bold tracking-wide transition-colors duration-150"
                    style={value === opt.value ? { background: C.secondary, color: "#fff" } : { color: C.muted }}
                >
                    {opt.label}
                </button>
            ))}
        </div>
    );
}

// Tracks how many columns are active at the current breakpoint, matching
// the sm/lg breakpoints used elsewhere (1 col mobile, 2 col tablet, 3 col
// desktop). Needed because manual column-bucketing can't respond to
// Tailwind breakpoints on its own — it has to know the count in JS.
function useResponsiveColumnCount(ref) {
    const calc = (w) => Math.max(1, Math.min(5, Math.floor(w / 330)));
    const [count, setCount] = useState(() => (typeof window === "undefined" ? 1 : calc(window.innerWidth)));
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const measure = () => { const w = el.getBoundingClientRect().width; if (w > 0) setCount(calc(w)); };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref]);
    return count;
}

// How far down the sticky toolbar must stick so it doesn't slide UNDER the
// site header. If the page's <header> is position:fixed/sticky we stick right
// below it (its live height); otherwise the offset is 0.
function useHeaderStickyOffset() {
    const [offset, setOffset] = useState(0);
    useLayoutEffect(() => {
        const header = document.querySelector("header");
        if (!header) return undefined;
        const measure = () => {
            const pos = window.getComputedStyle(header).position;
            const pinned = pos === "fixed" || pos === "sticky";
            setOffset(pinned ? Math.round(header.getBoundingClientRect().height) : 0);
        };
        measure();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        ro?.observe(header);
        window.addEventListener("resize", measure);
        return () => {
            ro?.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, []);
    return offset;
}

// Distributes items round-robin (item 0 → col 1, item 1 → col 2, ...) so
// reading order goes left-to-right across a row before wrapping, while each
// column still renders as its own independent stack, so opening a
// dropdown never reflows sibling columns.
function bucketItemsByColumn(items, numCols) {
    const cols = Array.from({ length: numCols }, () => []);
    items.forEach((item, i) => {
        cols[i % numCols].push(item);
    });
    return cols;
}

function FreightPill({ included }) {
    return (
        <span
            className="inline-flex w-fit items-center gap-1 rounded-full px-2 py-[3px] text-[9.5px] font-bold tracking-wide whitespace-nowrap"
            style={
                included
                    ? { background: `#006F8314`, color: "#006F83" }
                    : { background: C.hairSoft, color: C.muted }
            }
        >
            <Truck className="h-2.5 w-2.5" strokeWidth={2.5} />
            {included ? "Freight included" : "Freight extra"}
        </span>
    );
}

// Small badge marking the fastest seller when the "Fastest delivery" tab
// is active — purely visual.
function FastestBadge() {
    return (
        <span
            className="inline-flex w-fit items-center gap-1 rounded-full px-2 py-[3px] text-[9.5px] font-bold tracking-wide whitespace-nowrap"
            style={{ background: "#00000010", color: C.ink }}
        >
            <Zap className="h-2.5 w-2.5" strokeWidth={2.5} />
            Fastest
        </span>
    );
}

// Seller-row price block. Uses the SAME labelling rules as the product
// header's PriceBreakdown.

function SellerPriceBlock({ pricing, unit }) {
    if (!pricing) return null;

    const {
        discountPercent,
        hasMasterPack,
        unit: u,
        pack,
        masterPack,
        packQty,
        masterQty
    } = pricing;

    const hasDiscount = discountPercent > 0;

    const short = shortUnit(unit);
    const packDuplicatesUnit = !!unit && Number(packQty) === 1;

    const rows = [
        unit ? { label: short, ...u, isUnit: true } : null,

        !packDuplicatesUnit
            ? {
                label: unit ? `${fmtQty(packQty)} ${short}` : "Pack",
                ...pack,
                isUnit: false
            }
            : null,

        hasMasterPack && masterPack
            ? {
                label: unit ? `${fmtQty(masterQty)} ${short}` : "M Pack",
                ...masterPack,
                isUnit: false
            }
            : null,
    ].filter(Boolean);

    if (!rows.length) return null;

    return (
        <div
            className="grid shrink-0 items-baseline gap-x-1 gap-y-0"
            style={{
                gridTemplateColumns: "auto auto auto",
                // justifyContent: "end"
            }}
        >
            {rows.map((r) => (
                <div key={r.label} className="contents">

                    {/* ORIGINAL PRICE */}
                    {hasDiscount && (
                        <span
                            className="text-[9.5px] text-right font-semibold tabular-nums line-through whitespace-nowrap"
                            style={{ color: C.muted }}
                        >
                            ₹{inr(r.original)}
                        </span>
                    )}

                    {/* FINAL PRICE */}
                    <span
                        className={`text-right ${r.isUnit
                            ? "text-[16px] sm:text-[16px] font-extrabold"
                            : "text-[12px] font-bold"
                            } tabular-nums whitespace-nowrap`}
                        style={{
                            color: hasDiscount ? C.secondary : C.ink,
                            gridColumn: hasDiscount ? "auto" : "1 / span 2"
                        }}
                    >
                        ₹{inr(r.final)}
                    </span>

                    {/* UNIT */}
                    <span
                        className="text-left text-[9px] font-semibold tracking-wide whitespace-nowrap"
                        style={{ color: C.muted }}
                    >
                        /{r.label}
                    </span>
                </div>
            ))}
        </div>
    );
}


// Merges a new page of results into the existing list, dropping any
// item whose id is already present (offset pagination can hand back an id
// that's already on screen; React requires unique keys).
function mergeUnique(prev, incoming) {
    const incomingById = new Map(incoming.map((it) => [it.id, it]));
    const seen = new Set();
    const merged = prev.map((it) => {
        seen.add(it.id);
        const fresh = incomingById.get(it.id);
        return fresh ? { ...it, is_pinned: fresh.is_pinned, default_rank: fresh.default_rank } : it;
    });
    for (const it of incoming) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        merged.push(it);
    }
    return merged;
}

// Whether this listing's price is priced per Pack or per Master Pack.
function priceUnitLabel(masterPackSize) {
    return Number(masterPackSize) >= 1 ? "master pack" : "pack";
}

function packagingLabel(packSize, masterPackSize, unit) {
    const pack = Number(packSize) || 0;
    const master = Number(masterPackSize) || 0;

    if (!pack || !unit) return null;

    if (master > 1) {
        return `1 Master Pack = ${master} Packs = ${master * pack} ${unit}`;
    }

    return `1 Pack = ${pack} ${unit}`;
}

// Premium locked pricing component
// Render as div so it is safe to nest inside cards / rows / clickable containers.
function LockedPriceBlock({ seed, unit, size = "row", onClick }) {
    const rows = [
        unit ? { label: unit, value: dummyPriceFor(seed + "u") } : null,
        { label: "Pack", value: dummyPriceFor(seed + "p") },
    ].filter(Boolean);

    const isCompact = size !== "row";

    const valueClass = isCompact
        ? "text-[11.5px]"
        : "text-[12px]";

    return (
        <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
                e.stopPropagation();
                onClick?.();
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onClick?.();
                }
            }}
            aria-label="Login to view price"
            className="group flex min-w-[112px] flex-col items-end gap-1.5 cursor-pointer select-none"
        >
            {/* Pricing area */}
            <div className="rounded-md px-2 py-1.5 transition-all duration-150 group-hover:bg-black/[0.018]">
                <div className="flex flex-col gap-[4px]">
                    {rows.map((r) => (
                        <div
                            key={r.label}
                            className="grid items-baseline gap-x-1 leading-none"
                            style={{ gridTemplateColumns: "10px minmax(42px, auto) 38px" }}
                        >
                            {/* Currency */}
                            <span className={`${valueClass} font-extrabold`} style={{ color: C.ink }}>₹</span>

                            {/* Protected amount */}
                            <span
                                className={`${valueClass} min-w-0 text-right whitespace-nowrap font-extrabold tabular-nums`}
                                style={{
                                    color: C.ink,
                                    filter: "blur(4.5px)",
                                    opacity: 0.55,
                                    userSelect: "none",
                                    pointerEvents: "none",
                                }}
                            >
                                {inr(r.value)}
                            </span>

                            {/* Unit */}
                            <span className="text-[9px] font-semibold tracking-[0.01em] whitespace-nowrap" style={{ color: C.muted }}>
                                /{r.label}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Login CTA */}
            <span
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-[4px] text-[9.5px] font-extrabold leading-none tracking-wide whitespace-nowrap transition-all duration-150 group-hover:-translate-y-[1px]"
                style={{
                    color: "#000000",
                    background: `#0000000D`,
                    border: `1px solid #00000028`,
                }}
            >
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full">
                    <Lock className="h-2.5 w-2.5" strokeWidth={2.6} />
                </span>
                Login to view
            </span>
        </div>
    );
}

// Compact, reusable price-breakdown block — shows whichever of
// unit/pack/master-pack prices are available, smallest to largest.
function PriceBreakdown({ breakdown, unit, size = "row" }) {
    if (!breakdown) return null;
    const { unitPrice, packPrice, masterPackPrice, hasMasterPack, packQty, masterQty } = breakdown;
    const short = shortUnit(unit);
    const packDuplicatesUnit = !!unit && Number(packQty) === 1;

    const rows = [
        unitPrice != null && unit ? { label: short, value: unitPrice } : null,
        packPrice != null && !packDuplicatesUnit
            ? { label: unit ? `${fmtQty(packQty)} ${short}` : "Pack", value: packPrice }
            : null,
        hasMasterPack && masterPackPrice != null
            ? { label: unit ? `${fmtQty(masterQty)} ${short}` : "M Pack", value: masterPackPrice }
            : null,
    ].filter(Boolean);
    if (!rows.length) return null;

    const [main, ...rest] = rows;
    const mainSize = size === "row" ? "text-[17px]" : "text-[15px]";
    return (
        <div className="flex flex-col items-end gap-0.5">
            <div className="flex items-baseline gap-1">
                <span className={`${mainSize} font-extrabold tabular-nums leading-tight whitespace-nowrap`} style={{ color: C.ink }}>₹{inr(main.value)}</span>
                <span className="text-[10.5px] font-semibold tracking-wide whitespace-nowrap" style={{ color: C.muted }}>/{main.label}</span>
            </div>
            {rest.map((r) => (
                <div key={r.label} className="flex items-baseline gap-1">
                    <span className="text-[11.5px] font-bold tabular-nums whitespace-nowrap" style={{ color: "#3F525E" }}>₹{inr(r.value)}</span>
                    <span className="text-[9.5px] font-semibold tracking-wide whitespace-nowrap" style={{ color: C.muted }}>/{r.label}</span>
                </div>
            ))}
        </div>
    );
}

// Same lead-time rule BuyNowModal/BrandItemSellersPage use.
function effectiveLeadTime(s) {
    return s.stock_type === "made_to_order" ? s.production_lead_time_days : s.dispatch_time_days;
}

function BrandBadge({ name, image }) {
    if (!name) return null;
    const initials = name.trim().slice(0, 2).toUpperCase();
    return image ? (
        <img
            src={resizedImageUrl(image, { width: 128 })}
            alt=""
            loading="lazy"
            decoding="async"
            className=" w-8 h-6 shrink-0 rounded-md object-cover"
        />
    ) : (
        <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[8.5px] font-extrabold leading-none"
            style={{ background: `${C.secondary} 18`, color: C.secondary }}
        >
            {initials}
        </span>
    );
}

// Whether a given seller row (from the sellers dropdown) belongs to the
// signed-in user — used only to label/disable a row "(You)". NOT used to
// decide whether the "Sell this product" CTA shows — see item.has_own_listing.
function isOwnSellerRow(sellerRow, currentUserId) {
    if (sellerRow?.is_own === true) return true;
    if (!currentUserId) return false;
    const ownerId = sellerRow?.shop_slug ?? null;
    return ownerId != null && String(ownerId) === String(currentUserId);
}

// Stable sort: items with an actual seller (lowest_price present) float
// to the top; order within each group is left untouched.
function sortBySellerAvailability(list) {
    return [...list].sort((a, b) => {
        const aHas = a.lowest_price != null ? 0 : 1;
        const bHas = b.lowest_price != null ? 0 : 1;
        return aHas - bHas;
    });
}

function ProductImage({ src, alt, onOpen, priority = false }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) return <Package className="h-5 w-5" style={{ color: C.muted }} />;
    return (
        <img
            src={resizedImageUrl(src, { width: 384 })}
            alt={alt}
            referrerPolicy="no-referrer"
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            onError={() => setFailed(true)}
            onClick={(e) => { e.stopPropagation(); onOpen(); }}
            className="block h-full w-full cursor-zoom-in bg-white object-contain"
        />
    );
}

// GST toggle. Purely a local UI switch; all price math it drives is
// recomputed client-side, so flipping it is instant.
// Layout: label FIRST, switch on the right.
function GstToggle({ includeGst, onChange }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={includeGst}
            aria-label={`GST ${includeGst ? "included" : "excluded"}`}
            onClick={() => onChange(!includeGst)}
            className="group inline-flex h-7 items-center gap-2 rounded-full transition-all duration-200 cursor-pointer"
        >
            <span
                className="min-w-[66px] whitespace-nowrap text-right text-[11px] font-bold leading-none tracking-wide"
                style={{ color: includeGst ? C.greenInk : "#7B858C" }}
            >
                {includeGst ? "With GST" : "Without GST"}
            </span>

            <span
                className="relative flex h-4 w-8 shrink-0 items-center rounded-full p-0.5 transition-all duration-200"
                style={{ backgroundColor: includeGst ? C.green : "#D9DEE2" }}
            >
                <span
                    className="h-3 w-3 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)] transition-transform duration-200"
                    style={{ transform: includeGst ? "translateX(16px)" : "translateX(0px)" }}
                />
            </span>
        </button>
    );
}

// Per-row pin toggle.
function FollowButton({ following, onToggle }) {
    return (
        <motion.button
            type="button"
            aria-pressed={following}
            aria-label={following ? "Pinned. Tap to unpin" : "Pin this product to the top"}
            title={following ? "Tap to unpin" : "Pin to keep this product at the top of your feed"}
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            onKeyDown={(e) => e.stopPropagation()}
            className="relative inline-flex h-7 w-7 items-center justify-center bg-transparent p-0 outline-none"
        >
            {/* Impact ripple where the pin lands (only plays when pinned) */}
            <AnimatePresence>
                {following && (
                    <motion.span
                        key="ripple"
                        className="pointer-events-none absolute rounded-full"
                        style={{ width: 6, height: 6, bottom: 4, background: "#000" }}
                        initial={{ opacity: 0.35, scale: 0.4 }}
                        animate={{ opacity: 0, scale: 3.2 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.35, ease: "easeOut", delay: 0.12 }}
                    />
                )}
            </AnimatePresence>

            <motion.span
                className="flex items-center justify-center"
                style={{ originX: 0.5, originY: 1 }}
                initial={false}
                animate={
                    following
                        ? {
                            // lift, then drive straight down, then settle
                            rotate: [45, 20, 0, 0, 0],
                            y: [0, -7, 2.5, 0, 0],
                            scaleY: [1, 1.08, 0.86, 1.03, 1],
                            scaleX: [1, 0.96, 1.08, 0.99, 1],
                        }
                        : {
                            rotate: 45,
                            y: 0,
                            scaleY: 1,
                            scaleX: 1,
                        }
                }
                transition={
                    following
                        ? { duration: 0.42, times: [0, 0.3, 0.55, 0.78, 1], ease: "easeOut" }
                        : { type: "spring", stiffness: 500, damping: 30 }
                }
            >
                <Pin
                    className="h-4 w-4"
                    strokeWidth={2.4}
                    style={{ color: following ? "#FED813" : C.muted }}
                    fill={following ? "#FED813" : "none"}
                />
            </motion.span>
        </motion.button>
    );
}

// A category/subcategory literally named "Pending" is a placeholder bucket
// for not-yet-classified items — never meant to be shown to a shopper.
function isHiddenLabel(name) {
    return typeof name === "string" && name.trim().toLowerCase() === "pending";
}

// All images for a product, main image first, de-duplicated.
function getProductImages(item) {
    const raw = [
        item.image,
        ...(Array.isArray(item.images) ? item.images : []),
        ...(Array.isArray(item.gallery_images) ? item.gallery_images : []),
    ];
    const out = [];
    for (const entry of raw) {
        const url = typeof entry === "string" ? entry : entry?.url || entry?.image_url;
        if (url && !out.includes(url)) out.push(url);
    }
    return out;
}

function isFeedRowOutOfStock(item) {
    return item.lowest_price_stock_type === "ready_stock"
        && item.lowest_price_available_stock != null
        && item.lowest_price_moq != null
        && Number(item.lowest_price_available_stock) < Number(item.lowest_price_moq);
}

// Product name with the info icon INLINE at the very end. If the name is too
// long, the text is trimmed + "…" so the icon still fits on the last allowed line.
function ProductNameWithInfo({ name, onInfo }) {
    const pRef = useRef(null);
    const textRef = useRef(null);

    useLayoutEffect(() => {
        const p = pRef.current;
        const s = textRef.current;
        if (!p || !s) return;

        const fit = () => {
            const lines = window.matchMedia("(min-width: 768px)").matches ? 2 : 3;
            s.textContent = name;
            const lh = parseFloat(getComputedStyle(p).lineHeight) || 17.5;
            const max = lh * lines + 1;
            if (p.scrollHeight <= max) return; // fits, no trimming needed

            let lo = 0, hi = name.length;
            while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2);
                s.textContent = name.slice(0, mid).trimEnd() + "…";
                if (p.scrollHeight <= max) lo = mid; else hi = mid - 1;
            }
            s.textContent = name.slice(0, lo).trimEnd() + "…";
        };

        fit();
        let lastW = p.clientWidth;
        const ro = new ResizeObserver(() => {
            if (p.clientWidth !== lastW) { lastW = p.clientWidth; fit(); }
        });
        ro.observe(p);
        return () => ro.disconnect();
    }, [name]);

    return (
        <p
            ref={pRef}
            className="min-w-0 text-[15px] font-extrabold leading-snug tracking-wide"
            style={{ color: C.ink, overflowWrap: "anywhere" }}
        >
            <span ref={textRef} />
            <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onInfo(); }}
                aria-label="Product details"
                className="ml-1 inline-flex h-3.5 w-3.5 -translate-y-px items-center justify-center rounded-full align-middle transition-colors hover:bg-black/[0.05]"
            >
                <Info className="h-3 w-3" style={{ color: C.muted }} />
            </button>
        </p>
    );
}

// Looping "finger taps" icon: rises in, presses down (squash) and sends out ONE ripple.
function TapHand({ light = false, size = 26 }) {
    const reduce = useReducedMotion();
    const color = light ? "#fff" : C.brand;
    const box = size + 10;
    const rgb = light ? "255,255,255" : "222,83,7";

    // 100% ring size = the icon box, so 110% just slightly overshoots it
    const ring = box;

    const tipX = (box - size) / 2 + (8 / 24) * size + 0.20;
    const tipY = (box - size) + (2 / 24) * size - 3;

    // Shared timeline: the click lands at 0.55 of the 2.4s loop
    const CLICK = 0.55;

    return (
        <span
            className="relative flex shrink-0 items-end justify-center"
            style={{ width: box, height: box }}
        >
            {!reduce && (
                <motion.span
                    aria-hidden
                    className="pointer-events-none absolute"
                    style={{
                        left: tipX - ring / 2,
                        top: tipY - ring / 2,
                        width: ring,
                        height: ring,
                    }}
                    animate={{ y: [8, 0, 0, 4.7, 0, 0] }}
                    transition={{
                        duration: 2.4,
                        times: [0, 0.22, 0.45, CLICK, 0.7, 1],
                        repeat: Infinity,
                        ease: "easeInOut",
                    }}
                >
                    <motion.span
                        className="block h-full w-full rounded-full"
                        style={{
                            border: `1px solid rgba(${rgb},0.95)`,
                            background: `rgba(${rgb},0.16)`,
                        }}
                        animate={{
                            scale: [0.6, 0.2, 1.1, 0.6],
                            opacity: [0, 1, 0.7, 0, 0],
                        }}
                        transition={{
                            repeat: Infinity,
                            duration: 2.4,
                            scale: {
                                duration: 2.4,
                                repeat: Infinity,
                                times: [0, CLICK, 0.66, 1],
                                ease: ["easeInOut", "easeOut", "linear"],
                            },
                            opacity: {
                                duration: 2.4,
                                repeat: Infinity,
                                times: [0, CLICK, 0.6, 0.66, 1],
                                ease: ["linear", "easeOut", "easeOut", "linear"],
                            },
                        }}
                    />
                </motion.span>
            )}

            <motion.span
                className="relative flex"
                style={{ color }}
                animate={
                    reduce
                        ? undefined
                        : {
                            y: [8, 0, 0, 3, 0, 0],
                            scale: [1, 1, 1, 0.84, 1, 1],
                            opacity: [0, 1, 1, 1, 1, 0],
                        }
                }
                transition={{
                    duration: 2.4,
                    times: [0, 0.22, 0.45, CLICK, 0.7, 1],
                    repeat: Infinity,
                    ease: "easeInOut",
                }}
            >
                <Pointer size={size} strokeWidth={2.2} />
            </motion.span>
        </span>
    );
}

// Pulsing orange ring around the first product row.
function HintRing() {
    const reduce = useReducedMotion();
    return (
        <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-x-1.5 inset-y-0.5 rounded-2xl"
            style={{ boxShadow: `inset 0 0 0 1.5px ${C.brand}`, background: "rgba(222,83,7,0.035)" }}
            initial={{ opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { opacity: [0.55, 1, 0.55] }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={reduce ? { duration: 0.2 } : { duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
    );
}

function TapHintStrip({ onClick }) {
    const reduce = useReducedMotion();
    return (
        <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="overflow-hidden"
        >
            <div className="px-3 pb-3 sm:px-4">
                <motion.button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onClick(); }}
                    whileTap={{ scale: 0.97 }}
                    aria-label="Tap to see pricing, suppliers and buy options"
                    className="relative flex w-full items-center gap-2 overflow-hidden rounded-xl py-2 pl-2.5 pr-3 text-left text-white"
                    style={{
                        background: `linear-gradient(100deg, ${C.brand} 0%, ${C.brandDeep} 100%)`,
                        boxShadow: "0 8px 18px -10px rgba(222, 72, 7, 0.75)",
                    }}
                >

                    <motion.span
                        className="flex shrink-0"
                        animate={reduce ? undefined : { y: [0, -3, 0], opacity: [0.65, 1, 0.65] }}
                        transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                    >
                        <ChevronsUp size={18} strokeWidth={2.6} />
                    </motion.span>
                    <TapHand light size={22} />
                    <span className="min-w-0 flex-1 text-[11.5px] font-bold leading-snug tracking-wide">
                        Tap to see pricing, suppliers and buy options
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={2.6} />
                </motion.button>
            </div>
        </motion.div>
    );
}

// `hideFrom`: seller (shop) view — the price is that one seller's exact
// price, not a "from" minimum, so the label is dropped.
function ProductRow({ item, idx, isOpen, onToggle, onInfo, onImageOpen, includeGst, animateEntrance, isLoggedIn, onRequireLogin, isFollowed, onToggleFollow, hideFrom = false, onPrefetch, showTapHint = false }) {
    const subLabel = [item.brand_name, item.model_no].filter(Boolean).join(" · ");
    const categoryLabel = isHiddenLabel(item.category_name) ? null : item.category_name;
    const subcategoryLabel = isHiddenLabel(item.subcategory_name) ? null : item.subcategory_name;

    const packaging = packagingLabel(
        item.lowest_price_pack_size,
        item.lowest_price_master_pack_size,
        item.lowest_price_unit
    );

    const toTitleCase = (str = "") => str.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

    const isOutOfStock = isFeedRowOutOfStock(item);

    const guardedToggle = () => { onToggle?.(); };

    const breakdown = useMemo(() => {
        if (item.lowest_price == null) return null;
        return computePriceBreakdown({
            price: item.lowest_price,
            packSize: item.lowest_price_pack_size,
            masterPackSize: item.lowest_price_master_pack_size,
            gstPercent: item.lowest_price_gst_percent,
            includeGst,
            isCustomPriced: item.lowest_price_is_custom,
        });
    }, [item.lowest_price, item.lowest_price_pack_size, item.lowest_price_master_pack_size, item.lowest_price_gst_percent, item.lowest_price_is_custom, includeGst]);

    // Prefetch on real hover intent (120ms), or immediately on press/touch.
    const prefetchTimer = useRef(null);
    useEffect(() => () => clearTimeout(prefetchTimer.current), []);
    const startPrefetch = () => {
        if (!onPrefetch) return;
        clearTimeout(prefetchTimer.current);
        prefetchTimer.current = setTimeout(onPrefetch, 120);
    };
    const stopPrefetch = () => clearTimeout(prefetchTimer.current);

    const priceVerifying = item._priceVerified === false;

    return (
        <motion.div
            initial={animateEntrance ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            onPointerEnter={startPrefetch}
            onPointerLeave={stopPrefetch}
            onPointerDown={() => { stopPrefetch(); onPrefetch?.(); }}
            transition={{
                duration: 0.2,
                delay: animateEntrance ? Math.min(idx * 0.012, 0.18) : 0,
                ease: EASE,
            }}
            className={`relative w-full ${showTapHint ? "rounded-2xl" : ""}`}
            style={{
                background: isOpen ? C.hairSoft : "transparent",
                opacity: isOutOfStock ? 0.5 : 1,
            }}
        >
            <AnimatePresence>{showTapHint && <HintRing key="hint-ring" />}</AnimatePresence>

            <div className="grid w-full grid-cols-[5.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:px-4">

                {/* COL 1 — IMAGE */}
                <div className="row-span-2 flex items-center justify-center">
                    <span className="flex h-28 w-[5.95rem] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white sm:h-32 sm:w-28">
                        <ProductImage
                            src={item.image}
                            alt=""
                            onOpen={() => onImageOpen(getProductImages(item))}
                            priority={idx < 3}
                        />
                    </span>
                </div>

                {/* PRODUCT NAME — SPANS COL 2 + COL 3 */}
                <div className="col-span-2 flex min-w-0 items-start justify-between gap-2">

                    <div
                        onClick={guardedToggle}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                guardedToggle();
                            }
                        }}
                        role="button"
                        tabIndex={0}
                        className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                        <ProductNameWithInfo
                            name={toTitleCase(item.name)}
                            onInfo={onInfo}
                        />
                    </div>

                    <div className="flex shrink-0 items-center pt-0.5">
                        <FollowButton
                            following={isFollowed}
                            onToggle={onToggleFollow}
                        />
                    </div>
                </div>

                {/* COL 2 — BRAND, CATEGORY, SUBCATEGORY, PACKAGING */}
                <div
                    onClick={guardedToggle}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            guardedToggle();
                        }
                    }}
                    role="button"
                    tabIndex={0}
                    className="min-w-0 cursor-pointer text-left"
                >
                    <p
                        className="mt-0.5 flex min-w-0 items-center gap-1 truncate uppercase text-[11.5px] font-bold tracking-wider"
                        style={{ color: "#006F83" }}
                    >
                        <BrandBadge name={item.brand_name} image={item.brand_image} />
                        <span className="truncate">{subLabel}</span>
                    </p>



                    <p
                        className="mt-1 text-[10px] sm:text-[11px] md:text-[11.5px] font-semibold leading-tight tracking-wide min-h-[1.2em]"
                        style={{ color: C.secondary }}
                    >
                        {packaging && !priceVerifying ? packaging : "\u00A0"}
                    </p>
                </div>

                {/* COL 3 — PRICE */}
                <div
                    role="button"
                    tabIndex={0}
                    onClick={guardedToggle}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            guardedToggle();
                        }
                    }}
                    aria-label={isOpen ? "Collapse sellers" : "Expand sellers"}
                    className="flex h-full shrink-0 flex-col items-end justify-center gap-1 text-right cursor-pointer"
                >
                    {isOutOfStock ? (
                        <span className="rounded-full px-2 py-1 text-[10px] font-extrabold tracking-wide" style={{ background: "#f1f1f1", color: C.muted }}>
                            OUT OF STOCK
                        </span>
                    ) : priceVerifying ? (
                        <div className="flex flex-col items-end gap-1.5 py-1">
                            <span className="h-2.5 w-14 animate-pulse rounded-full" style={{ background: C.hairSoft }} />
                            <span className="h-3 w-16 animate-pulse rounded-full" style={{ background: C.hairSoft }} />
                            <span className="h-3 w-12 animate-pulse rounded-full" style={{ background: C.hairSoft }} />
                        </div>
                    ) : (
                        <>
                            {((isLoggedIn && item.price_trend) || (breakdown && !hideFrom)) && (
                                <div className="flex items-center gap-1.5">
                                    {isLoggedIn && <PriceTrendBadge trend={item.price_trend} />}
                                    {breakdown && !hideFrom && (
                                        <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider" style={{ color: C.muted }}>
                                            from
                                        </span>
                                    )}
                                </div>
                            )}

                            <PriceBreakdown
                                breakdown={breakdown}
                                unit={item.lowest_price_unit}
                                size="row"
                            />
                        </>
                    )}
                </div>
            </div>


            <AnimatePresence>
                {showTapHint && <TapHintStrip key="hint-strip" onClick={guardedToggle} />}
            </AnimatePresence>
        </motion.div>
    );
}

import { deriveDisplayPrices, hasOuterPack, getSaleUnit } from "../../shared/packUnits.js";


function computePriceBreakdown({ price, packSize, masterPackSize, gstPercent, includeGst, isCustomPriced }) {
    const sourcePrice = Number(price);
    if (!(sourcePrice > 0)) return null;
    const gst = Number(gstPercent) || 0;
    const priceExGst = includeGst ? sourcePrice : sourcePrice / (1 + gst / 100);
    const { perBaseUnit, perPack, perMasterPack } = deriveDisplayPrices(priceExGst, packSize, masterPackSize);

    const outer = hasOuterPack(masterPackSize);
    const packQty = Number(packSize) > 0 ? Number(packSize) : 1;               // base units in 1 pack
    const masterQty = outer ? packQty * Number(masterPackSize) : null;         // base units in 1 master pack

    return {
        unitPrice: perBaseUnit, packPrice: perPack, masterPackPrice: perMasterPack,
        hasMasterPack: outer, basis: getSaleUnit(masterPackSize),
        isCustomPriced: !!isCustomPriced,
        packQty, masterQty,
    };
}

// Single source of truth for "what does this seller actually charge at qty X",
// used by BOTH tabs so there's never a second, diverging implementation.
function computeEffectivePricing(seller, saleQty, includeGst) {
    const gst = Number(seller.gst_percent) || 0;
    const pricePerSaleUnit = includeGst ? Number(seller.price) : Number(seller.price) / (1 + gst / 100);
    if (!(pricePerSaleUnit > 0)) return null;

    const slabPricePerSaleUnit = resolveSlabUnitPrice(seller.price_slabs, saleQty, pricePerSaleUnit);
    const discountPercent = resolveDiscountPercent(seller.quantity_discounts, saleQty);
    const finalPricePerSaleUnit = slabPricePerSaleUnit * (1 - discountPercent / 100);

    const orig = deriveDisplayPrices(slabPricePerSaleUnit, seller.pack_size, seller.units_per_master_pack);
    const fin = deriveDisplayPrices(finalPricePerSaleUnit, seller.pack_size, seller.units_per_master_pack);
    const outer = hasOuterPack(seller.units_per_master_pack);

    const packQty = Number(seller.pack_size) > 0 ? Number(seller.pack_size) : 1;
    const masterQty = outer ? packQty * Number(seller.units_per_master_pack) : null;

    return {
        saleUnit: getSaleUnit(seller.units_per_master_pack), saleQty, discountPercent, hasMasterPack: outer,
        packQty, masterQty,
        unit: { original: orig.perBaseUnit, final: fin.perBaseUnit },
        pack: { original: orig.perPack, final: fin.perPack },
        masterPack: outer ? { original: orig.perMasterPack, final: fin.perMasterPack } : null,
    };
}

function moqInSaleUnits(seller) {
    return Math.max(1, Number(seller.moq) || 1);
}

// Single definition of "out of stock", used by the list order, the row
// styling and the badge, so they can never disagree.
function isSellerOutOfStock(s) {
    return s.stock_type === "ready_stock" && Number(s.stock_quantity) < moqInSaleUnits(s);
}

// "Best price" tab only: search every real breakpoint (MOQ + every
// slab/discount minQty at or above it) and surface whichever gives the
// lowest actual price.
function candidateSaleQuantities(seller) {
    const moq = moqInSaleUnits(seller);
    const quantities = new Set([moq]);
    (seller.price_slabs || []).forEach((s) => { const q = Number(s.minQty); if (q >= moq) quantities.add(q); });
    (seller.quantity_discounts || []).forEach((d) => { const q = Number(d.minQty); if (q >= moq) quantities.add(q); });
    return Array.from(quantities).sort((a, b) => a - b);
}

function bestAchievablePricing(seller, includeGst) {
    const quantities = candidateSaleQuantities(seller);
    let best = null;
    for (const qty of quantities) {
        const pricing = computeEffectivePricing(seller, qty, includeGst);
        if (!pricing) continue;
        if (!best || pricing.pack.final < best.pack.final) best = pricing;
    }
    return best || computeEffectivePricing(seller, moqInSaleUnits(seller), includeGst);
}

function LoginPromptModal({ open, message, onConfirm, onCancel }) {
    if (!open) return null;
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 px-4"
            onClick={onCancel}
        >
            <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.18, ease: EASE }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[320px] rounded-2xl bg-white p-5 shadow-xl"
            >
                <div
                    className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full"
                    style={{ background: `${C.primary}14` }}
                >
                    <Lock className="h-5 w-5" style={{ color: C.primary }} strokeWidth={2.5} />
                </div>
                <p className="text-center text-[14.5px] font-extrabold tracking-wide" style={{ color: C.ink }}>
                    Login required
                </p>
                <p className="mt-1.5 text-center text-[12.5px] font-medium leading-snug tracking-wide" style={{ color: C.muted }}>
                    {message || "You need to login to view seller pricing and place an order."}
                </p>
                <div className="mt-5 flex gap-2">
                    <button
                        onClick={onCancel}
                        className="flex-1 rounded-xl border py-2.5 text-[12.5px] font-bold tracking-wide"
                        style={{ borderColor: C.hair, color: C.ink }}
                    >
                        Cancel
                    </button>
                    <button
                        onClick={onConfirm}
                        className="flex-1 rounded-xl py-2.5 text-[12.5px] font-bold text-white tracking-wide"
                        style={{ background: C.primary }}
                    >
                        Login
                    </button>
                </div>
            </motion.div>
        </motion.div>
    );
}

function useLenisPreventToggle() {
    const lenis = useLenis();
    const ref = useRef(null);
    const touchStartYRef = useRef(0);

    const isAtBlockingEdge = useCallback((deltaY) => {
        const el = ref.current;
        if (!el) return true;
        const { scrollTop, scrollHeight, clientHeight } = el;
        const atTop = scrollTop <= 0;
        const atBottom = Math.ceil(scrollTop + clientHeight) >= scrollHeight;
        return (atTop && deltaY < 0) || (atBottom && deltaY > 0);
    }, []);

    const forwardToLenis = useCallback((deltaY) => {
        if (lenis && typeof lenis.scrollTo === "function") {
            lenis.scrollTo(lenis.scroll + deltaY, { immediate: true });
        } else {
            window.scrollBy(0, deltaY); // fallback if Lenis isn't mounted yet
        }
    }, [lenis]);

    const handleWheel = useCallback((e) => {
        if (isAtBlockingEdge(e.deltaY)) forwardToLenis(e.deltaY);
        else e.stopPropagation();
    }, [isAtBlockingEdge, forwardToLenis]);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;

        // Anything inside a price editor or the swipe-to-buy slider handles
        // its own drag/scroll — the list's own capture-phase listener must
        // never intercept those events.
        const isInsideOwnGesture = (e) => !!e.target?.closest?.("[data-price-editor],[data-swipe-buy]");

        const onTouchStart = (e) => {
            if (isInsideOwnGesture(e)) return;
            touchStartYRef.current = e.touches[0].clientY;
        };
        const onTouchMove = (e) => {
            if (isInsideOwnGesture(e)) return;
            const currentY = e.touches[0].clientY;
            const deltaY = touchStartYRef.current - currentY;
            touchStartYRef.current = currentY;
            if (isAtBlockingEdge(deltaY)) { e.preventDefault(); forwardToLenis(deltaY); }
            else e.stopPropagation();
        };

        el.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
        el.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
        return () => {
            el.removeEventListener("touchstart", onTouchStart, { capture: true });
            el.removeEventListener("touchmove", onTouchMove, { capture: true });
        };
    }, [isAtBlockingEdge, forwardToLenis]);

    return { ref, handleWheel };
}

const SLIDE_KNOB = 40;
const SLIDE_KNOB_COMPACT = 32;
const SLIDE_PAD = 4;

// Slide-to-confirm. Used for "Swipe to buy" and for the own-listing
// "Slide to confirm changes".
function SlideToConfirm({
    label, onConfirm, busy, resetKey, disabled = false,
    compact = false, busyLabel = "Updating…", doneLabel = "Updated",
}) {
    const knob = compact ? SLIDE_KNOB_COMPACT : SLIDE_KNOB;
    const trackRef = useRef(null);
    const x = useMotionValue(0);
    const [maxX, setMaxX] = useState(0);
    const [confirmed, setConfirmed] = useState(false);

    // ResizeObserver instead of a one-time measure: when the track is
    // inside a Tailwind `md:hidden` block, it measures 0 while hidden and
    // gets its real width the moment the breakpoint flips.
    useEffect(() => {
        const el = trackRef.current;
        if (!el) return;
        const measure = () => setMaxX(Math.max(0, el.offsetWidth - knob - SLIDE_PAD * 2));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [knob]);

    useEffect(() => {
        setConfirmed(false);
        animate(x, 0, { duration: 0.2 });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resetKey]);

    const fillWidth = useTransform(x, (v) => v + knob + SLIDE_PAD * 2);
    const labelOpacity = useTransform(x, [0, Math.max(maxX * 0.6, 1)], [1, 0]);

    return (
        <div
            ref={trackRef}
            className={`relative ${compact ? "h-10" : "h-12"} w-full overflow-hidden rounded-full select-none`}
            style={{ background: "#FDE9E2", opacity: disabled ? 0.5 : 1 }}
        >
            <motion.div
                className="pointer-events-none absolute inset-y-0 left-0 rounded-full"
                style={{ width: fillWidth, background: `${C.buy}33` }}
            />
            <motion.p
                className={`pointer-events-none absolute inset-0 flex items-center justify-center text-center ${compact ? "text-[10px] whitespace-nowrap" : "text-[11px]"} font-bold tracking-wide`}
                style={{
                    color: C.buyDeep,
                    paddingLeft: knob + SLIDE_PAD * 2,
                    paddingRight: compact ? SLIDE_PAD * 2 : knob + SLIDE_PAD * 2,
                    opacity: busy || confirmed ? 1 : labelOpacity,
                }}
            >
                {busy ? busyLabel : confirmed ? doneLabel : label}
            </motion.p>
            <motion.div
                drag={busy || confirmed || disabled ? false : "x"}
                dragConstraints={{ left: 0, right: maxX }}
                dragElastic={0}
                dragMomentum={false}
                onDragEnd={() => {
                    if (maxX > 0 && x.get() >= maxX * 0.85) {
                        animate(x, maxX, { duration: 0.12 });
                        setConfirmed(true);
                        onConfirm();
                    } else {
                        animate(x, 0, { type: "spring", stiffness: 500, damping: 40 });
                    }
                }}
                className="absolute flex items-center justify-center rounded-full text-white"
                style={{
                    x,
                    top: SLIDE_PAD,
                    left: SLIDE_PAD,
                    width: knob,
                    height: knob,
                    background: C.buy,
                    boxShadow: "0 4px 10px -4px rgba(244, 81, 30, 0.75)",
                    cursor: disabled ? "not-allowed" : "grab",
                    touchAction: "pan-y",
                }}
                whileTap={disabled ? undefined : { cursor: "grabbing" }}
            >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
            </motion.div>
        </div>
    );
}

function sellerPricingForMode(seller, sortMode, includeGst) {
    if (sortMode === "min_moq") {
        return computeEffectivePricing(seller, moqInSaleUnits(seller), includeGst);
    }
    return bestAchievablePricing(seller, includeGst); // "best_price" and "fastest_delivery" both show effective-at-MOQ-style pricing here
}

const TREND_EPS = 5e-5;

// MUST match pricePerBaseUnit() in catalog.controller.js exactly.
function pricePerBaseUnit(price, packSize, masterPackSize) {
    const p = Number(price);
    if (!(p > 0)) return null;
    const pack = Number(packSize) > 0 ? Number(packSize) : 1;
    const master = Number(masterPackSize) > 0 ? Number(masterPackSize) : 1;
    return Math.round((p / (pack * master)) * 10000) / 10000;
}

// Mirrors the SQL rule: new price differs from the last shown one =>
// prev = last shown, cur = new. `pending` = not yet confirmed by the server.
function nextPriceTrend(trend, ppu) {
    if (ppu == null) return trend;
    if (!trend || trend.cur == null) return { cur: ppu, prev: null, dir: 0, pending: true };
    if (Math.abs(trend.cur - ppu) < TREND_EPS) return trend;
    return { cur: ppu, prev: trend.cur, dir: ppu < trend.cur ? -1 : 1, pending: true };
}

function applyLowestToItem(it, best) {
    const next = {
        ...it,
        lowest_price: best?.price ?? null,
        lowest_price_pack_size: best?.pack_size ?? null,
        lowest_price_master_pack_size: best?.units_per_master_pack ?? null,
        lowest_price_unit: best?.unit ?? null,
        lowest_price_gst_percent: best?.gst_percent ?? null,
        lowest_price_is_custom: best?.is_custom_priced ?? false,
        lowest_price_stock_type: best?.stock_type ?? null,
        lowest_price_available_stock: best?.stock_quantity ?? null,
        lowest_price_moq: best?.moq ?? null,
    };
    // undefined = row isn't tracked (e.g. search results) -> leave alone.
    // Out-of-stock "best" is never a shown price -> baseline is not touched.
    if (it.price_trend !== undefined && best && !isSellerOutOfStock(best)) {
        next.price_trend = nextPriceTrend(
            it.price_trend,
            pricePerBaseUnit(best.price, best.pack_size, best.units_per_master_pack)
        );
    }
    return next;
}

// Small filled triangle (ticker-style). Points down for a drop, up for a rise.
function TrendGlyph({ down, className }) {
    return (
        <svg viewBox="0 0 8 8" className={className} aria-hidden="true">
            <path d={down ? "M4 7 0.9 1.6h6.2z" : "M4 1 7.1 6.4H0.9z"} fill="currentColor" />
        </svg>
    );
}

// Green dot = cheaper than the last price you saw, red dot = more expensive.
// Optical alignment: digits sit a touch below the line box's geometric middle,
// so the dot is nudged down by this many whole pixels. Try 0, 1 or 2.
const DOT_NUDGE_Y = 1;

function PriceTrendBadge({ trend }) {
    const reduce = useReducedMotion();
    const dir = Number(trend?.dir) || 0;
    if (!dir || !(trend.prev > 0) || !(trend.cur > 0)) return null;

    const down = dir < 0;
    const pct = Math.abs((trend.cur - trend.prev) / trend.prev) * 100;
    const pctLabel = pct < 1 ? "<1%" : `${Math.round(pct)}%`;
    const color = down ? "#059669" : "#B3261E";
    const label = `Price ${down ? "dropped" : "rose"} ${pctLabel} since you last saw it`;

    const dotStyle = { gridArea: "1 / 1", width: 6, height: 6, borderRadius: "9999px", background: color, placeSelf: "center" };

    return (
        <motion.span
            // Re-key on any change so a new movement replays the entrance once.
            key={`${dir}-${trend.cur}`}
            role="img"
            aria-label={label}
            title={label}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="inline-flex shrink-0 select-none items-center gap-1.5 text-[10px] font-extrabold leading-none tracking-wide tabular-nums"
            style={{ color }}
        >
            {/* Dot + ripple */}
            <span
                aria-hidden
                className="shrink-0"
                style={{
                    display: "grid",
                    placeItems: "center",
                    width: 8,
                    height: 8,
                    position: "relative",
                    top: DOT_NUDGE_Y,
                }}
            >
                {!reduce && (
                    <motion.span
                        className="pointer-events-none"
                        style={dotStyle}
                        initial={{ opacity: 0.5, scale: 1 }}
                        animate={{ opacity: 0, scale: 3 }}
                        transition={{
                            duration: 1.1,
                            ease: "easeOut",
                            delay: 0.15,
                            repeat: Infinity,   // constant "live" pulse
                            repeatDelay: 0.4,
                        }}
                    />
                )}
                <motion.span
                    style={dotStyle}
                    initial={reduce ? false : { scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22, delay: 0.08 }}
                />
            </span>
            <span>{pctLabel}</span>
        </motion.span>
    );
}

function computeListingLowestFromSellers(sellers) {
    let bestIn = null;
    let bestOut = null;
    for (const s of sellers) {
        const price = Number(s.price);
        if (!(price > 0)) continue;
        if (isSellerOutOfStock(s)) {
            if (!bestOut || price < Number(bestOut.price)) bestOut = s;
        } else if (!bestIn || price < Number(bestIn.price)) {
            bestIn = s;
        }
    }
    return bestIn || bestOut;
}

// ─────────────────────────────────────────────────────────────────────────────
// DELIVERABILITY: which sellers can actually deliver to the buyer's selected address.
// Uses `dispatching_locations` on the seller row when the RPC provides it; otherwise
// lazily loads each seller's order constraints (max 6 at a time) into a module-level
// cache (60s TTL, shared across dropdowns), so reopening a list is instant.
// While a seller's data is still loading we treat it as deliverable (no false blocks);
// checkout re-validates on the server regardless.
// ─────────────────────────────────────────────────────────────────────────────
const CONSTRAINTS_TTL_MS = 60000;
const constraintsCache = new Map();    // submissionId -> { t, locations } | { t, failed: true }
const constraintsInflight = new Map(); // submissionId -> Promise

function loadDispatchingLocations(submissionId) {
    const hit = constraintsCache.get(submissionId);
    if (hit && Date.now() - hit.t < CONSTRAINTS_TTL_MS) return Promise.resolve(hit);
    if (constraintsInflight.has(submissionId)) return constraintsInflight.get(submissionId);

    const p = Promise.resolve()
        .then(() => fetchOrderConstraints(submissionId))
        .then((res) => {
            const entry = res?.success ? { t: Date.now(), locations: res.dispatchingLocations } : { t: Date.now(), failed: true };
            constraintsCache.set(submissionId, entry);
            return entry;
        })
        .catch(() => {
            const entry = { t: Date.now(), failed: true };
            constraintsCache.set(submissionId, entry);
            return entry;
        })
        .finally(() => { constraintsInflight.delete(submissionId); });

    constraintsInflight.set(submissionId, p);
    return p;
}

const hasEmbeddedLocations = (s) => Object.prototype.hasOwnProperty.call(s, "dispatching_locations");

function useSellerDeliverability(sellers, address, enabled) {
    const [version, setVersion] = useState(0);
    const aliveRef = useRef(true);
    useEffect(() => {
        aliveRef.current = true;
        return () => { aliveRef.current = false; };
    }, []);

    const city = address?.city || "";
    const state = address?.state || "";
    const pincode = address?.pincode || "";
    const active = !!enabled && /^\d{6}$/.test(pincode) && !!city && !!state;

    const idsKey = active
        ? sellers.filter((s) => s.submission_id && !hasEmbeddedLocations(s)).map((s) => s.submission_id).join(",")
        : "";

    useEffect(() => {
        if (!active || !idsKey) return;
        const ids = idsKey.split(",").filter(Boolean);
        let cancelled = false;
        (async () => {
            for (let i = 0; i < ids.length; i += 6) {
                await Promise.all(ids.slice(i, i + 6).map(loadDispatchingLocations));
                if (cancelled || !aliveRef.current) return;
                setVersion((v) => v + 1);
            }
        })();
        return () => { cancelled = true; };
    }, [active, idsKey]);

    // Returns null when deliverable/unknown, or the { serviceable:false, message } status.
    const check = (s) => {
        if (!active) return null;
        let locations;
        if (hasEmbeddedLocations(s)) {
            locations = s.dispatching_locations;
        } else {
            const hit = constraintsCache.get(s.submission_id);
            if (!hit || hit.failed) return null;
            locations = hit.locations;
        }
        const status = checkLocationServiceable(locations, { state, city });
        return status && status.serviceable === false ? status : null;
    };

    return { check, version };
}

// ─────────────────────────────────────────────────────────────────────────────
// SKELETONS
// ─────────────────────────────────────────────────────────────────────────────

// Mirrors the real ProductRow layout (96px image, 3 columns) so the page
// doesn't jump when real rows replace it.
function RowSkeleton() {
    const bar = (cls) => <div className={`animate-pulse rounded-full ${cls}`} style={{ background: C.hairSoft }} />;
    return (
        <div className="grid min-h-[9rem] w-full grid-cols-[5.25rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:min-h-[10rem] sm:px-4">
            <div className="flex items-center justify-center">
                <div className="h-28 w-[5.25rem] shrink-0 animate-pulse rounded-xl sm:h-32 sm:w-24" style={{ background: C.hairSoft }} />
            </div>
            <div className="min-w-0 space-y-2">
                {bar("h-3 w-4/5")}
                {bar("h-2.5 w-3/5")}
                {bar("h-2 w-2/5")}
                {bar("h-2.5 w-1/2")}
            </div>
            <div className="flex flex-col items-end gap-1.5">
                {bar("h-4 w-4")}
                {bar("h-3 w-14")}
                {bar("h-3 w-16")}
                {bar("h-3 w-12")}
            </div>
        </div>
    );
}

// Shown while the banner plan is loading.
function BannerBlockSkeleton() {
    return (
        <div className="px-2.5 py-3 sm:px-3">
            <div className="aspect-[16/9] w-full animate-pulse rounded-2xl" style={{ background: C.hairSoft }} />
        </div>
    );
}

// Shown inside the seller dropdown while sellers load.
function SellerRowSkeleton() {
    const bar = (cls) => <div className={`animate-pulse rounded-full ${cls}`} style={{ background: C.hairSoft }} />;
    return (
        <div className="flex items-start gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-1.5">
                {bar("h-2.5 w-3/5")}
                {bar("h-2 w-2/5")}
                {bar("h-4 w-24")}
            </div>
            <div className="flex w-[9.5rem] shrink-0 flex-col items-end gap-1.5">
                {bar("h-3 w-16")}
                {bar("h-3 w-12")}
                <div className="h-8 w-full animate-pulse rounded-full" style={{ background: C.hairSoft }} />
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// SELLER (SHOP) VIEW — the dropdown content when a single seller's store is
// open. Same look as the old store-view strip: a MOQ / Delivery / Freight spec
// grid, then the seller's price and ONE "Buy now" button on every screen size
// (no swipe slider here). No seller name (the page is already that seller),
// no "Sell this product".
// ─────────────────────────────────────────────────────────────────────────────
function ShopOfferPanel({ seller, outOfStock, notDeliverable, buyerAddress, isOwn, onBuy, onShare, onEdit }) {
    const moq = Number(seller.moq);
    const isMaster = priceUnitLabel(seller.units_per_master_pack) === "master pack";
    const moqValue = isMaster
        ? `${fmtQty(moq)} M Pack`
        : `${fmtQty(moq)} Pack${moq === 1 ? "" : "s"}`;
    const days = seller.total_delivery_days;

    const cells = [
        seller.moq != null ? { key: "moq", label: "MOQ", Icon: Package, value: moqValue } : null,
        days != null
            ? { key: "eta", label: "Delivery", Icon: Clock, value: `~${days} ${Number(days) === 1 ? "day" : "days"}` }
            : null,
        { key: "freight", label: "Freight", Icon: Truck, value: seller.freight_included ? "Included" : "Extra", accent: !!seller.freight_included },
    ].filter(Boolean);

    let action;
    if (isOwn) {
        action = (
            <div className="flex shrink-0 items-stretch gap-1.5">
                <button
                    type="button"
                    aria-label="Share"
                    onClick={(e) => { e.stopPropagation(); onShare?.(); }}
                    className="flex w-11 items-center justify-center rounded-lg border bg-white transition-colors hover:bg-black/[0.03] active:scale-[0.97]"
                    style={{ borderColor: C.hair, color: C.ink }}
                >
                    <Share2 className="h-4 w-4" strokeWidth={2.3} />
                </button>
                <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onEdit?.(); }}
                    className="flex items-center justify-center gap-1 rounded-lg px-3 text-[12px] font-bold tracking-wide text-white active:scale-[0.97]"
                    style={{ background: C.primary }}
                >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={2.3} /> Edit
                </button>
            </div>
        );
    } else if (outOfStock) {
        action = (
            <div className="flex w-24 shrink-0 items-center justify-center rounded-lg px-1 text-center text-[10.5px] font-extrabold leading-tight tracking-wide"
                style={{ background: "#f1f1f1", color: C.muted }}>OUT OF STOCK</div>
        );
    } else if (notDeliverable) {
        action = (
            <div className="flex w-24 shrink-0 items-center justify-center gap-1 rounded-lg px-1 text-center text-[10px] font-extrabold leading-tight tracking-wide"
                style={{ background: "#FDECEC", color: "#B3261E" }}>
                <Ban className="h-3 w-3 shrink-0" strokeWidth={2.8} /> NOT DELIVERABLE
            </div>
        );
    } else {
        action = (
            <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onBuy(); }}
                className="flex w-24 shrink-0 items-center justify-center rounded-lg bg-[#F4511E] text-[13px] font-extrabold tracking-wide text-white shadow-[0_6px_14px_-8px_rgba(244,81,30,0.8)] transition hover:bg-[#D83F0E] active:scale-95"
            >
                Buy now
            </button>
        );
    }

    return (
        <div className="py-2.5">
            <div className="flex items-stretch gap-2">
                <div
                    className="grid min-w-0 flex-1 overflow-hidden rounded-xl border"
                    style={{
                        gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))`,
                        borderColor: C.hair,
                        background: "#fff",
                    }}
                >
                    {cells.map(({ key, label, Icon, value, accent }, i) => (
                        <div
                            key={key}
                            className="flex min-w-0 flex-col items-center justify-center gap-0.5 px-1.5 py-2 text-center"
                            style={i > 0 ? { borderLeft: `1px solid ${C.hairSoft}` } : undefined}
                        >
                            <span className="flex items-center gap-1 text-[8.5px] font-bold uppercase leading-none tracking-wider" style={{ color: C.muted }}>
                                <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} />
                                {label}
                            </span>
                            <span
                                className="w-full truncate text-[11.5px] font-extrabold leading-tight"
                                style={{ color: accent ? "#006F83" : C.ink }}
                            >
                                {value}
                            </span>
                        </div>
                    ))}
                </div>
                {action}
            </div>
            {!isOwn && !outOfStock && notDeliverable && (
                <p className="mt-1.5 text-right text-[10.5px] font-semibold leading-snug tracking-wide" style={{ color: C.muted }}>
                    Doesn't ship to {buyerAddress?.city}{buyerAddress?.state ? `, ${buyerAddress.state}` : ""}
                </p>
            )}
        </div>
    );
}

function ShopPanelSkeleton() {
    return (
        <div className="flex items-stretch gap-2 py-2.5">
            <div className="h-[3rem] min-w-0 flex-1 animate-pulse rounded-xl" style={{ background: C.hairSoft }} />
            <div className="w-24 shrink-0 animate-pulse rounded-lg" style={{ background: C.hairSoft }} />
        </div>
    );
}

// Seller (shop) view: one seller's offer shown INLINE under its product row (no dropdown).
function ShopOfferCard({ seller, includeGst, token, isLoggedIn, outOfStock, notDeliverable, buyerAddress, isOwn, onRequireLogin, onBuy, onShare, onEdit, onToast }) {
    const moq = Number(seller.moq);
    const isMaster = priceUnitLabel(seller.units_per_master_pack) === "master pack";
    const moqValue = isMaster ? `${fmtQty(moq)} M Pack` : `${fmtQty(moq)} Pack${moq === 1 ? "" : "s"}`;
    const days = seller.total_delivery_days;

    const cells = [
        seller.moq != null ? { key: "moq", label: "MOQ", Icon: Package, value: moqValue } : null,
        days != null ? { key: "eta", label: "Delivery", Icon: Clock, value: `~${days} ${Number(days) === 1 ? "day" : "days"}` } : null,
        { key: "freight", label: "Freight", Icon: Truck, value: seller.freight_included ? "Included" : "Extra", accent: !!seller.freight_included },
    ].filter(Boolean);

    return (
        <div className="pt-1">
            <div className="grid overflow-hidden rounded-xl border bg-white" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))`, borderColor: C.hair }}>
                {cells.map(({ key, label, Icon, value, accent }, i) => (
                    <div key={key} className="flex min-w-0 flex-col items-center justify-center gap-0.5 px-1.5 py-2 text-center"
                        style={i > 0 ? { borderLeft: `1px solid ${C.hairSoft}` } : undefined}>
                        <span className="flex items-center gap-1 text-[9.5px] font-bold uppercase leading-none tracking-wider" style={{ color: C.muted }}>
                            <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} /> {label}
                        </span>
                        <span className="w-full truncate text-[12.5px] font-extrabold leading-tight" style={{ color: accent ? "#006F83" : C.ink }}>{value}</span>
                    </div>
                ))}
            </div>

            {isOwn ? (
                <div className="mt-3 flex items-stretch gap-2">
                    <button type="button" aria-label="Share" onClick={onShare}
                        className="flex h-11 w-12 items-center justify-center rounded-xl border bg-white active:scale-[0.97]" style={{ borderColor: C.hair, color: C.ink }}>
                        <Share2 className="h-4 w-4" strokeWidth={2.3} />
                    </button>
                    <button type="button" onClick={onEdit}
                        className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-extrabold text-white active:scale-[0.98]" style={{ background: C.primary }}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2.3} /> Edit listing
                    </button>
                </div>
            ) : outOfStock ? (
                <div className="mt-3 flex h-11 items-center justify-center rounded-xl text-[12px] font-extrabold tracking-wide" style={{ background: "#f1f1f1", color: C.muted }}>OUT OF STOCK</div>
            ) : notDeliverable ? (
                <div className="mt-3 rounded-xl px-3 py-2.5 text-center" style={{ background: "#FDECEC", color: "#B3261E" }}>
                    <p className="flex items-center justify-center gap-1 text-[12px] font-extrabold"><Ban className="h-3.5 w-3.5" strokeWidth={2.8} /> NOT DELIVERABLE</p>
                    <p className="mt-0.5 text-[11.5px] font-semibold">Doesn't ship to {buyerAddress?.city}{buyerAddress?.state ? `, ${buyerAddress.state}` : ""}</p>
                </div>
            ) : (
                <OfferActions variant="shop" seller={seller} includeGst={includeGst} token={token} isLoggedIn={isLoggedIn}
                    onRequireLogin={onRequireLogin} onBuyNow={onBuy} onToast={onToast} />
            )}

            <ProductQA
                submissionId={seller.submission_id}
                sellerName={seller.display_name}
                isOwn={isOwn}
                isLoggedIn={isLoggedIn}
                onRequireLogin={onRequireLogin}
                onToast={onToast}
            />
        </div>
    );
}

function ShopRowOffer({ item, version, getOffer, includeGst, token, isLoggedIn, isOwnShop, buyerAddress, onRequireLogin, onBuy, onShare, onEdit, onToast }) {
    const ref = useRef(null);
    const [visible, setVisible] = useState(false);
    const [state, setState] = useState({ loading: true, offer: null, error: null });

    useEffect(() => {
        const el = ref.current;
        if (!el || visible) return undefined;
        if (typeof IntersectionObserver === "undefined") { setVisible(true); return undefined; }
        const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } }, { rootMargin: "500px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [visible]);

    useEffect(() => {
        if (!visible) return undefined;
        let alive = true;
        getOffer(item.id).then((res) => {
            if (!alive) return;
            if (res?.success && res.offer) setState({ loading: false, offer: res.offer, error: null });
            else setState({ loading: false, offer: null, error: res?.code === "LISTING_GONE" ? "No longer available." : "Couldn't load this seller's offer." });
        });
        return () => { alive = false; };
    }, [visible, item.id, version, getOffer]);

    const offer = state.offer;
    const { check } = useSellerDeliverability(offer ? [offer] : EMPTY, buyerAddress, isLoggedIn);

    let body;
    if (!visible || state.loading) body = <ShopPanelSkeleton />;
    else if (state.error) body = <p className="py-3 text-center text-[12px] font-semibold" style={{ color: C.muted }}>{state.error}</p>;
    else {
        const out = isSellerOutOfStock(offer);
        const own = isOwnShop || isOwnSellerRow(offer, null);
        body = (
            <ShopOfferCard
                seller={offer} includeGst={includeGst} token={token} isLoggedIn={isLoggedIn}
                outOfStock={out} notDeliverable={!own && !out && isLoggedIn ? check(offer) : null}
                buyerAddress={buyerAddress} isOwn={own} onRequireLogin={onRequireLogin}
                onBuy={(quantity, basis) => onBuy(offer, { quantity, basis })}
                onShare={() => onShare(offer)} onEdit={() => onEdit(offer.submission_id)} onToast={onToast}
            />
        );
    }
    return <div ref={ref} className="px-3 pb-4 sm:px-4">{body}</div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// GROUP BANNER GALLERY — shown at the top of a variants view (?group=).
//
// A group can carry banners in several shapes (16:9, 4:3, 1:1, 3:4). Each image
// is measured, snapped to the nearest of those four ratios, and packed into
// "justified" rows: inside a row every image gets a width proportional to its
// ratio, so all images in that row share the SAME height and the row fills the
// width exactly — no gaps, no stretching. How many images fit per row depends
// on the screen (1 / 2 / 3 columns), so phones get big, tappable banners and
// desktops get a tidy mosaic. Tap an image to zoom it.
// ─────────────────────────────────────────────────────────────────────────────
const BANNER_RATIOS = [16 / 9, 4 / 3, 1, 3 / 4];
const ROW_TARGETS = [1.75, 2.7, 3.4]; // sum of ratios per row, for 1 / 2 / 3 columns

function snapBannerRatio(r) {
    if (!(r > 0)) return 16 / 9;
    let best = BANNER_RATIOS[0];
    let bestD = Infinity;
    for (const s of BANNER_RATIOS) {
        const d = Math.abs(Math.log(r / s));
        if (d < bestD) { bestD = d; best = s; }
    }
    return best;
}

const IMG_URL_RE = /\.(jpe?g|png|webp|avif|gif|svg)(\?|#|$)/i;
const IMG_PATH_RE = /\/(storage|images?|uploads?|media)\//i;
const IMG_KEY_RE = /(image|img|banner|photo|picture|media|cover|hero|poster)/i;
const SKIP_KEY_RE = /(preview|thumb|logo|icon|avatar|link|href|slug|brand)/i;

function isImageUrl(v) {
    if (typeof v !== "string" || v.length < 5) return false;
    if (v.startsWith("data:image/")) return true;
    if (!(/^(https?:)?\/\//i.test(v) || v.startsWith("/"))) return false;
    return IMG_URL_RE.test(v) || IMG_PATH_RE.test(v);
}

// "16:9" / "16x9" / "image_4_3" / 1.33 -> number
function parseRatioHint(v) {
    if (typeof v === "number") return v > 0 ? v : null;
    if (typeof v !== "string") return null;
    const m = v.match(/(\d+(?:\.\d+)?)\s*[:/x_-]\s*(\d+(?:\.\d+)?)/i);
    return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
}

// Collects banner image URLs (+ a ratio hint when the data states one) from
// whatever shape the banner object has: single fields (image_16x9…), arrays of
// URLs, arrays of { url, aspect_ratio | width/height }, or { "16:9": url }.
// The real ratio is still measured from the pixels, so a missing hint is fine.
function extractBannerImages(source) {
    const out = [];
    const seen = new Set();
    const push = (url, ratio) => {
        if (!isImageUrl(url) || seen.has(url)) return;
        seen.add(url);
        out.push({ url, ratio: ratio || null });
    };
    const fromObj = (o) => {
        const url = o.url || o.image_url || o.imageUrl || o.src || o.image || o.path;
        const w = Number(o.width), h = Number(o.height);
        const r = parseRatioHint(o.aspect_ratio ?? o.aspectRatio ?? o.ratio ?? o.aspect) || (w > 0 && h > 0 ? w / h : null);
        if (typeof url === "string") push(url, r);
    };
    const walk = (val, key, depth) => {
        if (depth > 2 || val == null) return;
        const keyOk = IMG_KEY_RE.test(key) && !SKIP_KEY_RE.test(key);
        if (typeof val === "string") { if (keyOk) push(val, parseRatioHint(key)); return; }
        if (Array.isArray(val)) {
            if (!keyOk) return;
            val.forEach((v) => {
                if (typeof v === "string") push(v, null);
                else if (v && typeof v === "object") fromObj(v);
            });
            return;
        }
        if (typeof val === "object") {
            if (SKIP_KEY_RE.test(key)) return;
            if (IMG_KEY_RE.test(key)) fromObj(val);
            for (const [k, v] of Object.entries(val)) {
                walk(v, IMG_KEY_RE.test(key) && !IMG_KEY_RE.test(k) ? `${key}_${k}` : k, depth + 1);
            }
        }
    };
    if (source && typeof source === "object") {
        for (const [k, v] of Object.entries(source)) walk(v, k, 0);
    }
    return out;
}

// Greedy "justified rows". A short last row is folded into the row before it
// when it's tiny, otherwise it keeps a proportional width (centred).
function packBannerRows(list, target) {
    const rows = [];
    let cur = [];
    let sum = 0;
    for (const it of list) {
        cur.push(it);
        sum += it.ratio;
        if (sum >= target) { rows.push({ items: cur, sum }); cur = []; sum = 0; }
    }
    if (cur.length) {
        if (rows.length && sum < target * 0.5) {
            const last = rows[rows.length - 1];
            last.items.push(...cur);
            last.sum += sum;
        } else {
            rows.push({ items: cur, sum });
        }
    }
    return rows;
}

function BannerGallerySkeleton() {
    return (
        <div className="aspect-[16/9] w-full animate-pulse" style={{ background: C.hairSoft, borderBottom: `3px solid ${C.brand}` }} />
    );
}

function GroupBannerGallery({ images, loading, columnCount, onOpen }) {
    const [ratios, setRatios] = useState({});     // url -> measured ratio, 0 = failed to load
    const [timedOut, setTimedOut] = useState(false);

    const urlsKey = images.map((i) => i.url).join("|");

    // Measure every image that didn't come with a ratio, BEFORE laying out,
    // so the gallery doesn't reshuffle when images finish loading.
    useEffect(() => {
        let alive = true;
        setTimedOut(false);
        const unresolved = images.filter((i) => !i.ratio && ratios[i.url] === undefined);
        unresolved.forEach(({ url }) => {
            const im = new Image();
            im.onload = () => { if (alive) setRatios((p) => ({ ...p, [url]: im.naturalWidth / (im.naturalHeight || 1) || 16 / 9 })); };
            im.onerror = () => { if (alive) setRatios((p) => ({ ...p, [url]: 0 })); };
            im.src = resizedImageUrl(url, { width: 320 });
        });
        const t = unresolved.length ? setTimeout(() => alive && setTimedOut(true), 3000) : null;
        return () => { alive = false; clearTimeout(t); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [urlsKey]);

    if (!images.length) return loading ? <BannerGallerySkeleton /> : null;

    const pending = images.some((i) => !i.ratio && ratios[i.url] === undefined);
    if (pending && !timedOut) return <BannerGallerySkeleton />;

    const tiles = images
        .filter((i) => ratios[i.url] !== 0)
        .map((i) => ({ url: i.url, ratio: snapBannerRatio(i.ratio || ratios[i.url] || 16 / 9) }));
    if (!tiles.length) return null;

    const allUrls = tiles.map((t) => t.url);
    const target = ROW_TARGETS[Math.min(Math.max(columnCount, 1), 3) - 1];
    const rows = tiles.length === 1 ? [] : packBannerRows(tiles, target);

    const Tile = ({ t, sizes, priority, style }) => (
        <div
            className="relative min-w-0 overflow-hidden"
            style={{ background: C.imgBg, aspectRatio: t.ratio, ...style }}
        >
            <img
                src={resizedImageUrl(t.url, { width: 960 })}
                srcSet={`${resizedImageUrl(t.url, { width: 480 })} 480w, ${resizedImageUrl(t.url, { width: 960 })} 960w, ${resizedImageUrl(t.url, { width: 1600 })} 1600w`}
                sizes={sizes}
                alt=""
                referrerPolicy="no-referrer"
                loading={priority ? "eager" : "lazy"}
                decoding="async"
                draggable={false}
                className="h-full w-full select-none object-cover"
            />
        </div>
    );

    return (
        <section
            aria-label="Banner"
            className="overflow-hidden"
            style={{ borderBottom: `3px solid ${C.brand}` }}
        >
            {tiles.length === 1 ? (
                <div className="mx-auto" style={{ width: "100%", maxWidth: `min(100%, calc(${tiles[0].ratio} * 55vh))` }}>
                    <Tile t={tiles[0]} priority sizes="(min-width: 1280px) 1280px, 100vw" style={{ width: "100%" }} />
                </div>
            ) : (
                <div className="flex flex-col gap-[2px]">
                    {rows.map((row, ri) => {
                        const widthPct = Math.min(1, row.sum / target) * 100;
                        return (
                            <div key={ri} className="mx-auto flex w-full gap-[2px]" style={{ maxWidth: `${widthPct}%` }}>
                                {row.items.map((t) => (
                                    <Tile
                                        key={t.url}
                                        t={t}
                                        priority={ri === 0}
                                        sizes={`(min-width: 1280px) ${Math.round((1280 * t.ratio) / row.sum)}px, ${Math.round((100 * t.ratio) / row.sum)}vw`}
                                        style={{ flex: `${t.ratio} 1 0%` }}
                                    />
                                ))}
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

// Inline seller accordion. `state` is { loading, items, error, total,
// hasMore } for this item's fetch — items already arrive from the
// backend correctly ordered for whichever `sortMode` was requested.
//
// `shopMode`: seller (shop) view — the whole page is one seller, so the
// dropdown renders ShopOfferPanel (no seller name, no "Sell this product", Buy
// now button only). `isOwnShop`: that seller is the signed-in user.
function SellerDropdown({
    item, state, onBuySeller, onSell, includeGst, sortMode, onSortModeChange,
    currentUserId, onRequireLogin, isLoggedIn, buyerAddress, navigate,
    token, onOwnListingPriceApplied, onOwnListingPatched, onOwnListingSaved, onEditOwnListing,
    shopMode = false, isOwnShop = false, onShareProduct, onToast,
}) {
    const { loading, isRefreshing, items = [], error, total = 0, hasMore } = state || {};

    const { ref: listRef, handleWheel } = useLenisPreventToggle();
    const { check: checkDeliverable, version: deliverabilityVersion } = useSellerDeliverability(items, buyerAddress, isLoggedIn);

    // Only the very first fetch (nothing on screen yet) shows the skeleton.
    const showSkeleton = loading && items.length === 0;

    const hasKnownDestination = !!(buyerAddress?.city && buyerAddress?.state);
    const availableSortOptions = useMemo(
        () => (hasKnownDestination ? SELLER_SORT_OPTIONS : SELLER_SORT_OPTIONS.filter((o) => o.value !== "fastest_delivery")),
        [hasKnownDestination]
    );

    const sortedItems = useMemo(() => {
        if (!items.length) return items;

        let list = items;
        if (sortMode === "best_price") {
            const withMeta = items.map((s) => ({ s, pricing: bestAchievablePricing(s, includeGst) }));
            withMeta.sort((a, b) => (a.pricing?.pack?.final ?? Infinity) - (b.pricing?.pack?.final ?? Infinity));
            list = withMeta.map((x) => x.s);
        }

        // Stable split: in-stock sellers keep their sorted order on top,
        // out-of-stock sellers keep theirs at the bottom.
        const inStock = [];
        const outOfStock = [];
        list.forEach((s) => (isSellerOutOfStock(s) ? outOfStock : inStock).push(s));
        return outOfStock.length ? [...inStock, ...outOfStock] : list;
    }, [items, sortMode, includeGst]);

    // "Fastest" badge must never land on an out-of-stock or non-deliverable seller.
    const fastestSubmissionId = useMemo(() => {
        if (sortMode !== "fastest_delivery" || !hasKnownDestination) return null;
        return sortedItems.find((s) => !isSellerOutOfStock(s) && !checkDeliverable(s))?.submission_id ?? null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortMode, hasKnownDestination, sortedItems, deliverabilityVersion]);

    const firstOutOfStockId = useMemo(
        () => sortedItems.find(isSellerOutOfStock)?.submission_id ?? null,
        [sortedItems]
    );

    const alreadySelling = item?.has_own_listing === true;

    const [savingOwnPriceId, setSavingOwnPriceId] = useState(null);

    // Runs when the own-listing modal's slide-to-confirm completes. Saves the
    // price, the staged promotion plan, or both, then always re-syncs the row
    // from the server (which also repairs the optimistic price after a failure).
    const handleOwnPriceSave = async (submissionId, { basePrice, priceBasis, finalInclusive, priceChanged, promotionServices }) => {
        setSavingOwnPriceId(submissionId);
        let priceOk = null;
        let promoOk = null;
        let failMsg = null;

        if (priceChanged) {
            onOwnListingPriceApplied?.(submissionId, finalInclusive);
            const payload = { basePrice: String(basePrice), priceBasis, gstInclusive: false };
            let res = null;
            try { res = await updateSellerProductSubmission(token, submissionId, payload); } catch { res = null; }
            priceOk = !!res?.success;
            if (!priceOk) failMsg = res?.message || "Couldn't update the price. Try again.";
        }

        if (promotionServices) {
            const r = await savePromotionPlan(token, submissionId, promotionServices);
            promoOk = r.ok;
            if (r.ok) onOwnListingPatched?.(submissionId, r.patch);
            else failMsg = failMsg || r.message || "Couldn't update the promotion. Try again.";
        }

        setSavingOwnPriceId(null);
        onOwnListingSaved?.(saveResultMessage({ priceOk, promoOk, failMsg }));
    };

    return (
        <motion.div
            key="dropdown"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE }}
            className="overflow-hidden"
        >
            <div className="border-b px-3 py-2.5 sm:px-4" style={{ borderColor: C.hairSoft, background: "#FCFBF9" }}>
                <div className="flex flex-nowrap items-center justify-end gap-2 pb-2 overflow-x-auto">
                    {/* Pills stay mounted through a sort switch — never gated on loading */}
                    {items.length > 1 && (
                        <SellerSortToggle value={sortMode} onChange={onSortModeChange} options={availableSortOptions} />
                    )}
                </div>

                <div
                    ref={listRef}
                    onWheel={handleWheel}
                    className="max-h-[26rem] overflow-y-auto overscroll-contain seller-scroll"
                    style={{ scrollbarGutter: "stable" }}
                >
                    {showSkeleton ? (
                        <div className="flex flex-col divide-y" style={{ borderColor: C.hairSoft }}>
                            {shopMode
                                ? <ShopPanelSkeleton />
                                : <><SellerRowSkeleton /><SellerRowSkeleton /></>}
                        </div>
                    ) : error ? (
                        <p className="py-3 text-center text-[12px] font-semibold" style={{ color: C.muted }}>{error}</p>
                    ) : sortedItems.length === 0 ? (
                        <p className="py-3 text-center text-[12px] font-semibold" style={{ color: C.muted }}>
                            {shopMode ? "This seller isn't listing this product." : "No sellers listing this yet."}
                        </p>
                    ) : shopMode ? (
                        <div style={{ opacity: isRefreshing ? 0.7 : 1, transition: "opacity 0.15s ease" }}>
                            {sortedItems.map((s) => {
                                const outOfStock = isSellerOutOfStock(s);
                                const isOwn = isOwnSellerRow(s, currentUserId) || isOwnShop;
                                const notDeliverable = !isOwn && !outOfStock && isLoggedIn ? checkDeliverable(s) : null;
                                const pricing = computeEffectivePricing(s, moqInSaleUnits(s), includeGst);
                                return (
                                    <ShopOfferPanel
                                        key={s.submission_id}
                                        seller={s}
                                        pricing={pricing}
                                        outOfStock={outOfStock}
                                        notDeliverable={notDeliverable}
                                        buyerAddress={buyerAddress}
                                        isOwn={isOwn}
                                        onBuy={() => onBuySeller(s)}
                                        onShare={() => onShareProduct?.(s)}
                                        onEdit={() => onEditOwnListing(s.submission_id)}
                                    />
                                );
                            })}
                        </div>
                    ) : (
                        <div className="flex flex-col divide-y" style={{ borderColor: C.hairSoft, opacity: isRefreshing ? 0.7 : 1, transition: "opacity 0.15s ease" }}>
                            {sortedItems.map((s) => {
                                const pricing = computeEffectivePricing(s, moqInSaleUnits(s), includeGst);
                                const outOfStock = isSellerOutOfStock(s);
                                const isOwn = isOwnSellerRow(s, currentUserId);
                                const notDeliverable = !isOwn && !outOfStock && isLoggedIn ? checkDeliverable(s) : null;
                                const totalDeliveryDays = s.total_delivery_days;
                                const isFastest = fastestSubmissionId != null && s.submission_id === fastestSubmissionId;

                                return (

                                    <Fragment key={s.submission_id}>
                                        {s.submission_id === firstOutOfStockId && (
                                            <p
                                                className="pt-3 pb-1 text-[10px] font-extrabold uppercase tracking-[0.13em]"
                                                style={{ color: C.muted }}
                                            >
                                                Out of stock
                                            </p>
                                        )}

                                        <motion.div
                                            layout
                                            transition={{ layout: { duration: 0.35, ease: EASE } }}
                                            className="bg-[#FCFBF9] px-1 py-3 text-left"
                                            style={
                                                outOfStock
                                                    ? { opacity: 0.5 }
                                                    : notDeliverable
                                                        ? { opacity: 0.75 }
                                                        : undefined
                                            }
                                        >
                                            {/* ROW 1 — SHOP NAME: FULL WIDTH */}
                                            <div className="mb-2 min-w-0">
                                                <p
                                                    className="text-[15px] sm:text-[15.5px] font-extrabold leading-snug tracking-[0.025em] break-words"
                                                    style={{ color: C.ink }}
                                                >
                                                    {s.display_name}{isOwn ? " (You)" : ""}
                                                </p>
                                            </div>

                                            {/* ROW 2 — SELLER DETAILS + PRICE */}
                                            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">

                                                {/* COL 1 — LOCATION + MOQ + DELIVERY + DISCOUNT */}
                                                <div className="min-w-0">

                                                    {/* LOCATION */}
                                                    {(s.city || s.state) && (
                                                        <p
                                                            className="flex min-w-0 items-center gap-1 text-[11.5px] font-medium leading-snug tracking-[0.055em]"
                                                            style={{ color: C.muted }}
                                                        >
                                                            <MapPin className="h-3 w-3 shrink-0" />
                                                            <span className="truncate">
                                                                {[s.city, s.state].filter(Boolean).join(", ")}
                                                            </span>
                                                        </p>
                                                    )}

                                                    {/* MOQ + DELIVERY */}
                                                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">

                                                        <span
                                                            className="text-[12px] font-bold leading-snug tracking-[0.045em]"
                                                            style={{ color: C.ink }}
                                                        >
                                                            {s.moq
                                                                ? `MOQ ${s.moq} ${priceUnitLabel(s.units_per_master_pack)}`
                                                                : priceUnitLabel(s.units_per_master_pack)}
                                                        </span>

                                                        {!notDeliverable && totalDeliveryDays != null && (
                                                            <span
                                                                className="text-[11.5px] font-semibold leading-snug tracking-[0.04em]"
                                                                style={{ color: C.muted }}
                                                            >
                                                                · ~{totalDeliveryDays}d delivery
                                                            </span>
                                                        )}
                                                    </div>

                                                    {/* QUANTITY DISCOUNT */}
                                                    {!notDeliverable &&
                                                        !s.is_custom_priced &&
                                                        pricing?.discountPercent > 0 && (
                                                            <p
                                                                className="mt-1 text-[11.5px] font-bold leading-snug tracking-[0.055em]"
                                                                style={{ color: C.primary }}
                                                            >
                                                                {pricing.saleQty}+ {pricing.saleUnit}
                                                                {pricing.saleQty === 1 ? "" : "s"}:{" "}
                                                                {pricing.discountPercent}% off
                                                            </p>
                                                        )}
                                                </div>

                                                {/* COL 2 — PRICE / AVAILABILITY */}
                                                <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5 text-right">

                                                    {outOfStock ? (
                                                        <span
                                                            className="rounded-full px-2 py-1 text-[10px] font-extrabold tracking-[0.12em]"
                                                            style={{
                                                                background: "#f1f1f1",
                                                                color: C.muted
                                                            }}
                                                        >
                                                            OUT OF STOCK
                                                        </span>
                                                    ) : notDeliverable ? (
                                                        <div className="flex max-w-[9.5rem] flex-col items-end gap-1">

                                                            <span
                                                                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-extrabold tracking-[0.1em]"
                                                                style={{
                                                                    background: "#FDECEC",
                                                                    color: "#B3261E"
                                                                }}
                                                            >
                                                                <Ban
                                                                    className="h-2.5 w-2.5"
                                                                    strokeWidth={2.8}
                                                                />
                                                                NOT DELIVERABLE
                                                            </span>

                                                            <span
                                                                className="text-[10.5px] font-semibold leading-snug tracking-[0.035em]"
                                                                style={{ color: C.muted }}
                                                            >
                                                                Doesn't ship to {buyerAddress?.city}
                                                                {buyerAddress?.state
                                                                    ? `, ${buyerAddress.state}`
                                                                    : ""}
                                                            </span>
                                                        </div>
                                                    ) : isOwn ? (
                                                        <OwnListingPriceCell
                                                            seller={s}
                                                            includeGst={includeGst}
                                                            token={token}
                                                            submitting={savingOwnPriceId === s.submission_id}
                                                            onApply={(payload) =>
                                                                handleOwnPriceSave(s.submission_id, payload)
                                                            }
                                                        />
                                                    ) : (
                                                        <SellerPriceBlock
                                                            pricing={pricing}
                                                            unit={s.unit}
                                                        />
                                                    )}
                                                </div>
                                            </div>

                                            {/* ROW 3 — FREIGHT + FASTEST BADGES */}
                                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                <FreightPill included={s.freight_included} />
                                                {isFastest && <FastestBadge />}
                                            </div>

                                            {/* ROW 4 — EDIT LISTING */}
                                            {isOwn && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onEditOwnListing(s.submission_id);
                                                    }}
                                                    className="relative z-10 mt-2.5 rounded-lg px-3 py-1.5 text-[12px] font-bold tracking-[0.07em] text-white"
                                                    style={{ background: C.primary }}
                                                >
                                                    Edit listing
                                                </button>
                                            )}

                                            {/* ROW 5 — QUANTITY + TOTAL + BUY ACTIONS */}
                                            {!outOfStock && !notDeliverable && !isOwn && (
                                                <OfferActions
                                                    variant="list"
                                                    seller={s}
                                                    includeGst={includeGst}
                                                    token={token}
                                                    isLoggedIn={isLoggedIn}
                                                    onRequireLogin={onRequireLogin}
                                                    onBuyNow={(quantity, basis) =>
                                                        onBuySeller(s, { quantity, basis })
                                                    }
                                                    onToast={onToast}
                                                />
                                            )}

                                            {/* ROW 6: QUESTIONS & ANSWERS */}
                                            <ProductQA
                                                submissionId={s.submission_id}
                                                sellerName={s.display_name}
                                                isOwn={isOwn}
                                                isLoggedIn={isLoggedIn}
                                                onRequireLogin={onRequireLogin}
                                                onToast={onToast}
                                            />
                                        </motion.div>
                                    </Fragment>

                                );
                            })}
                            {hasMore && (
                                <p className="pt-2 text-center text-[11px] font-semibold" style={{ color: C.muted }}>
                                    +{Math.max(total - items.length, 0)} more sellers
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {!showSkeleton && !alreadySelling && !shopMode && (
                    <button
                        onClick={onSell}
                        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border-2 border-[#1E78D6] bg-[#1E78D6] px-3 py-2 text-[14.5px] font-bold tracking-wide text-white shadow-[0_8px_16px_-10px_rgba(30,120,214,0.9)] transition-colors duration-150 hover:border-[#1666B8] hover:bg-[#1666B8] active:scale-[0.99]"
                    >
                        <Store className="h-3.5 w-3.5" /> Sell this product
                    </button>
                )}
            </div>
        </motion.div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// GROUP CARD — one generic product with many variants. Deliberately unlike a
// product row: inset card, brand-tinted, left accent, stacked thumbnails,
// "N variants" pill and a "View all variants" bar. Tapping opens the variants
// view; it never opens a seller list or starts a purchase.
// ─────────────────────────────────────────────────────────────────────────────
function GroupThumb({ src }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) return <Package className="h-5 w-5" style={{ color: C.muted }} />;
    return (
        <img
            src={resizedImageUrl(src, { width: 256 })}
            alt=""
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="h-full w-full object-contain"
        />
    );
}

function StackedThumbs({ images }) {
    const layers = (images || []).filter(Boolean).slice(0, 3);
    const list = layers.length ? layers : [null];
    return (
        <span aria-hidden className="relative block h-[5.5rem] w-[4.75rem] shrink-0">
            {list.map((src, depth) => (
                <span
                    key={`${depth}-${src || "none"}`}
                    className="absolute flex h-20 w-[3.75rem] items-center justify-center overflow-hidden rounded-xl border shadow-[0_2px_8px_-2px_rgba(11,37,51,0.3)]"
                    style={{
                        left: depth * 8,
                        top: 8 - depth * 4,
                        zIndex: 3 - depth,
                        background: "#fff",
                    }}
                >
                    <GroupThumb src={src} />
                </span>
            ))}
        </span>
    );
}

function GroupRow({ item, idx, includeGst, isLoggedIn, animateEntrance, onOpen, onRequireLogin }) {
    const count = Number(item.variant_count) || 0;
    const title = String(item.name || "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const categoryLabel = isHiddenLabel(item.category_name) ? null : item.category_name;
    const subcategoryLabel = isHiddenLabel(item.subcategory_name) ? null : item.subcategory_name;
    const outOfStock = isFeedRowOutOfStock(item);
    const images = Array.isArray(item.preview_images) && item.preview_images.length
        ? item.preview_images
        : item.image ? [item.image] : [];

    const breakdown = useMemo(() => {
        if (item.lowest_price == null) return null;
        return computePriceBreakdown({
            price: item.lowest_price,
            packSize: item.lowest_price_pack_size,
            masterPackSize: item.lowest_price_master_pack_size,
            gstPercent: item.lowest_price_gst_percent,
            includeGst,
            isCustomPriced: item.lowest_price_is_custom,
        });
    }, [item.lowest_price, item.lowest_price_pack_size, item.lowest_price_master_pack_size, item.lowest_price_gst_percent, item.lowest_price_is_custom, includeGst]);

    return (
        <motion.div
            initial={animateEntrance ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: animateEntrance ? Math.min(idx * 0.012, 0.18) : 0, ease: EASE }}
            className="px-2.5 py-2 sm:px-3"
        >
            <div
                role="button"
                tabIndex={0}
                onClick={onOpen}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
                aria-label={`${title}, ${count} variants. View all variants`}
                className="group relative cursor-pointer overflow-hidden rounded-2xl border outline-none transition-shadow duration-150 hover:shadow-[0_8px_20px_-12px_rgba(196,71,5,0.55)] focus-visible:ring-2 focus-visible:ring-[#de3207] active:scale-[0.995]"
                style={{
                    borderColor: C.brandHair,
                    background: `linear-gradient(135deg, ${C.brandTint} 0%, #FFFFFF 70%)`,
                    opacity: outOfStock ? 0.6 : 1,
                }}
            >
                <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: C.brand }} />

                <div className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-3 py-3 pl-4 pr-3">
                    <StackedThumbs images={images} />

                    <div className="min-w-0">
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider" style={{ color: C.brand }}>
                            <Layers className="h-3 w-3" strokeWidth={2.5} />
                            Product range
                        </span>
                        <p
                            className="mt-0.5 text-[14px] font-bold leading-tight tracking-wide"
                            style={{
                                color: C.ink, overflowWrap: "anywhere",
                                display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
                            }}
                        >
                            {title}
                        </p>
                        {/* {(categoryLabel || subcategoryLabel) && (
                                <p className="mt-0.5 truncate text-[10.5px] font-medium tracking-wide" style={{ color: C.muted }}>
                                    {categoryLabel ? `${categoryLabel} · ` : ""}{subcategoryLabel}
                                </p>
                            )} */}
                        <span
                            className="mt-1.5 inline-flex w-fit items-center rounded-full px-2 py-[3px] text-[10.5px] font-extrabold tracking-wide"
                            style={{ background: "#fff", color: C.brandInk, border: `1px solid ${C.brandHair}` }}
                        >
                            {count} variants
                        </span>
                    </div>

                    <div className="flex shrink-0 flex-col items-end justify-center gap-1 text-right">
                        {outOfStock ? (
                            <span className="rounded-full px-2 py-1 text-[10px] font-extrabold tracking-wide" style={{ background: "#f1f1f1", color: C.muted }}>
                                OUT OF STOCK
                            </span>
                        ) : (
                            <>
                                <span className="text-[10px] font-semibold uppercase leading-tight tracking-wider" style={{ color: C.muted }}>from</span>
                                <PriceBreakdown breakdown={breakdown} unit={item.lowest_price_unit} size="row" />
                            </>
                        )}
                    </div>
                </div>

                <div
                    className="flex items-center justify-between border-t px-4 py-2"
                    style={{ borderColor: C.brandHair, background: `${C.brandTint2}80` }}
                >
                    <span className="text-[11.5px] font-bold tracking-wide" style={{ color: C.brandInk }}>View all variants</span>
                    <span
                        className="flex h-6 w-6 items-center justify-center rounded-full text-white transition-transform duration-150 group-hover:translate-x-0.5"
                        style={{ background: C.brand }}
                    >
                        <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.8} />
                    </span>
                </div>
            </div>
        </motion.div>
    );
}

// Header shown while a group's variants are on screen.
function GroupViewStrip({ name, count, onBack }) {
    return (
        <div
            className="mb-1 mt-1.5 flex items-center gap-2.5 rounded-xl border px-2 py-1.5"
            style={{ borderColor: C.brandHair, background: C.brandTint }}
        >
            <button
                type="button"
                onClick={onBack}
                aria-label="Back to all products"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white transition hover:bg-black/[0.04] active:scale-95"
                style={{ borderColor: C.brandHair }}
            >
                <ArrowLeft className="h-4 w-4" style={{ color: C.brandInk }} strokeWidth={2.4} />
            </button>
            <div className="min-w-0 flex-1 leading-tight">
                <p className="flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider" style={{ color: C.brand }}>
                    <Layers className="h-3 w-3" strokeWidth={2.5} /> Variants of
                </p>
                <p className="truncate text-[13px] font-extrabold tracking-wide" style={{ color: C.ink }}>{name}</p>
            </div>
            {count != null && (
                <span
                    className="shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-extrabold tracking-wide"
                    style={{ background: "#fff", color: C.brandInk, border: `1px solid ${C.brandHair}` }}
                >
                    {count} {Number(count) === 1 ? "variant" : "variants"}
                </span>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// PIN VIEW (/home?pinned=1)
// ─────────────────────────────────────────────────────────────────────────────
const PIN = { color: "#7125c2ff", tint: "#FDF0F5", hair: "rgba(194,37,92,0.25)" };

// All | Pinned switch. Lives in the feed itself, so the dock needs no Pin tile.
// Strip shown above the pinned list. X returns to the Home page. GST toggle only when the global header isn't there.
function PinnedViewStrip({ count, onClose, gst = null }) {
    return (
        <div className="mb-1 mt-1.5 flex items-center gap-2.5 rounded-xl border px-2 py-1.5" style={{ borderColor: PIN.hair, background: PIN.tint }}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white" style={{ color: PIN.color }}>
                <Pin className="h-4 w-4" strokeWidth={2.4} fill="currentColor" />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-[13px] font-extrabold tracking-wide" style={{ color: C.ink }}>Your pinned products</p>
                {count != null && (
                    <p className="text-[10.5px] font-bold tracking-wide" style={{ color: PIN.color }}>
                        {count} {Number(count) === 1 ? "product" : "products"}
                    </p>
                )}
            </div>
            {gst}
            {/* <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close pinned products"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-white transition hover:bg-black/[0.04] active:scale-95"
                    style={{ borderColor: PIN.hair }}
                >
                    <X className="h-4 w-4" style={{ color: PIN.color }} strokeWidth={2.6} />
                </button> */}
        </div>
    );
}

// Empty / login / error state of the Pin view. With `autoSeconds` it sends the person
// back to Home by itself, so there is never a dead end.
function PinnedNotice({ title, body, actionLabel, onAction, secondaryLabel, onSecondary }) {
    return (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center tracking-wide">
            <span className="flex h-12 w-12 items-center justify-center rounded-full" style={{ background: PIN.tint }}>
                <Pin className="h-5 w-5" style={{ color: PIN.color }} strokeWidth={2.3} />
            </span>
            <p className="text-[14px] font-extrabold" style={{ color: C.ink }}>{title}</p>
            <p className="max-w-[280px] text-[11.5px] font-medium leading-snug" style={{ color: C.muted }}>{body}</p>
            <div className="mt-2 flex items-center gap-2">
                {secondaryLabel && (
                    <button type="button" onClick={onSecondary} className="rounded-xl border px-4 py-2 text-[12.5px] font-bold text-white" style={{ borderColor: C.hair }}>
                        {secondaryLabel}
                    </button>
                )}
                <button type="button" onClick={onAction} className="rounded-xl px-4 py-2 text-[12.5px] font-bold text-white active:scale-[0.98]" style={{ background: PIN.color }}>
                    {actionLabel}
                </button>
            </div>
        </div>
    );
}

// Shown after the last pinned product.
function PinnedEndCard({ onHome }) {
    return (
        <div className="flex flex-col items-center gap-2 border-t px-6 py-8 text-center" style={{ borderColor: C.hairSoft }}>
            <p className="text-[12.5px] font-bold" style={{ color: C.ink }}>That's all your pinned products</p>
            <button
                type="button"
                onClick={onHome}
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-extrabold text-white active:scale-[0.98]"
                style={{ background: PIN.color }}
            >
                Browse all products <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.8} />
            </button>
        </div>
    );
}

function FeedRetry({ message, onRetry, compact = false }) {
    return (
        <div className={`flex flex-col items-center gap-2 px-6 text-center ${compact ? "py-5" : "py-16"}`}>
            <p className="text-[12.5px] font-bold" style={{ color: C.ink }}>{message}</p>
            <button
                type="button"
                onClick={onRetry}
                className="rounded-xl px-4 py-2 text-[12.5px] font-bold text-white active:scale-[0.98]"
                style={{ background: C.primary }}
            >
                Try again
            </button>
        </div>
    );
}

// `q` is optional — pages that don't pass it (or pass "") get the exact
// same unfiltered behavior as before. Passing it wires up live search.
// `toolbar` is optional too: HomePage passes the Category strip + search bar,
// which this component renders inside its sticky block (see header note).
export default function HomeProductFeed({ category, subcategory = null, q = "", shopSlug = null, brandName = null, toolbar = null, viaSellers = false, forcePinned = false }) {
    const params = useParams();
    const pathBrand = !!params.brandName;
    const pathShop = !!params.shopSlug;
    const navigate = useNavigate();
    const location = useLocation();
    const { profile, token, effectiveLoggedIn, needsOnboarding } = useAuth();
    const currentUserId = profile?.shop_slug ?? null;
    const [items, setItems] = useState([]);
    const seenItemIdsRef = useRef(new Set());
    const [total, setTotal] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const [loadError, setLoadError] = useState(null); // null | "first" | "more"
    const nextOffsetRef = useRef(0);       // how many rows the SERVER has already given us
    const inFlightMoreRef = useRef(false); // only one "load more" at a time
    const retryTimerRef = useRef(null);
    const runQueryRef = useRef(null);
    const [lightboxImages, setLightboxImages] = useState(null); // string[] | null

    const [searchInfo, setSearchInfo] = useState(null);

    const [editingSubmissionId, setEditingSubmissionId] = useState(null);
    const [infoItemId, setInfoItemId] = useState(null);

    const [sellerSortMode, setSellerSortMode] = useState("best_price");

    const { includeGst, setIncludeGst, setCategoryFilter } = useHomeFilters();
    const catTree = useCategoryTree({ shopSlug: null, brandName: null });
    const fillers = useMemo(
        () => (catTree.categories || [])
            .filter((c) => !isHiddenLabel(c.name))
            .map((c) => ({
                key: c.id,
                label: shortLabel(c.name),
                onClick: () => { setCategoryFilter(c, null); window.scrollTo({ top: 0, behavior: "smooth" }); },
            })),
        [catTree.categories, setCategoryFilter]
    );
    const rotate = (a, n) => (a.length ? [...a.slice(n % a.length), ...a.slice(0, n % a.length)] : a);


    const stickyTop = useHeaderStickyOffset();

    // Delivery address now comes from the shared context (same one shown at the top of Home),
    // so changing it there instantly updates delivery estimates in every seller list.
    const { selectedAddress: buyerAddress, shopName: myShopName } = useBuyerAddress();

    const clearBrand = () => {
        if (pathBrand) { navigate("/home"); return; }
        const next = new URLSearchParams(searchParams);
        next.delete("brand");
        next.delete("group");
        setSearchParams(next, { replace: true });
    };

    const clearShop = () => {
        if (pathShop) { navigate("/home"); return; }
        const params = new URLSearchParams(location.search);
        params.delete("shop"); params.delete("via");
        params.delete("group");
        setSearchParams(params);
    };

    const handleBrands = () => {
        if (brandName) { clearBrand(); return; }
        navigate("/brands");
    };

    // If the buyer's address becomes unavailable (logged out, fetch
    // failed) while "Fastest delivery" was selected, fall back to a mode
    // that still makes sense.
    useEffect(() => {
        if (sellerSortMode === "fastest_delivery" && !(buyerAddress?.city && buyerAddress?.state)) {
            setSellerSortMode("best_price");
        }
    }, [buyerAddress, sellerSortMode]);

    const [openItemId, setOpenItemId] = useState(null);
    const [sellerState, setSellerState] = useState({});
    const sellerAbortRef = useRef(null);

    const [buyState, setBuyState] = useState(null); // { item, seller }

    const [loginPrompt, setLoginPrompt] = useState(null);
    const isLoggedIn = effectiveLoggedIn;

    const [hintDismissed, setHintDismissed] = useState(readHintDismissedToday);
    const dismissHint = useCallback(() => {
        setHintDismissed(true);
        writeHintDismissedToday();
    }, []);
    // First in-stock row gets the highlight (an out-of-stock row would be a dead end).
    const firstHintId = useMemo(
        () => items.find((it) => it.row_type !== "group" && !isFeedRowOutOfStock(it))?.id ?? null,
        [items]
    );
    // Works in seller view too now: rows open the same dropdown there.
    const showHint = !hintDismissed && !loading && items.length > 0;

    // Dismiss only when a sellers dropdown actually opens (not on pin / info / image taps).
    useEffect(() => {
        if (openItemId) dismissHint();
    }, [openItemId, dismissHint]);

    const [searchParams, setSearchParams] = useSearchParams();

    // Pin view: /home?pinned=1 (opened from the dock's Pin tile). Only on the plain Home page.
    const pinnedOnly = (forcePinned || searchParams.get("pinned") === "1") && !shopSlug && !brandName;

    // Variants view: ?group=<generic_product_id>
    const groupId = searchParams.get("group")?.trim() || null;
    const [groupInfo, setGroupInfo] = useState(null);
    const groupIdRef = useRef(null);
    groupIdRef.current = groupId;
    const prevGroupRef = useRef(groupId);
    const prevPinnedRef = useRef(pinnedOnly);
    const feedSnapshotRef = useRef(null);   // { key, items, total, hasMore, scrollY, t }
    const restoreScrollRef = useRef(null);

    // Brand view comes from the URL (?brand=Name), set by the Brands page.
    const selectedBrands = useMemo(() => (brandName ? [brandName] : EMPTY), [brandName]);
    const brandsKey = brandName || "";
    const brandsRef = useRef(EMPTY);
    brandsRef.current = selectedBrands;

    const myShopSlug = profile?.shop_slug || null;
    const myShopActive = !!shopSlug && shopSlug === myShopSlug;
    const fromSellers = viaSellers;
    // Only one quick-action view is active at a time. Any store view lights up the Sellers tile.
    const activeTile = brandName ? "brands" : shopSlug ? "shop" : null;

    // Logo resolves from the navigation hint / cache / one early request, not
    // from the feed rows, so it is ready on the first paint.
    const brandLogo = useBrandLogo(brandName, location.state?.brandImage ?? null, token);

    // Logo for the active brand strip: taken from the loaded rows (they already
    // carry brand_image), matched by name so a different brand's logo never shows.
    // const activeBrandImage = useMemo(() => {
    //     if (!brandName) return null;
    //     const want = brandName.trim().toLowerCase();
    //     const row = items.find(
    //         (it) => it.brand_image && String(it.brand_name || "").trim().toLowerCase() === want
    //     );
    //     return row?.brand_image || null;
    // }, [items, brandName]);

    // Sellers tile: inside a store -> back to all products; otherwise open the Sellers page.
    const handleSellers = () => {
        if (shopSlug) { clearShop(); return; }
        navigate("/sellers");
    };

    // Store name for the banner.
    const [shopInfo, setShopInfo] = useState(null);
    useEffect(() => {
        if (!shopSlug) { setShopInfo(null); return; }
        const c = new AbortController();
        setShopInfo(null);
        fetchShopInfo(shopSlug, c.signal)
            .then((r) => { if (r?.success) setShopInfo(r.shop); })
            .catch(() => { /* banner falls back to the slug */ });
        return () => c.abort();
    }, [shopSlug]);

    const [followToast, setFollowToast] = useState(null); // { message, actionLabel?, onAction? }
    const [tipDismissed, setTipDismissed] = useState(() => readFlag(FOLLOW_TIP_KEY));
    const shopSlugRef = useRef(null);
    const categoryRef = useRef(null);
    const subcategoryRef = useRef(null);
    const qRef = useRef("");
    shopSlugRef.current = shopSlug;
    categoryRef.current = category;
    subcategoryRef.current = subcategory;

    qRef.current = q;

    const offerCacheRef = useRef(new Map());
    const shopRefreshTimerRef = useRef(null);
    const shopRefreshSeqRef = useRef(0);

    useEffect(() => { offerCacheRef.current.clear(); }, [shopSlug, token]);
    useEffect(() => () => clearTimeout(shopRefreshTimerRef.current), []);
    const followToastTimerRef = useRef(null);

    const showToast = useCallback((toast, ms = 3000) => {
        clearTimeout(followToastTimerRef.current);
        setFollowToast(toast);
        followToastTimerRef.current = setTimeout(() => setFollowToast(null), ms);
    }, []);

    // Offer for one product from the shop being viewed. Prefetched on hover/touch,
    // short-lived so a stale price is never used for long. In seller view this is
    // also what fills the dropdown (see loadSellersFor).
    const getOffer = useCallback((itemId) => {
        const slug = shopSlugRef.current;
        const key = `${slug}::${itemId}`;
        const hit = offerCacheRef.current.get(key);
        if (hit && Date.now() - hit.t < OFFER_CACHE_MS) return hit.promise;
        const promise = fetchBrandItemSellerOffer(itemId, slug, { token }).catch(() => null);
        offerCacheRef.current.set(key, { t: Date.now(), promise });
        promise.then((res) => { if (!res?.success) offerCacheRef.current.delete(key); });
        return promise;
    }, [token]);

    // Shop mode: re-run the SAME feed query silently so price/custom price/visibility
    // always match what the server says this buyer can see.
    const refreshShopFeed = useCallback(() => {
        clearTimeout(shopRefreshTimerRef.current);
        shopRefreshTimerRef.current = setTimeout(async () => {
            const shop = shopSlugRef.current;

            if (!shop) return;
            const seq = ++shopRefreshSeqRef.current;
            const queryToken = queryTokenRef.current;
            const addr = buyerAddressRef.current;
            try {
                const res = await fetchBrandItemsFeed({
                    categoryId: categoryRef.current?.id || null,
                    subcategoryId: subcategoryRef.current?.id || null,

                    q: qRef.current.trim(),
                    limit: Math.min(Math.max(itemsRef.current.length, PAGE_SIZE), 96),
                    offset: 0, token, shopSlug: shop,
                    brands: brandsRef.current,
                    groupId: groupIdRef.current,
                    destPincode: addr?.pincode || undefined, destState: addr?.state || undefined,
                });
                if (seq !== shopRefreshSeqRef.current) return;
                if (queryToken !== queryTokenRef.current || shopSlugRef.current !== shop) return;
                if (!res?.success) return;
                offerCacheRef.current.clear();
                setItems(res.items || []);
                setTotal(res.total ?? null);
                setHasMore(!!res.hasMore);
            } catch { /* next event retries */ }
        }, SHOP_REFRESH_DELAY_MS);
    }, [token]);

    // Locally unpinned ids: keeps the icon honest, and removes the row from the Pin view instantly.
    const [unpinnedIds, setUnpinnedIds] = useState(() => new Set());

    const { isFollowed, toggle: toggleFollow } = useFollowedItems(isLoggedIn ? token : null, {
        onRevert: (key, nowPinned) => {
            setUnpinnedIds((prev) => { const n = new Set(prev); if (nowPinned) n.delete(key); else n.add(key); return n; });
            showToast({ message: "Couldn't update." }, 2200);
        },
    });

    useEffect(() => () => clearTimeout(followToastTimerRef.current), []);

    const dismissTip = () => { setTipDismissed(true); writeFlag(FOLLOW_TIP_KEY); };

    const requireLogin = useCallback(
        (message) => {
            track("login_prompt_shown", { needs_onboarding: !!needsOnboarding, surface: "home_feed" });
            setLoginPrompt({
                message: message || (needsOnboarding
                    ? "Finish setting up your account to view seller pricing and place orders."
                    : "You need to login to view seller pricing and place an order."),
            });
        },
        [needsOnboarding]
    );

    // Send the FULL current URL (path + query, e.g. "/home/?shop=shiv-shakti-auto-center")
    // to /login so AuthPage can bring the person back to exactly this store page
    // after login/onboarding, instead of a bare /home.
    const confirmLogin = useCallback(() => {
        setLoginPrompt(null);
        track("login_prompt_accepted", { surface: "home_feed" });
        navigate("/login", {
            state: { from: `${location.pathname}${location.search}${location.hash || ""}` },
        });
    }, [navigate, location.pathname, location.search, location.hash]);
    const cancelLogin = useCallback(() => setLoginPrompt(null), []);


    const abortRef = useRef(null);
    const searchTrackRef = useRef(null);
    const debounceRef = useRef(null);
    const queryTokenRef = useRef(0);
    const isFirstRun = useRef(true);
    const lastRunRef = useRef({ key: null, time: 0 });

    const shopDestKey = shopSlug ? (buyerAddress?.pincode || "") : "";

    const feedKey = `${category?.id || ""}/${subcategory?.id || ""}::${q}::${token || ""}::${shopSlug || ""}::${shopDestKey}::${brandsKey}::${pinnedOnly ? "pin" : ""}`;

    const [highlightedItemId, setHighlightedItemId] = useState(null);
    const rowRefs = useRef({});
    const highlightTimeoutRef = useRef(null);

    // Fetches sellers for one product.
    //  • Normal view: sorted SERVER-SIDE (across the full seller pool) by the
    //    active tab — see the "FASTEST DELIVERY / MIN MOQ SORTING" header note.
    //  • Seller (shop) view: the list is just THAT seller's offer for this
    //    product, so we fetch the single offer instead of the sellers list.
    const loadSellersFor = useCallback((itemId, { silent = false } = {}) => {
        sellerAbortRef.current?.abort();
        const controller = new AbortController();
        sellerAbortRef.current = controller;

        setSellerState((prev) => ({
            ...prev,
            [itemId]: silent
                // Keep existing items + total on screen; just flag a quiet refresh.
                ? { ...(prev[itemId] || {}), isRefreshing: true }
                : { loading: true, items: [], error: null },
        }));

        if (shopSlug) {
            if (silent) offerCacheRef.current.delete(`${shopSlug}::${itemId}`); // force fresh after edits / realtime
            getOffer(itemId).then((res) => {
                if (controller.signal.aborted) return;
                if (res?.success && res.offer) {
                    setSellerState((prev) => ({
                        ...prev,
                        [itemId]: { loading: false, isRefreshing: false, items: [res.offer], error: null, total: 1, hasMore: false },
                    }));
                } else {
                    setSellerState((prev) => ({
                        ...prev,
                        [itemId]: {
                            loading: false, isRefreshing: false, items: [],
                            error: res?.code === "LISTING_GONE" ? "No longer available." : "Couldn't load this seller's offer.",
                        },
                    }));
                }
            });
            return;
        }

        const apiSort = sortModeToApiSort(sellerSortMode);

        fetchBrandItemSellers(itemId, {
            sort: apiSort,
            limit: SELLER_PAGE_SIZE,
            offset: 0,
            destPincode: buyerAddress?.pincode || undefined,
            destState: buyerAddress?.state || undefined,
            signal: controller.signal,
            token,
        })
            .then((res) => {
                if (!res?.success) {
                    setSellerState((prev) => ({
                        ...prev,
                        [itemId]: { loading: false, isRefreshing: false, items: [], error: "Couldn't load sellers." },
                    }));
                    return;
                }
                setSellerState((prev) => ({
                    ...prev,
                    [itemId]: {
                        loading: false,
                        isRefreshing: false,
                        items: res.items || [],
                        error: null,
                        total: res.total ?? (res.items || []).length,
                        hasMore: !!res.hasMore,
                    },
                }));
            })
            .catch((err) => {
                if (err?.name === "AbortError") return;
                setSellerState((prev) => ({
                    ...prev,
                    [itemId]: { loading: false, isRefreshing: false, items: [], error: "Couldn't load sellers." },
                }));
            });
    }, [token, sellerSortMode, buyerAddress, shopSlug, getOffer]);

    const closeDropdown = useCallback(() => {
        sellerAbortRef.current?.abort();
        setOpenItemId(null);
    }, []);

    const toggleDropdown = useCallback((item) => {
        if (openItemId === item.id) {
            closeDropdown();
            return;
        }
        track("seller_list_opened", { source: shopSlug ? "store_view" : "home_feed", product_id: String(item.id) });
        setOpenItemId(item.id);
        loadSellersFor(item.id);
    }, [openItemId, closeDropdown, loadSellersFor, shopSlug]);


    // ── REAL-TIME PRICE UPDATES ─────────────────────────────────────────
    const { socket, connected } = useSocket() || {};
    useEffect(() => {
        rtLog("socket state:", { hasSocket: !!socket, connected, id: socket?.id });
    }, [socket, connected]);

    // Logs EVERY event the socket receives, to check the event name
    useEffect(() => {
        if (!socket) return;
        const onConnect = () => rtLog("CONNECT", { id: socket.id, transport: socket.io?.engine?.transport?.name });
        const onDisconnect = (reason) => rtLog("DISCONNECT", reason);
        const onError = (err) => rtLog("CONNECT_ERROR", err?.message || err);
        const onReconnectAttempt = (n) => rtLog("RECONNECT_ATTEMPT", n);
        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);
        socket.on("connect_error", onError);
        socket.io?.on?.("reconnect_attempt", onReconnectAttempt);
        return () => {
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
            socket.off("connect_error", onError);
            socket.io?.off?.("reconnect_attempt", onReconnectAttempt);
        };
    }, [socket]);
    const itemsRef = useRef([]);
    const sellerStateRef = useRef({});
    const openItemIdRef = useRef(null);
    const loadSellersForRef = useRef(null);
    const buyerAddressRef = useRef(null);
    itemsRef.current = items;
    sellerStateRef.current = sellerState;
    openItemIdRef.current = openItemId;
    loadSellersForRef.current = loadSellersFor;
    buyerAddressRef.current = buyerAddress;

    const lastTsRef = useRef(new Map());        // drops out-of-order events
    const lowestTimersRef = useRef({});         // coalesces bursts per product
    const lowestSeqRef = useRef({});            // drops stale out-of-order refreshLowest responses
    const reconcileTimerRef = useRef(null);     // silent re-sync of the open dropdown after a patch

    // Product header = lowest price the SERVER says this buyer can see.
    // We probe a handful of sellers (not just 1): the raw-cheapest seller
    // may be out of stock, and computeListingLowestFromSellers needs at
    // least one in-stock candidate to prefer.
    const refreshLowest = useCallback((itemId) => {
        if (shopSlugRef.current) { refreshShopFeed(); return; }
        const target = itemsRef.current.find((it) => String(it.id) === String(itemId));
        if (target?.row_type === "group") return;
        clearTimeout(lowestTimersRef.current[itemId]);
        lowestTimersRef.current[itemId] = setTimeout(async () => {
            const seq = (lowestSeqRef.current[itemId] = (lowestSeqRef.current[itemId] || 0) + 1);
            try {
                const addr = buyerAddressRef.current;
                const res = await fetchBrandItemSellers(itemId, {
                    sort: "price_asc", limit: LOWEST_PROBE_SIZE, offset: 0, token,
                    destPincode: addr?.pincode || undefined, destState: addr?.state || undefined,
                });
                // A newer refresh started while this one was in flight — ignore this stale answer.
                if (seq !== lowestSeqRef.current[itemId]) return;
                if (!res?.success) return;
                const best = computeListingLowestFromSellers(res.items || []);
                rtLog("refreshLowest result:", { itemId, probed: (res.items || []).length, bestPrice: best?.price, bestSeller: best?.display_name });
                setItems((prev) => prev.map((it) => (String(it.id) === String(itemId) ? applyLowestToItem(it, best) : it)));
            } catch { /* next event will retry */ }
        }, 120);
    }, [token, refreshShopFeed]);

    // Patches from the socket may not carry every derived field (price
    // slabs, discounts…), so shortly after an in-place patch we quietly
    // re-sync the open dropdown with the server's version.
    const scheduleReconcile = useCallback((itemId) => {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = setTimeout(() => {
            if (String(openItemIdRef.current) === String(itemId)) {
                loadSellersForRef.current?.(itemId, { silent: true });
            }
        }, RECONCILE_DELAY_MS);
    }, []);

    useEffect(() => {
        if (!socket) return;
        const onUpdate = (evt) => {
            rtLog("listing:update received:", evt);
            const { brandItemId, submissionId, patch, available, ts } = evt || {};
            if (!brandItemId || !submissionId) {
                rtLog("DROP missing ids", { brandItemId, submissionId });
                return;
            }
            if ((lastTsRef.current.get(submissionId) || 0) > (ts || 0)) {
                rtLog("DROP out-of-order", { submissionId, ts, last: lastTsRef.current.get(submissionId) });
                return;
            }
            lastTsRef.current.set(submissionId, ts || 0);
            if (!itemsRef.current.some((it) => String(it.id) === String(brandItemId))) {
                rtLog("DROP product not in feed", { brandItemId, feedIds: itemsRef.current.map((i) => i.id) });
                return;
            }

            const entry = sellerStateRef.current[brandItemId];
            const known = entry?.items?.some((r) => r.submission_id === submissionId);
            rtLog("row known in dropdown?", known, "available?", available, "patch keys:", patch && Object.keys(patch));

            if (known) {
                setSellerState((prev) => {
                    const cur = prev[brandItemId];
                    if (!cur?.items) return prev;
                    const nextItems = available
                        ? cur.items.map((r) => (r.submission_id === submissionId ? { ...r, ...patch } : r))
                        : cur.items.filter((r) => r.submission_id !== submissionId);
                    const removed = cur.items.length - nextItems.length;
                    return { ...prev, [brandItemId]: { ...cur, items: nextItems, total: Math.max(0, (cur.total ?? cur.items.length) - removed) } };
                });
                if (String(openItemIdRef.current) === String(brandItemId)) scheduleReconcile(brandItemId);
            } else if (available && String(openItemIdRef.current) === String(brandItemId)) {
                rtLog("unknown row, silent reload");
                loadSellersForRef.current?.(brandItemId, { silent: true });
            }
            refreshLowest(brandItemId);
        };
        socket.on("listing:update", onUpdate);
        return () => socket.off("listing:update", onUpdate);
    }, [socket, refreshLowest, scheduleReconcile]);

    // After a dropped connection we may have missed events — resync quietly.
    const sawDisconnectRef = useRef(false);
    // Safety net: if the socket is down, poll the open product; and resync when the tab becomes visible again.
    useEffect(() => {
        let last = 0;
        // Only the OPEN product is re-synced, and at most once per 20 s. It used to refetch EVERY
        // row on each tab focus, which flooded the server's connection pool.
        const resync = () => {
            const now = Date.now();
            if (now - last < 20000) return;
            last = now;
            rtLog("resync (safety net)");
            if (openItemIdRef.current) loadSellersForRef.current?.(openItemIdRef.current, { silent: true });
        };
        const onVisible = () => { if (document.visibilityState === "visible") resync(); };
        document.addEventListener("visibilitychange", onVisible);
        const poll = !connected ? setInterval(resync, 30000) : null;
        return () => {
            document.removeEventListener("visibilitychange", onVisible);
            if (poll) clearInterval(poll);
        };
    }, [connected]);
    useEffect(() => () => {
        Object.values(lowestTimersRef.current).forEach(clearTimeout);
        clearTimeout(reconcileTimerRef.current);
    }, []);

    // Keep the product header price in step with the OPEN dropdown's list.
    // Only trusts a FULLY loaded list of the open product: closed products'
    // cached lists can be stale, and a partial page (hasMore) may not
    // contain the true cheapest seller. refreshLowest covers those cases.
    // Skipped in seller view: there the dropdown holds one seller's offer and
    // the row price already comes from that seller's feed (refreshShopFeed).
    useEffect(() => {
        if (!openItemId || shopSlug) return;
        const entry = sellerState[openItemId];
        if (!entry?.items?.length || entry.hasMore || entry.loading || entry.isRefreshing) return;
        const best = computeListingLowestFromSellers(entry.items);
        if (!best) return;
        setItems((prev) => {
            let changed = false;
            const next = prev.map((it) => {
                if (String(it.id) !== String(openItemId)) return it;
                if (
                    it.lowest_price === best.price &&
                    it.lowest_price_pack_size === best.pack_size &&
                    it.lowest_price_master_pack_size === best.units_per_master_pack &&
                    it.lowest_price_unit === best.unit &&
                    it.lowest_price_gst_percent === best.gst_percent &&
                    it.lowest_price_stock_type === best.stock_type &&
                    it.lowest_price_available_stock === best.stock_quantity &&
                    it.lowest_price_moq === best.moq
                ) return it;
                changed = true;
                return applyLowestToItem(it, best);
            });
            return changed ? next : prev;
        });
    }, [sellerState, openItemId, shopSlug]);

    const trendFlushTimerRef = useRef(null);
    useEffect(() => {
        if (!isLoggedIn || !token || shopSlug) return;           // local updates only happen in global scope
        if (!items.some((it) => it.price_trend?.pending)) return;

        clearTimeout(trendFlushTimerRef.current);
        trendFlushTimerRef.current = setTimeout(async () => {
            const sent = itemsRef.current
                .filter((it) => it.price_trend?.pending && it.price_trend.cur != null)
                .slice(0, 50)
                .map((it) => ({ id: it.id, ppu: it.price_trend.cur }));
            if (!sent.length) return;

            let trends = null;
            try {
                const res = await observePriceTrends(token, sent);
                if (res?.success) trends = res.trends || {};
            } catch { /* keep the optimistic value */ }

            const sentPpu = new Map(sent.map((s) => [String(s.id), s.ppu]));
            setItems((prev) => prev.map((it) => {
                const key = String(it.id);
                const t = it.price_trend;
                if (!t?.pending || !sentPpu.has(key)) return it;
                // Price moved again while in flight: the next flush covers it.
                if (Math.abs(t.cur - sentPpu.get(key)) >= TREND_EPS) return it;
                const s = trends?.[key];
                return {
                    ...it,
                    price_trend: s
                        ? { cur: Number(s.cur), prev: s.prev != null ? Number(s.prev) : null, dir: Number(s.dir) || 0 }
                        : { ...t, pending: false },
                };
            }));
        }, 250);
    }, [items, isLoggedIn, token, shopSlug]);
    useEffect(() => () => clearTimeout(trendFlushTimerRef.current), []);

    // Refetch — with the new sort applied server-side — whenever the
    // buyer switches tabs on an already-open dropdown, or when their
    // address becomes known partway through. Apart from realtime
    // reconciliation, this is the ONLY thing that re-fetches sellers after
    // the initial open; nothing shifts silently in the background.
    useEffect(() => {
        if (!openItemId) return;
        loadSellersFor(openItemId, { silent: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sellerSortMode, buyerAddress]);

    const openSellersInline = useCallback((item) => {
        if (openItemId !== item.id) {
            setOpenItemId(item.id);
            loadSellersFor(item.id);
        }

        // Wait a tick so the dropdown/row has room to lay out before we scroll.
        requestAnimationFrame(() => {
            rowRefs.current[item.id]?.scrollIntoView({ behavior: "smooth", block: "center" });
        });

        clearTimeout(highlightTimeoutRef.current);
        setHighlightedItemId(item.id);
        highlightTimeoutRef.current = setTimeout(() => {
            setHighlightedItemId((cur) => (cur === item.id ? null : cur));
        }, 1800);
    }, [openItemId, loadSellersFor]);

    useEffect(() => () => clearTimeout(highlightTimeoutRef.current), []);

    // Search results come from a source that doesn't apply wallet / custom-visibility
    // rules, so their header price can belong to a seller this buyer can't see.
    // Re-resolve each row's lowest price through the SAME filtered endpoint the
    // seller dropdown uses (4 at a time), then replace the row's price fields.
    const verifyLowestFor = useCallback(async (rows, requestToken) => {
        const queue = [...rows];
        const worker = async () => {
            while (queue.length) {
                const it = queue.shift();
                if (requestToken !== queryTokenRef.current) return;
                let best;
                let ok = false;
                try {
                    const addr = buyerAddressRef.current;
                    const res = await fetchBrandItemSellers(it.id, {
                        sort: "price_asc", limit: LOWEST_PROBE_SIZE, offset: 0, token,
                        destPincode: addr?.pincode || undefined, destState: addr?.state || undefined,
                    });
                    if (res?.success) { best = computeListingLowestFromSellers(res.items || []); ok = true; }
                } catch { /* keep the row's own value below */ }
                if (requestToken !== queryTokenRef.current) return;
                setItems((prev) => prev.map((row) => {
                    if (String(row.id) !== String(it.id)) return row;
                    // On failure keep the original numbers, just stop showing the skeleton.
                    return ok ? { ...applyLowestToItem(row, best), _priceVerified: true } : { ...row, _priceVerified: true };
                }));
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
    }, [token]);

    // Single runQuery — the primary feed fetch.
    // Pinned products come back FIRST from the server, so nothing is re-ordered here.
    const runQuery = useCallback((offset, { append, attempt = 0 }) => {
        if (append && inFlightMoreRef.current) return;

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const requestToken = queryTokenRef.current;

        if (pinnedOnly && !token) {
            setItems([]); setTotal(0); setHasMore(false); setLoading(false); setLoadingMore(false);
            return;
        }
        if (append) inFlightMoreRef.current = true;
        (append ? setLoadingMore : setLoading)(true);

        const trimmed = q.trim();
        const addr = buyerAddressRef.current;

        // Network error / 5xx / non-success: retry quietly with backoff, then offer a button.
        // It NEVER sets hasMore=false, so a bad moment can't end the list.
        const fail = (err) => {
            if (err?.name === "AbortError" || requestToken !== queryTokenRef.current) return;
            if (attempt < (append ? 3 : 2)) {
                clearTimeout(retryTimerRef.current);
                retryTimerRef.current = setTimeout(() => {
                    if (requestToken !== queryTokenRef.current) return;
                    inFlightMoreRef.current = false;
                    runQueryRef.current?.(offset, { append, attempt: attempt + 1 });
                }, 1000 * 2 ** attempt);
                return;
            }
            inFlightMoreRef.current = false;
            setLoadError(append ? "more" : "first");
            setLoading(false);
            setLoadingMore(false);
        };

        fetchBrandItemsFeed({
            categoryId: category?.id || null, subcategoryId: subcategory?.id || null, q: trimmed, limit: PAGE_SIZE, offset,
            signal: controller.signal, token, shopSlug, followedOnly: pinnedOnly,
            brands: selectedBrands, groupId,
            destPincode: addr?.pincode || undefined, destState: addr?.state || undefined,
        })
            .then((res) => {
                if (requestToken !== queryTokenRef.current) return;
                if (!res?.success) { fail(new Error("feed failed")); return; }

                const incoming = res.items || [];
                nextOffsetRef.current = append ? nextOffsetRef.current + incoming.length : incoming.length;
                inFlightMoreRef.current = false;
                setLoadError(null);
                setItems((prev) => (append ? mergeUnique(prev, incoming) : incoming));
                if (!append) setSearchInfo(trimmed ? { type: res.match_type, term: res.searched_for } : null);
                setTotal(res.total ?? incoming.length ?? null);
                setHasMore(!!res.hasMore);
                if (groupId) setGroupInfo(res.group || null);
                setLoading(false);
                setLoadingMore(false);

                if (!append && trimmed) {
                    clearTimeout(searchTrackRef.current);
                    searchTrackRef.current = setTimeout(() => {
                        track("search_performed", {
                            query: trimmed.toLowerCase().slice(0, 80),
                            result_count: Number(res.total ?? incoming.length) || 0,
                            has_results: incoming.length > 0,
                            in_shop: !!shopSlug,
                            has_category: !!category?.id,
                        });
                    }, 1200);
                } else if (!append) {
                    clearTimeout(searchTrackRef.current);
                }
            })
            .catch(fail);
    }, [category?.id, subcategory?.id, q, token, shopSlug, brandsKey, isLoggedIn, pinnedOnly, groupId]);
    runQueryRef.current = runQuery;

    const retryLoad = useCallback(() => {
        const more = loadError === "more";
        setLoadError(null);
        inFlightMoreRef.current = false;
        runQueryRef.current?.(more ? nextOffsetRef.current : 0, { append: more });
    }, [loadError]);

    // Back online: retry by itself if the last load failed.
    useEffect(() => {
        if (!loadError) return undefined;
        const onOnline = () => retryLoad();
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [loadError, retryLoad]);
    useEffect(() => () => clearTimeout(retryTimerRef.current), []);

    useEffect(() => {
        const key = `${feedKey}::${groupId || ""};`;
        const now = Date.now();
        const isDuplicateInvocation =
            lastRunRef.current.key === key &&
            (now - lastRunRef.current.time) < DUPLICATE_GUARD_MS;
        if (isDuplicateInvocation) return;
        lastRunRef.current = { key, time: now };

        clearTimeout(debounceRef.current);
        queryTokenRef.current += 1;
        clearTimeout(retryTimerRef.current);
        inFlightMoreRef.current = false;
        setLoadError(null);
        closeDropdown();
        abortRef.current?.abort();

        const groupChanged = prevGroupRef.current !== groupId;
        prevGroupRef.current = groupId;
        const pinnedChanged = prevPinnedRef.current !== pinnedOnly;
        prevPinnedRef.current = pinnedOnly;

        // Back from a variants view: restore the feed exactly as it was (no refetch).
        const snap = feedSnapshotRef.current;
        if (!groupId && snap) {
            feedSnapshotRef.current = null;
            if (snap.key === feedKey && Date.now() - snap.t < SNAPSHOT_TTL_MS) {
                restoreScrollRef.current = snap.scrollY;
                isFirstRun.current = false;
                setItems(snap.items);
                nextOffsetRef.current = snap.offset ?? snap.items.length;
                setTotal(snap.total);
                setHasMore(snap.hasMore);
                setLoading(false);
                setLoadingMore(false);
                setGroupInfo(null);
                return;
            }
        }

        // Entering/leaving a variants view: don't flash the previous list while loading.
        if (groupChanged || pinnedChanged) { setItems([]); setTotal(null); setGroupInfo(null); }
        setLoading(true);

        if (isFirstRun.current) {
            isFirstRun.current = false;
            setHasMore(true);
            runQuery(0, { append: false });
            return;
        }

        setHasMore(true);
        debounceRef.current = setTimeout(
            () => runQuery(0, { append: false }),
            q ? DEBOUNCE_MS : 0
        );
        return () => clearTimeout(debounceRef.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [category?.id, subcategory?.id, q, token, shopSlug, pinnedOnly, shopDestKey, brandsKey, groupId]);

    useEffect(() => () => sellerAbortRef.current?.abort(), []);
    useEffect(() => () => clearTimeout(searchTrackRef.current), []);

    // Live order: pinned group on top, everyone else in their DEFAULT order.
    // Derived from isFollowed(), so pin/unpin reorders instantly, and a failed
    // pin (onRevert) fixes itself.
    // An unpinned product whose default position is beyond what has been loaded
    // is hidden; it shows up in its right place when that page loads.

    // const [unpinnedIds, setUnpinnedIds] = useState(() => new Set());
    // Icon state only. Pinning never changes the order of the normal feed.
    const pinnedNow = (it) =>
        isFollowed(it.id) || ((pinnedOnly || it.is_pinned === true) && !unpinnedIds.has(it.id));

    const visibleItems = items.filter(
        (it) =>
            it.row_type === "group" ||
            it.lowest_price != null ||
            it._priceVerified === false ||
            String(it.id) === String(openItemId)
    );

    // const displayItems = (() => {
    //     // Pin view: the server already returns newest-pinned first. Just drop rows unpinned this session.
    //     if (pinnedOnly) return visibleItems.filter((it) => !unpinnedIds.has(it.id));

    //     // Normal view: the server lists pinned rows first, so restore the DEFAULT order.
    //     if (!visibleItems.length || visibleItems.some((it) => it.default_rank == null)) return visibleItems;
    //     let frontier = -1;
    //     for (const it of visibleItems) {
    //         if (it.is_pinned === false && it.default_rank > frontier) frontier = it.default_rank;
    //     }
    //     // A product whose default position hasn't been reached yet appears when its page loads.
    //     return visibleItems
    //         .filter((it) => hasMore === false || it.default_rank <= frontier)
    //         .sort((a, b) => a.default_rank - b.default_rank);
    // })();

    const displayItems = pinnedOnly
        ? visibleItems.filter((it) => !unpinnedIds.has(it.id))
        : visibleItems;

    // Buy > Pinned: tell the Buy tabs how many pins there are, so the compact bar can show it.
    const pinCount = loading || total == null ? null : (hasMore ? total : displayItems.length);
    useEffect(() => {
        if (!forcePinned) return undefined;
        window.__bbmPinCount = pinCount;
        window.dispatchEvent(new CustomEvent("bbm:pin-count", { detail: pinCount }));
        return () => {
            window.__bbmPinCount = null;
            window.dispatchEvent(new CustomEvent("bbm:pin-count", { detail: null }));
        };
    }, [forcePinned, pinCount]);

    const lenis = useLenis();
    const stickyRef = useRef(null);
    const listWrapRef = useRef(null);
    const firstScrollRef = useRef(true);

    // Scroll so the first result sits just under the sticky toolbar.
    // If the user is already above that point, do nothing.
    const scrollListToTop = useCallback(() => {
        const list = listWrapRef.current;
        if (!list) return;
        const barH = stickyRef.current?.getBoundingClientRect().height || 0;
        const tabsH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bbm-tabs-h")) || 0;
        const target = Math.max(0, list.getBoundingClientRect().top + window.scrollY - stickyTop - tabsH - barH);
        if (window.scrollY <= target + 1) return;
        if (lenis && typeof lenis.scrollTo === "function") lenis.scrollTo(target, { immediate: true });
        else window.scrollTo(0, target);
    }, [lenis, stickyTop]);

    useEffect(() => {
        if (firstScrollRef.current) { firstScrollRef.current = false; return; }
        if (restoreScrollRef.current != null) return;   // Back from variants: restore, don't jump
        scrollListToTop();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q, category?.id, subcategory?.id, shopSlug, brandsKey, groupId, pinnedOnly]);

    useLayoutEffect(() => {
        const y = restoreScrollRef.current;
        if (y == null || loading) return;
        restoreScrollRef.current = null;
        if (lenis && typeof lenis.scrollTo === "function") lenis.scrollTo(y, { immediate: true });
        else window.scrollTo(0, y);
    }, [items, loading, lenis]);

    const sentinelRef = useInfiniteScrollSentinel(
        () => {
            if (inFlightMoreRef.current || !hasMore || loadError) return;
            runQuery(nextOffsetRef.current, { append: true });
        },
        { lookahead: 1200, disabled: loading || loadingMore || !hasMore || !!loadError }
    );

    // ── Variants view ───────────────────────────────────────────────────────
    const clearGroup = () => {
        const next = new URLSearchParams(searchParams);
        next.delete("group");
        setSearchParams(next, { replace: true });
    };

    const openGroup = (groupItem) => {
        dismissHint();
        track("product_group_opened", {
            group_id: String(groupItem.group_id || groupItem.generic_product_id || groupItem.id),
            variant_count: Number(groupItem.variant_count) || 0,
        });
        closeDropdown();
        // Remember the feed so Back restores it instantly, at the same scroll position.
        feedSnapshotRef.current = { key: feedKey, items, total, hasMore, offset: nextOffsetRef.current, scrollY: window.scrollY, t: Date.now() };
        const next = new URLSearchParams(searchParams);
        next.set("group", groupItem.group_id || groupItem.generic_product_id || groupItem.id);
        setSearchParams(next, { state: { fromFeed: true, groupName: groupItem.name, groupCount: groupItem.variant_count } });
    };

    const handleGroupBack = () => (location.state?.fromFeed ? navigate(-1) : clearGroup());

    // Searching or changing category from inside a variants view leaves it (search is global).
    const filtersRef = useRef({ q, cat: category?.id, sub: subcategory?.id });
    useEffect(() => {
        const prev = filtersRef.current;
        filtersRef.current = { q, cat: category?.id, sub: subcategory?.id };
        if (!groupIdRef.current) return;
        if (prev.q === q && prev.cat === category?.id && prev.sub === subcategory?.id) return;
        clearGroup();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q, category?.id, subcategory?.id]);

    const goToSellers = (item) => navigate(`/brand-item/${item.slug || item.id}/sellers`, { state: { brandItem: item, category } });

    // Only shows TransportPreferenceModal the first time this buyer deals
    // with this seller. The decision (or explicit "no preference") is
    // looked up from the DB, per buyer-seller pair — not per device.
    // Works for both views: in seller view `seller` is that seller's offer.
    const handleBuySeller = (item, seller, intent = null) => {
        track("buy_now_clicked", { source: shopSlug ? "store_view" : "seller_list", logged_in: !!effectiveLoggedIn, product_id: String(item.id) });
        if (!effectiveLoggedIn) { requireLogin(); return; }
        if (!token) { requireLogin("You need to login to place an order with this seller."); return; }
        closeDropdown();
        setBuyState({ item, seller, intent });
    };

    const handleSell = (item) => {
        track("sell_this_clicked", { source: "seller_list", product_id: String(item.id) });
        closeDropdown();
        navigate(`/sell/sell/${item.id}`, {
            state: {
                from: `${location.pathname}${location.search}${location.hash || ""}`,
                brandItem: item,
            },
        });
    };

    const handleShareShop = async () => {
        const r = await shareShopLink({ shopSlug, shopName: myShopName });
        if (r === "copied") showToast({ message: "Shop link copied" }, 2000);
        else if (r === "failed") showToast({ message: "Couldn't share. Try again" }, 2200);
    };

    const handleShareProduct = async (item, seller) => {
        const submissionId = seller?.submission_id;
        if (!submissionId) { showToast({ message: "Couldn't share this product" }, 2200); return; }
        const result = await shareProductLink({
            submissionId,
            productName: item.name,
            sellerName: myShopName || "this seller",
        });
        if (result === "copied") showToast({ message: "Link copied to clipboard." }, 2000);
    };

    // Pin / unpin. Pinned products are listed first by the server, so the new
    // order appears on the next load or search; the row the user just tapped
    // deliberately stays where it is instead of jumping away under their finger.
    const handleToggleFollow = (item) => {
        if (!isLoggedIn || !token) {
            requireLogin("Login to pin products and find them quickly under Pin.");
            return;
        }
        const willFollow = toggleFollow(item.id);
        if (willFollow === null) return;
        track("product_pinned", { pinned: !!willFollow });
        if (!willFollow && pinnedOnly && String(openItemId) === String(item.id)) closeDropdown();
        setUnpinnedIds((prev) => {
            const n = new Set(prev);
            if (willFollow) n.delete(item.id); else n.add(item.id);
            return n;
        });
        showToast({ message: willFollow ? "Pinned. Find it under Buy in the menu" : "Unpinned" }, willFollow ? 2500 : 1800);
    };

    const buyerSellerPayload = buyState ? toBuyerSellerPayload(buyState.seller) : null;

    const showFullSkeleton = loading && items.length === 0;
    const newlyAppearedIds = useMemo(() => {
        const fresh = new Set();
        for (const it of items) {
            if (!seenItemIdsRef.current.has(it.id)) fresh.add(it.id);
        }
        fresh.forEach((id) => seenItemIdsRef.current.add(id));
        return fresh;
    }, [items]);

    // Merge a partial patch (price, promotion fields…) into ONE seller row of
    // one product's dropdown, so the UI updates instantly before the server
    // re-sync lands.
    const patchOwnListing = useCallback((itemId, submissionId, patch) => {
        setSellerState((prev) => {
            const entry = prev[itemId];
            if (!entry?.items) return prev;
            return {
                ...prev, [itemId]: {
                    ...entry, items: entry.items.map((row) =>
                        row.submission_id === submissionId ? { ...row, ...patch } : row)
                }
            };
        });
    }, []);

    const columnCount = useResponsiveColumnCount(listWrapRef);

    // ── Admin-curated group banners ──────────────────────────────────────────
    // Available in every view now (including a single seller's store). In the
    // plain Home view, banner groups move out of the grid into mixed banner
    // blocks (admin-ordered). Search / brand / variants views keep the simple
    // 16:9 banner card in their column.
    // `loading` is optional: if the hook doesn't return it, it's just undefined.
    const { banners: groupBanners, plan: bannerPlan, loading: bannersLoading } = useHomeBannerPlan(true);
    // Paid placements (Growth Center > Promote). Home "All" and category tabs only: never in search, brand,
    // seller-store or variants views.
    const paidAdsOn = !q.trim() && !brandName && !groupId && !shopSlug && !subcategory && !pinnedOnly;

    const { ads: liveAds } = useLiveAds(undefined, paidAdsOn);
    const bannerById = useMemo(
        () => new Map(groupBanners.map((b) => [String(b.group_id), b])),
        [groupBanners]
    );
    // Banners in the admin's order, then any the plan did not list.
    const orderedBanners = (() => {
        const ids = (bannerPlan?.blocks || []).flatMap((b) => b.groups).map(String);
        const seen = new Set(ids);
        return [
            ...ids.map((id) => bannerById.get(id)).filter(Boolean),
            ...groupBanners.filter((b) => !seen.has(String(b.group_id))),
        ];
    })();

    // Hand out banners to the ad blocks so the same banner is not shown twice.
    const fillerPool = (() => {
        const none = { hero: [], duo: [], strip: [] };
        if (!paidAdsOn || columnCount < 3) return none;
        let i = 0;
        const take = (n) => { const out = orderedBanners.slice(i, i + n); i += out.length; return out; };
        const nDuo = Math.min(liveAds.home_duo?.length || 0, 2);
        const nStrip = Math.min(liveAds.home_strip?.length || 0, 3);
        return {
            hero: liveAds.home_hero?.length ? take(4) : [],
            duo: nDuo ? take(Math.max(0, Math.min(columnCount, 5) - nDuo)) : [],
            strip: nStrip ? take(Math.max(0, Math.min(columnCount, 5) - nStrip)) : [],
        };
    })();
    const reservedIds = new Set(Object.values(fillerPool).flat().map((b) => String(b.group_id)));

    const groupKeyOf = (it) => String(it.group_id || it.generic_product_id || it.id);

    // Banners of the group being viewed. The admin banner wins; the group's own
    // payload is only a fallback.
    const groupBannerImages = useMemo(() => {
        if (!groupId) return [];
        const fromBanner = extractBannerImages(bannerById.get(String(groupId)));
        return fromBanner.length ? fromBanner : extractBannerImages(groupInfo);
    }, [groupId, bannerById, groupInfo]);

    // Mixed banner layouts show on the Home "All" tab, inside a category and in seller view.
    // Search / brand / variants views keep the simple 16:9 banner card.
    const plainView = !q.trim() && !brandName && !groupId && !pinnedOnly;
    const showBannerBlocks = groupBanners.length > 0 && !!bannerPlan?.blocks?.length && plainView;
    const openBanner = (b) =>
        openGroup({ group_id: b.group_id, name: b.name, variant_count: b.variant_count });

    const blocksPlan = (() => {
        if (!showBannerBlocks) return [];
        const free = (id) => !reservedIds.has(String(id));
        const scoped = !!category?.id || !!shopSlug;
        const inFeed = new Set(
            displayItems.filter((it) => it.row_type === "group" && bannerById.has(groupKeyOf(it))).map(groupKeyOf)
        );
        const ids = bannerPlan.blocks.flatMap((b) => b.groups).map(String)
            .filter(free).filter((id) => !scoped || inFeed.has(id));

        // Desktop: rows of equal tiles, one per feed column. Never a single giant banner.
        if (columnCount >= 3) {
            const per = Math.min(columnCount, 4);
            const out = [];
            for (let i = 0, n = 0; i < ids.length; i += per, n++) out.push({ key: `row:${n}`, template: "row", groups: ids.slice(i, i + per) });
            return out;
        }
        if (!scoped) return bannerPlan.blocks.map((b) => ({ ...b, groups: b.groups.filter(free) })).filter((b) => b.groups.length);

        const pattern = ["hero", "duo", "mosaic", "trio", "duo", "quad"];
        const size = { hero: 1, duo: 2, mosaic: 3, trio: 3, quad: 4 };
        const out = [];
        for (let i = 0, n = 0; i < ids.length; n++) {
            const t = pattern[n % pattern.length];
            const take = ids.slice(i, i + size[t]);
            out.push({ key: `feed:${category?.id || shopSlug}:${n}`, template: t, groups: take });
            i += take.length;
        }
        return out;
    })();

    // Only pull a group out of the grid if a banner block really shows it —
    // otherwise it would disappear from both places.
    const placedIds = new Set(blocksPlan.flatMap((b) => b.groups).map(String));
    const columnSource = showBannerBlocks
        ? displayItems.filter((it) => !(it.row_type === "group" && (placedIds.has(groupKeyOf(it)) || reservedIds.has(groupKeyOf(it)))))
        : displayItems;

    // Split the feed into sections; a banner block follows each FULL section
    // (and always the first one, even when it isn't full yet).
    // Once the feed is exhausted, every block not placed yet is appended so no banner is unreachable.
    const sectionSize = columnCount * SECTION_ROWS;
    const sections = [];
    for (let start = 0, bi = 0; start < columnSource.length; start += sectionSize, bi++) {
        const slice = columnSource.slice(start, start + sectionSize);
        const full = slice.length === sectionSize;
        sections.push({ items: slice, block: (full || !hasMore || bi === 0) ? (blocksPlan[bi] || null) : null });
    }
    if (!hasMore && !loading) {
        for (let bi = sections.length; bi < blocksPlan.length; bi++) sections.push({ items: [], block: blocksPlan[bi] });
    }

    // Paid duo after the first section, paid strip after the second (or right after the duo when the feed
    // has only one section so far). Each renders nothing when no ad is live.
    const adSlotsAfter = (si, n) => {
        const out = [];
        if (si === 0) out.push("home_duo");
        if (si === 1 || (si === 0 && n === 1)) out.push("home_strip");
        return out;
    };

    const seoPath = pathBrand ? `/brand/${encodeURIComponent(brandName)}`
        : pathShop ? `/seller/${encodeURIComponent(shopSlug)}`
            : brandName ? `/brand/${encodeURIComponent(brandName)}`   // legacy ?brand= URL → canonical points to clean URL
                : shopSlug ? `/seller/${encodeURIComponent(shopSlug)}`
                    : "/home";

    const sellerName = shopInfo?.display_name || shopSlug;
    const place = [shopInfo?.city, shopInfo?.state].filter(Boolean).join(", ");
    const thin = !!q || !!groupId || (!loading && items.length === 0);

    let seo;
    if (brandName) {
        seo = {
            title: `${brandName} Products – Wholesale Prices & Verified Sellers | BBM`,
            description: `Buy ${brandName} products wholesale on BBM. Compare verified sellers, MOQs and delivery times.`,
            jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage", name: `${brandName} products`, about: { "@type": "Brand", name: brandName } },
        };
    } else if (shopSlug) {
        seo = {
            title: `${sellerName}${place ? ` – ${place}` : ""} | Wholesale Seller on BBM`,
            description: `Shop wholesale products from ${sellerName}${place ? ` in ${place}` : ""} on BBM. View MOQs, delivery and order directly.`,
            jsonLd: {
                "@context": "https://schema.org", "@type": "LocalBusiness", name: sellerName,
                address: { "@type": "PostalAddress", addressLocality: shopInfo?.city, addressRegion: shopInfo?.state, addressCountry: "IN" }
            },
        };
    } else {
        seo = {
            title: "BBM – Wholesale marketplace to buy & sell from verified sellers",
            description: "Compare wholesale prices, MOQs and delivery from verified sellers across India. Buy or sell on BBM.",
        };
    }

    const goAllProducts = () => navigate("/home");

    let pinnedNotice = null;
    if (pinnedOnly && !loading) {
        const filtered = !!q.trim() || !!category?.id;
        if (!(isLoggedIn && token)) {
            pinnedNotice = (
                <PinnedNotice
                    title="Login to see your pinned products"
                    body="Pin products you buy often and find them here in one tap."
                    actionLabel="Login"
                    onAction={() => navigate("/login", { state: { from: `${location.pathname}${location.search}` } })}
                    secondaryLabel="Browse products"
                    onSecondary={goAllProducts}
                />
            );
        } else if (total == null && items.length === 0) {
            pinnedNotice = (
                <PinnedNotice title="Couldn't load your pins" body="Please check your connection and try again." actionLabel="Back to all products" onAction={goAllProducts} />
            );
        } else if (total != null && !hasMore && displayItems.length === 0) {
            pinnedNotice = filtered ? (
                <PinnedNotice title="No pinned products match" body="Try a different search or category." actionLabel="Back to all products" onAction={goAllProducts} />
            ) : (
                <PinnedNotice
                    title="Nothing pinned yet"
                    body="Tap the pin on any product to keep it here."
                    actionLabel="Go to all products"
                    onAction={goAllProducts}
                />
            );
        }
    }

    const hasStickyContent = myShopActive || !!brandName || !!groupId || (pinnedOnly && !forcePinned);

    return (
        <>
            <Seo {...seo} path={seoPath} noindex={thin} />
            {/* {!shopSlug && (
                    <FeedQuickActions
                        active={activeTile}
                        brandLabel={brandName}
                        onBrands={handleBrands}
                        onMyShop={handleSellers}
                    />
                )} */}
            <div
                ref={stickyRef}
                className={`sticky z-30 -mx-3 bg-white px-3 sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0 ${hasStickyContent ? "border-b pb-1" : ""}`}
                // style on the sticky div:
                style={{ top: `calc(${stickyTop}px + var(--bbm-tabs-h, 0px))`, borderColor: C.hairSoft }}
            >
                {myShopActive && (
                    <div className="px-1 pt-1">
                        <button
                            type="button"
                            onClick={handleShareShop}
                            className="inline-flex h-7 items-center gap-1.5 rounded-full border bg-white px-2.5 text-[11px] font-bold tracking-wide transition-colors hover:bg-black/[0.03] active:scale-[0.98]"
                            style={{ borderColor: C.hair, color: C.ink }}
                        >
                            <Share2 className="h-3 w-3" strokeWidth={2.3} /> Share shop
                        </button>
                    </div>
                )}

                {toolbar}

                {brandName && (
                    <ActiveViewStrip
                        variant="brand"
                        label="Brand"
                        name={brandName}
                        meta={total != null && !loading ? `${total} ${Number(total) === 1 ? "product" : "products"}` : null}
                        image={brandLogo.url}
                        imageLoading={brandLogo.loading}
                        onImageOpen={brandLogo.url ? () => setLightboxImages([brandLogo.url]) : undefined}
                        shareUrl={`${window.location.origin}/brand/${encodeURIComponent(brandName)}`}
                        shareTitle={`${brandName} on BBM`}
                        shareText={`Check out ${brandName} products on BBM`}
                        onShared={(result) => {
                            if (result === "copied") showToast({ message: "Brand link copied" }, 2000);
                            else if (result === "failed") showToast({ message: "Couldn't share. Try again" }, 2200);
                        }}
                        changeTo="/brands"
                        onClear={clearBrand}
                        clearLabel="Clear brand"
                    />
                )}

                {/* {shopSlug && fromSellers && (
                        <ActiveViewStrip
                            variant="seller"
                            label={myShopActive ? "Your shop" : "Seller"}
                            name={shopInfo?.display_name || shopSlug}
                            changeTo="/sellers"
                            onClear={clearShop}
                            clearLabel="Clear seller"
                        />
                    )} */}
                {groupId && (
                    <GroupViewStrip
                        name={groupInfo?.name || location.state?.groupName || "Variants"}
                        count={total ?? location.state?.groupCount ?? null}
                        onBack={handleGroupBack}
                    />
                )}

                {pinnedOnly && !forcePinned && (
                    <PinnedViewStrip
                        count={pinCount}
                        onClose={goAllProducts}
                    />
                )}
            </div>

            {forcePinned && pinnedOnly && (
                <div className="bbm-pin-strip">
                    <div className="bbm-pin-strip-in px-0.5">
                        <PinnedViewStrip
                            count={pinCount}
                            onClose={goAllProducts}
                            gst={<GstToggle includeGst={includeGst} onChange={setIncludeGst} />}
                        />
                    </div>
                </div>
            )}
            {/* MOBILE FULL-WIDTH LAYOUT: on phones this wrapper bleeds edge-to-edge
                    (-mx-3 cancels a parent's assumed px-3 padding; tweak to match your
                    actual page padding) — no rounded corners, so it never reads as a "card".
                    The rounded look returns from sm: and up. */}
            <div
                className="-mx-3 bg-white sm:mx-0 sm:rounded-2xl"
                ref={listWrapRef}
            >
                {paidAdsOn && (
                    <HomeAdsTop ads={liveAds} categoryId={category?.id || null} columns={columnCount}
                        fillers={fillerPool.hero} onFiller={openBanner} isPinned={pinnedNow} onTogglePin={handleToggleFollow} />
                )}

                {/* While the banner plan loads, hold its place so banners don't pop in and shove the list down. */}
                {groupId && (
                    <GroupBannerGallery
                        images={groupBannerImages}
                        loading={!!bannersLoading || loading}
                        columnCount={columnCount}
                        onOpen={setLightboxImages}
                    />
                )}
                {bannersLoading && plainView && !showFullSkeleton && <BannerBlockSkeleton />}
                {!loading && items.length > 0 && <SearchNotice info={searchInfo} query={q} />}
                {showFullSkeleton
                    ? (
                        <div className="flex divide-x" style={{ borderColor: C.hair }}>
                            {Array.from({ length: columnCount }).map((_, colIdx) => (
                                <div key={colIdx} className="min-w-0 flex-1 divide-y pt-3" style={{ borderColor: C.hairSoft }}>
                                    {Array.from({ length: Math.ceil(8 / columnCount) }).map((_, i) => (
                                        <RowSkeleton key={i} />
                                    ))}
                                </div>
                            ))}
                        </div>
                    )
                    : pinnedNotice ? pinnedNotice
                        : items.length === 0 && loadError === "first" ? (
                            <FeedRetry message="Couldn't load products. Check your connection." onRetry={retryLoad} />
                        ) : items.length === 0 || (q.trim() && !hasMore && displayItems.length === 0) ? (
                            <NoResultsEnquiry
                                query={q}
                                canEnquire={!groupId && !pinnedOnly}
                                title={groupId
                                    ? "No variants are available right now"
                                    : shopSlug
                                        ? (q ? "No products from this store match" : "No products from this store are available to you")
                                        : (q ? "No products match that search" : "No products here yet")}
                                hint={groupId ? "Go back to see all products." : q ? "Try a different search term." : shopSlug ? "Try a different category, or see all products." : "Try a different category."}
                            />
                        ) : (
                            <div style={{ opacity: loading ? 0.55 : 1, transition: "opacity 0.15s ease" }}>
                                {sections.map((section, si) => (
                                    <Fragment key={si}>
                                        {section.items.length > 0 && (
                                            <div className="flex divide-x pt-1" style={{ borderColor: C.hair }}>
                                                {bucketItemsByColumn(section.items, columnCount).map((colItems, colIdx) => (
                                                    <div key={colIdx} className="min-w-0 flex-1" style={{ borderColor: C.hairSoft }}>
                                                        {colItems.map((item) => {
                                                            const isGroup = item.row_type === "group";
                                                            const isOpen = !isGroup && openItemId === item.id;
                                                            const i = displayItems.indexOf(item);
                                                            return (
                                                                <motion.div
                                                                    key={item.id}
                                                                    ref={(el) => { if (el) rowRefs.current[item.id] = el; }}
                                                                    layout="position"
                                                                    transition={{ duration: 0.24, ease: EASE }}
                                                                    className="relative"
                                                                >
                                                                    {isGroup ? (
                                                                        bannerById.has(groupKeyOf(item)) ? (
                                                                            <GroupBannerCard
                                                                                banner={bannerById.get(groupKeyOf(item))}
                                                                                idx={i}
                                                                                animateEntrance={newlyAppearedIds.has(item.id)}
                                                                                onOpen={() => openGroup(item)}
                                                                            />
                                                                        ) : (
                                                                            <GroupRow
                                                                                item={item}
                                                                                idx={i}
                                                                                includeGst={includeGst}
                                                                                isLoggedIn={isLoggedIn}
                                                                                animateEntrance={newlyAppearedIds.has(item.id)}
                                                                                onOpen={() => openGroup(item)}
                                                                                onRequireLogin={() => requireLogin("Login to view real seller pricing.")}
                                                                            />
                                                                        )
                                                                    ) : (
                                                                        <>
                                                                            <ProductRow
                                                                                item={item}
                                                                                idx={i}
                                                                                isOpen={isOpen}
                                                                                onInfo={() => setInfoItemId(item.id)}
                                                                                onImageOpen={setLightboxImages}
                                                                                isFollowed={pinnedNow(item)}
                                                                                onToggleFollow={() => handleToggleFollow(item)}
                                                                                includeGst={includeGst}
                                                                                isLoggedIn={isLoggedIn}
                                                                                // Same dropdown in normal and seller view; in seller
                                                                                // view it loads only that seller's offer.
                                                                                onToggle={shopSlug ? undefined : () => {
                                                                                    dismissHint();
                                                                                    return toggleDropdown(item);
                                                                                }}
                                                                                hideFrom={!!shopSlug}
                                                                                showTapHint={showHint && !shopSlug && !pinnedOnly && item.id === firstHintId}
                                                                                onPrefetch={undefined}
                                                                                onRequireLogin={() => requireLogin("Login to view real seller pricing.")}
                                                                                animateEntrance={newlyAppearedIds.has(item.id)}
                                                                            />

                                                                            {shopSlug && (
                                                                                <ShopRowOffer
                                                                                    item={item}
                                                                                    version={`${item.lowest_price}|${item.lowest_price_available_stock}|${item.lowest_price_moq}`}
                                                                                    getOffer={getOffer}
                                                                                    includeGst={includeGst}
                                                                                    token={token}
                                                                                    isLoggedIn={isLoggedIn}
                                                                                    isOwnShop={myShopActive}
                                                                                    buyerAddress={buyerAddress}
                                                                                    onRequireLogin={(m) => requireLogin(typeof m === "string" ? m : "Login to view real seller pricing.")}
                                                                                    onBuy={(seller, intent) => handleBuySeller(item, seller, intent)}
                                                                                    onShare={(seller) => handleShareProduct(item, seller)}
                                                                                    onEdit={(submissionId) => setEditingSubmissionId(submissionId)}
                                                                                    onToast={(message) => showToast({ message }, 2200)}
                                                                                />
                                                                            )}

                                                                            <AnimatePresence>
                                                                                {highlightedItemId === item.id && (
                                                                                    <motion.div
                                                                                        key="highlight"
                                                                                        initial={{ opacity: 0 }}
                                                                                        animate={{ opacity: [0, 1, 1, 0] }}
                                                                                        exit={{ opacity: 0 }}
                                                                                        transition={{ duration: 1.8, times: [0, 0.15, 0.8, 1], ease: "easeInOut" }}
                                                                                        className="pointer-events-none absolute inset-0 z-10 rounded-xl"
                                                                                        style={{ background: `${C.primary}07`, boxShadow: `0 0 0 2px ${C.primary}55 inset` }}
                                                                                    />
                                                                                )}
                                                                            </AnimatePresence>

                                                                            <AnimatePresence initial={false}>
                                                                                {isOpen && (
                                                                                    <SellerDropdown
                                                                                        item={item}
                                                                                        state={sellerState[item.id]}
                                                                                        onBuySeller={(seller, intent) => handleBuySeller(item, seller, intent)}
                                                                                        onToast={(message) => showToast({ message }, 2200)}
                                                                                        onSell={() => handleSell(item)}
                                                                                        includeGst={includeGst}
                                                                                        sortMode={sellerSortMode}
                                                                                        isLoggedIn={isLoggedIn}
                                                                                        onRequireLogin={(m) => requireLogin(typeof m === "string" ? m : "Login to view real seller pricing.")}
                                                                                        onSortModeChange={setSellerSortMode}
                                                                                        currentUserId={currentUserId}
                                                                                        buyerAddress={buyerAddress}
                                                                                        navigate={navigate}
                                                                                        token={token}
                                                                                        shopMode={!!shopSlug}
                                                                                        isOwnShop={myShopActive}
                                                                                        onShareProduct={(seller) => handleShareProduct(item, seller)}
                                                                                        onOwnListingPriceApplied={(submissionId, newPrice) => patchOwnListing(item.id, submissionId, { price: newPrice })}
                                                                                        onOwnListingPatched={(submissionId, patch) => patchOwnListing(item.id, submissionId, patch)}
                                                                                        onOwnListingSaved={(message) => {
                                                                                            if (message) showToast({ message }, 2200);
                                                                                            loadSellersFor(item.id, { silent: true });
                                                                                        }}
                                                                                        onEditOwnListing={(submissionId) => setEditingSubmissionId(submissionId)}
                                                                                    />
                                                                                )}
                                                                            </AnimatePresence>
                                                                        </>
                                                                    )}
                                                                </motion.div>
                                                            );
                                                        })}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        {paidAdsOn && adSlotsAfter(si, sections.length).map((k) => (
                                            <AdBannerBlock key={k} placement={k} ads={liveAds[k]} columns={columnCount}
                                                fillers={k === "home_duo" ? fillerPool.duo : fillerPool.strip} onFiller={openBanner} />
                                        ))}
                                        {section.block && (
                                            <GroupBannerBlock
                                                block={section.block}
                                                bannersById={bannerById}
                                                columnCount={columnCount}
                                                priority={si === 0}
                                                onOpen={openBanner}
                                            />
                                        )}
                                    </Fragment>
                                ))}
                            </div>
                        )}
                {pinnedOnly && !loading && !hasMore && displayItems.length > 0 && <PinnedEndCard onHome={goAllProducts} />}
                {hasMore && !loading && (
                    <>
                        {loadingMore && (
                            <div className="flex divide-x border-t" style={{ borderColor: C.hair }}>
                                {Array.from({ length: columnCount }).map((_, colIdx) => (
                                    <div key={colIdx} className="min-w-0 flex-1" style={{ borderColor: C.hairSoft }}>
                                        {Array.from({ length: Math.ceil(PAGE_SIZE / columnCount) }).map((_, i) => (
                                            <RowSkeleton key={i} />
                                        ))}
                                    </div>
                                ))}
                            </div>
                        )}
                        {loadError === "more" && (
                            <FeedRetry compact message="Couldn't load more products." onRetry={retryLoad} />
                        )}
                        <div ref={sentinelRef} className="h-1" />
                    </>
                )}
            </div>

            {infoItemId && (
                <BrandItemDetailModal
                    brandItemId={infoItemId}
                    onClose={() => setInfoItemId(null)}
                    onViewSellers={(item) => { setInfoItemId(null); goToSellers(item); }}
                />
            )}

            <AnimatePresence>
                {loginPrompt && (
                    <LoginPromptModal
                        open
                        message={loginPrompt.message}
                        onConfirm={confirmLogin}
                        onCancel={cancelLogin}
                    />
                )}
                {buyState && buyerSellerPayload && (
                    <BuyNowModal
                        seller={buyerSellerPayload}
                        product={{
                            id: buyState.item.id,
                            name: buyState.item.name,
                            brand_name: buyState.item.brand_name,
                            brand_image: buyState.item.brand_image,
                            image: buyState.item.image,
                            model_no: buyState.item.model_no,
                            category_name: buyState.item.category_name,
                            subcategory_name: buyState.item.subcategory_name,
                        }}
                        onClose={() => setBuyState(null)}
                        resumeIntent={buyState.intent ? {
                            source: "buynow",
                            offerId: buyState.seller.submission_id,
                            quantity: buyState.intent.quantity,
                            basis: buyState.intent.basis,
                            orderMode: "standard",
                            notes: "",
                            addressId: null,
                        } : undefined}
                    />
                )}


            </AnimatePresence>

            {editingSubmissionId && (
                EditListingModal
                    ? createPortal(
                        <EditListingModal
                            token={token}
                            submissionId={editingSubmissionId}
                            focusSection={null}
                            onClose={() => setEditingSubmissionId(null)}
                            onSaved={() => {
                                setEditingSubmissionId(null);
                                if (openItemId) loadSellersFor(openItemId, { silent: true });
                            }}
                        />,
                        document.body
                    )
                    : (console.error("EditListingModal failed to import — check the file path/export"), null)
            )}

            {shopSlug && <StoreCheckoutBar />}
            <div className="pointer-events-none fixed inset-x-0 z-[80] flex justify-center px-4 bottom-[calc(84px+env(safe-area-inset-bottom,0px))] md:bottom-6">
                <AnimatePresence>
                    {followToast && (
                        <motion.div
                            role="status"
                            initial={{ opacity: 0, y: 10, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.96 }}
                            transition={{ duration: 0.18, ease: EASE }}
                            className="pointer-events-auto flex items-center gap-2 rounded-full bg-black py-1.5 pl-3.5 pr-1.5 text-[12px] font-bold text-white shadow-lg"
                        >
                            <span className="whitespace-nowrap">{followToast.message}</span>
                            {followToast.actionLabel ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        clearTimeout(followToastTimerRef.current);
                                        followToast.onAction?.();
                                        setFollowToast(null);
                                    }}
                                    className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-extrabold hover:bg-white/25"
                                >
                                    {followToast.actionLabel}
                                </button>
                            ) : (
                                <span className="w-1.5" />
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {lightboxImages && lightboxImages.length > 0 && (
                <ImageLightbox
                    images={lightboxImages}
                    alt=""
                    onClose={() => setLightboxImages(null)}
                />
            )}
        </>
    );
}