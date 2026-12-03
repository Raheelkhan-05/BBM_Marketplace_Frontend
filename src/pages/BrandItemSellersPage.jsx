// pages/BrandItemSellersPage.jsx
//
// Step 3 of the drill-down: sellers listing THIS exact brand item
// (seller_product_submissions, via catalog_brand_item_sellers so it can
// never leak a different variant's sellers in).
//
// LAYOUT (marketplace style):
//   - Wide page (max 1680px). Left: sticky product card (gallery, facts, Specs, Sell).
//     Right: ONE seller table (Seller | Min order | Delivery | Price | Action) on lg+,
//     stacked rows with "Swipe to buy" on mobile.
//   - Sticky toolbar sits under the global Header (--bbm-header-h): count, sort, filters.
//
// DATA / BEHAVIOUR (unchanged):
//   - Header search box -> SellerSearchContext filters this list (name / city / state).
//   - Filters: In stock, Freight included, Delivers to me, In my state, MOQ up to N,
//     Delivery within N days. While a search/filter is active the page loads every seller
//     in the background (60 at a time, up to 600) and filters client-side.
//   - GST uses the global switch (useHomeFilters), shared with Home.
//   - Product info: router state, then sellers response, then GET /catalog/brand-items/:idOrSlug.
//   - Sort tabs: Min MOQ / Best price / Fastest delivery ("Best price" is client-side).
//   - Login-gated pricing, mobile slide-to-buy, out-of-stock sinks, NOT DELIVERABLE,
//     own-listing price/promotion editor, realtime listing:update + reconcile + poll.
//
// If HomeProductFeed's pricing/seller helpers change, mirror them here.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { motion, AnimatePresence, useMotionValue, useTransform, animate } from "framer-motion";
import { ArrowLeft, MapPin, Truck, Boxes, Store, Lock, Zap, Ban, Pencil, X, ChevronRight, ChevronLeft, Loader2, Info, Package, ShoppingCart, Check, Clock, BadgePercent, SlidersHorizontal, SearchX } from "lucide-react";
import { fetchBrandItemSellers, fetchBrandItemInfo, updateSellerProductSubmission, fetchOrderConstraints } from "../utils/api";
import { useBuyerAddress } from "../context/BuyerAddressContext.jsx";
import { useSocket } from "../context/SocketContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import BuyNowModal from "../components/BuyNowModal";
import SellThisItemModal from "../components/catalog/SellThisItemModal";
import BrandItemDetailModal from "../components/catalog/BrandItemDetailModal";
import ImageLightbox from "../components/ImageLightbox.jsx";
import PromotionPlanModal, { PromotionRow, savePromotionPlan, saveResultMessage } from "../components/seller/listingForm/PromotionPlanModal.jsx";
import { InlineWheelField } from "../components/seller/listingForm/PriceWheelPicker.jsx";
import EditListingModal from "../components/seller/listingForm/EditListingModal.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useHomeFilters } from "../context/HomeFiltersContext.jsx";
import { useSellerSearch } from "../context/SellerSearchContext.jsx";
import { deriveDisplayPrices, hasOuterPack, getSaleUnit, round2 } from "../shared/packUnits.js";
import { checkLocationServiceable } from "../shared/orderConstraints.js";
import { toBuyerSellerPayload } from "../utils/buyerSellerPayload";
import { useCart } from "../context/CartContext.jsx";
import { addToCart, removeFromCart } from "../utils/cartApi.js";
import { purchaseLimits } from "../utils/pricing.js";
import { track } from "../lib/analytics.js";
import { resizedImageUrl } from "../utils/imageUrl";

const C = {
    ink: "#0B1116", muted: "#667077", primary: "#000000", secondary: "#000000",
    hair: "rgba(11,17,22,0.09)", hairSoft: "rgba(11,17,22,0.05)", imgBg: "#F4F5F6",
    teal: "#006F83",
    buy: "#D8420F", buyDeep: "#D2400E", buyTint: "#FDE9E2", buyHair: "rgba(216,66,15,0.30)",
    sell: "#1E78D6", sellDeep: "#1666B8",
    green: "#22A06B", greenInk: "#12794A",
};
const EASE = [0.16, 1, 0.3, 1];
const PAGE_SIZE = 24;
const MAX_RELOAD_SIZE = 200;
const FILTER_PAGE_SIZE = 60;
const MAX_FILTER_LOAD = 600;
const RECONCILE_DELAY_MS = 800;
const BELOW_HEADER = "var(--bbm-header-h, 0px)";
// One grid shared by the table header and every seller row (desktop).
const ROW_GRID = "lg:grid-cols-[minmax(0,1.5fr)_110px_120px_minmax(170px,1fr)_150px]";

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (identical to HomeProductFeed)
// ─────────────────────────────────────────────────────────────────────────────

const SELLER_SORT_OPTIONS = [
    { value: "min_moq", label: "Min MOQ" },
    { value: "best_price", label: "Best price" },
    { value: "fastest_delivery", label: "Fastest delivery" },
];

function sortModeToApiSort(sortMode) {
    if (sortMode === "min_moq") return "moq_asc";
    if (sortMode === "fastest_delivery") return "fastest_delivery";
    return "price_asc";
}

function inr(n) {
    const val = Number(n) || 0;
    return val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

const UNIT_SHORT = {
    pieces: "Pc", piece: "Pc", kg: "Kg", grams: "G", gram: "G",
    litres: "L", litre: "L", millilitres: "ml", millilitre: "ml",
    dozen: "doz", tons: "T", ton: "T",
};
function shortUnit(unit) {
    if (!unit) return "";
    return UNIT_SHORT[String(unit).trim().toLowerCase()] || String(unit);
}
function fmtQty(n) {
    return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 3 });
}

function priceUnitLabel(masterPackSize) {
    return Number(masterPackSize) >= 1 ? "master pack" : "pack";
}

// "1 Pack = 50 Kg", "1 Master Pack = 12 Packs = 120 Pc"
function packagingLabel(packSize, masterPackSize, unit) {
    const pack = Number(packSize) || 0;
    const master = Number(masterPackSize) || 0;
    if (!pack || !unit) return null;
    if (master > 1) return `1 Master Pack = ${master} Packs = ${master * pack} ${unit}`;
    return `1 Pack = ${pack} ${unit}`;
}

function isHiddenLabel(name) {
    return typeof name === "string" && name.trim().toLowerCase() === "pending";
}

// Letters + digits only, lowercase, so "Rajkot, Gujarat" / "rajkot gujarat" compare equal.
const norm = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9\u0080-\uFFFF]+/g, "");

// Later objects win, but only with real values (null / "" never erase a known value).
function mergeDefined(...objs) {
    const out = {};
    for (const o of objs) {
        if (!o || typeof o !== "object") continue;
        for (const [k, v] of Object.entries(o)) {
            if (v !== undefined && v !== null && v !== "") out[k] = v;
        }
    }
    return out;
}

// GET /catalog/brand-items/:idOrSlug returns { item } from catalog_brand_item_detail.
function normalizeBrandItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    const pick = (...v) => v.find((x) => x !== undefined && x !== null && x !== "");
    const firstImg = Array.isArray(raw.images) && raw.images.length
        ? (typeof raw.images[0] === "string" ? raw.images[0] : raw.images[0]?.url || raw.images[0]?.image_url)
        : undefined;
    return {
        id: pick(raw.id, raw.brand_item_id, raw.brandItemId),
        slug: raw.slug,
        name: pick(raw.name, raw.product_name, raw.productName),
        brand_name: pick(raw.brand_name, raw.brandName, raw.brand?.name),
        brand_image: pick(raw.brand_image, raw.brandImage, raw.brand?.image, raw.brand?.logo_url),
        image: pick(raw.image, raw.image_url, raw.imageUrl, firstImg),
        images: Array.isArray(raw.images) ? raw.images : undefined,
        gallery_images: Array.isArray(raw.gallery_images) ? raw.gallery_images : undefined,
        model_no: pick(raw.model_no, raw.modelNo, raw.model),
        category_name: pick(raw.category_name, raw.categoryName, raw.category?.name),
        subcategory_name: pick(raw.subcategory_name, raw.subcategoryName, raw.subcategory?.name),
    };
}

// ── Seller search + filters (client side over every loaded seller) ───────────
const EMPTY_FILTERS = { inStock: false, freight: false, deliverable: false, myState: false, maxMoq: "", maxDays: "" };
const DELIVERY_DAY_OPTIONS = [3, 5, 7, 10, 15];

// Every word must appear in the seller's name / city / state (separator-insensitive).
function sellerMatchesQuery(s, tokens) {
    if (!tokens.length) return true;
    const hay = [norm(s.display_name), norm(s.city), norm(s.state)].join(" ");
    return tokens.every((t) => hay.includes(t));
}

const toTitleCase = (str = "") => String(str).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// All images for a product, main image first, de-duplicated.
function getProductImages(item) {
    if (!item) return [];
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
function moqInSaleUnits(seller) {
    return Math.max(1, Number(seller.moq) || 1);
}

// Single definition of "out of stock" for list order, row styling and badge.
function isSellerOutOfStock(s) {
    return s.stock_type === "ready_stock" && Number(s.stock_quantity) < moqInSaleUnits(s);
}

// Single source of truth for "what does this seller actually charge at qty X".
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

// "Best price" only: search every real breakpoint for the lowest achievable price.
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
function sellerPricingForMode(seller, sortMode, includeGst) {
    if (sortMode === "min_moq") return computeEffectivePricing(seller, moqInSaleUnits(seller), includeGst);
    return bestAchievablePricing(seller, includeGst); // best_price + fastest_delivery
}

function isOwnSellerRow(sellerRow, currentUserId) {
    if (sellerRow?.is_own === true) return true;
    if (!currentUserId) return false;
    const ownerId = sellerRow?.shop_slug ?? null;
    return ownerId != null && String(ownerId) === String(currentUserId);
}

function mergeUniqueSellers(prev, incoming) {
    const seen = new Set(prev.map((s) => s.submission_id));
    const deduped = incoming.filter((s) => {
        if (seen.has(s.submission_id)) return false;
        seen.add(s.submission_id);
        return true;
    });
    return [...prev, ...deduped];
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

// ─────────────────────────────────────────────────────────────────────────────
// DELIVERABILITY (identical to HomeProductFeed). While a seller's data is still
// loading we treat it as deliverable; checkout re-validates on the server.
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
// Small visual pieces
// ─────────────────────────────────────────────────────────────────────────────

function FilterChip({ active, onClick, children, disabled = false, title }) {
    return (
        <button
            type="button"
            aria-pressed={active}
            disabled={disabled}
            title={title}
            onClick={onClick}
            className="whitespace-nowrap rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45"
            style={active ? { background: C.ink, borderColor: C.ink, color: "#fff" } : { background: "#fff", borderColor: C.hair, color: C.ink }}
        >
            {children}
        </button>
    );
}

function SellerSortToggle({ value, onChange, options }) {
    return (
        <div className="inline-flex w-fit gap-1 rounded-full p-0.5" style={{ background: C.hairSoft }}>
            {options.map((opt) => (
                <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChange(opt.value)}
                    className="whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors duration-150"
                    style={value === opt.value ? { background: C.ink, color: "#fff" } : { color: C.muted }}
                >
                    {opt.label}
                </button>
            ))}
        </div>
    );
}

// Small inline fact: icon + text, no pill background.
function Fact({ Icon, children, tone }) {
    return (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-semibold" style={{ color: tone || C.muted }}>
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />}
            {children}
        </span>
    );
}

// Status tags that carry information (best price / fastest).
function Tag({ Icon, children, tone = "green" }) {
    const s = tone === "green" ? { background: "#22A06B1A", color: C.greenInk } : { background: C.ink, color: "#fff" };
    return (
        <span className="inline-flex items-center gap-1 rounded px-1.5 py-[2px] text-[11px] font-bold" style={s}>
            {Icon && <Icon className="h-3 w-3" strokeWidth={2.4} />}
            {children}
        </span>
    );
}

// With a unit, every price is labelled by how many base units it covers
// ("/Pc", "/10 Pc", "/50 Pc"); without one it falls back to Pack / M Pack.
// A pack of exactly 1 unit would repeat the unit row, so that row is skipped.
function SellerPriceBlock({ pricing, unit }) {
    if (!pricing) return null;
    const { discountPercent, hasMasterPack, unit: u, pack, masterPack, packQty, masterQty } = pricing;
    const hasDiscount = discountPercent > 0;

    const short = shortUnit(unit);
    const packDuplicatesUnit = !!unit && Number(packQty) === 1;

    const rows = [
        unit ? { label: short, ...u, isUnit: true } : null,
        !packDuplicatesUnit ? { label: unit ? `${fmtQty(packQty)} ${short}` : "Pack", ...pack, isUnit: false } : null,
        hasMasterPack && masterPack ? { label: unit ? `${fmtQty(masterQty)} ${short}` : "M Pack", ...masterPack, isUnit: false } : null,
    ].filter(Boolean);

    if (!rows.length) return null;

    return (
        <div className="grid shrink-0 items-baseline gap-x-1 gap-y-0" style={{ gridTemplateColumns: "auto auto auto" }}>
            {rows.map((r) => (
                <div key={r.label} className="contents">
                    {hasDiscount && (
                        <span className="whitespace-nowrap text-right text-[10px] font-semibold tabular-nums line-through" style={{ color: C.muted }}>
                            ₹{inr(r.original)}
                        </span>
                    )}
                    <span
                        className={`whitespace-nowrap text-right tabular-nums ${r.isUnit ? "text-[17px] font-extrabold" : "text-[12.5px] font-bold"}`}
                        style={{ color: hasDiscount ? C.secondary : C.ink, gridColumn: hasDiscount ? "auto" : "1 / span 2" }}
                    >
                        ₹{inr(r.final)}
                    </span>
                    <span className="whitespace-nowrap text-left text-[10px] font-semibold" style={{ color: C.muted }}>
                        /{r.label}
                    </span>
                </div>
            ))}
        </div>
    );
}

// Blurred/locked pricing block shown to logged-out visitors, same as the feed.
function dummyPriceFor(seed) {
    const str = String(seed || "x");
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return 199 + (h % 4300);
}
function LockedPriceBlock({ seed, unit, onClick }) {
    const rows = [unit ? { label: unit, value: dummyPriceFor(seed + "u") } : null, { label: "Pack", value: dummyPriceFor(seed + "p") }].filter(Boolean);
    return (
        <div
            role="button"
            tabIndex={0}
            onClick={(e) => { e.stopPropagation(); onClick?.(); }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onClick?.(); } }}
            aria-label="Login to view price"
            className="group flex min-w-[112px] cursor-pointer select-none flex-col items-end gap-1.5"
        >
            <div className="rounded-md px-2 py-1.5 transition-all duration-150 group-hover:bg-black/[0.018]">
                <div className="flex flex-col gap-1">
                    {rows.map((r) => (
                        <div key={r.label} className="grid items-baseline gap-x-1 leading-none" style={{ gridTemplateColumns: "10px minmax(42px, auto) 38px" }}>
                            <span className="text-[12px] font-extrabold" style={{ color: C.ink }}>₹</span>
                            <span className="min-w-0 whitespace-nowrap text-right text-[12px] font-extrabold tabular-nums" style={{ color: C.ink, filter: "blur(4.5px)", opacity: 0.55, userSelect: "none", pointerEvents: "none" }}>
                                {inr(r.value)}
                            </span>
                            <span className="whitespace-nowrap text-[9px] font-semibold tracking-[0.01em]" style={{ color: C.muted }}>/{r.label}</span>
                        </div>
                    ))}
                </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-[4px] text-[10px] font-extrabold leading-none whitespace-nowrap transition-all duration-150 group-hover:-translate-y-[1px]" style={{ color: "#000000", background: "#0000000D", border: "1px solid #00000028" }}>
                <Lock className="h-2.5 w-2.5" strokeWidth={2.6} />
                Login to view
            </span>
        </div>
    );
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
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full" style={{ background: "#00000014" }}>
                    <Lock className="h-5 w-5" style={{ color: C.primary }} strokeWidth={2.5} />
                </div>
                <p className="text-center text-[14.5px] font-extrabold" style={{ color: C.ink }}>Login required</p>
                <p className="mt-1.5 text-center text-[12.5px] font-medium leading-snug" style={{ color: C.muted }}>
                    {message || "You need to login to view seller pricing and place an order."}
                </p>
                <div className="mt-5 flex gap-2">
                    <button onClick={onCancel} className="flex-1 rounded-xl border py-2.5 text-[12.5px] font-bold" style={{ borderColor: C.hair, color: C.ink }}>Cancel</button>
                    <button onClick={onConfirm} className="flex-1 rounded-xl py-2.5 text-[12.5px] font-bold text-white" style={{ background: C.primary }}>Login</button>
                </div>
            </motion.div>
        </motion.div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Slide to confirm (identical to HomeProductFeed). Used for "Swipe to buy" on
// mobile and for confirming own-listing price/promotion changes.
// ─────────────────────────────────────────────────────────────────────────────
const SLIDE_KNOB = 40;
const SLIDE_KNOB_COMPACT = 32;
const SLIDE_PAD = 4;

function SlideToConfirm({
    label, onConfirm, busy, resetKey, disabled = false,
    compact = false, busyLabel = "Updating…", doneLabel = "Updated",
}) {
    const knob = compact ? SLIDE_KNOB_COMPACT : SLIDE_KNOB;
    const trackRef = useRef(null);
    const x = useMotionValue(0);
    const [maxX, setMaxX] = useState(0);
    const [confirmed, setConfirmed] = useState(false);

    // ResizeObserver: inside a `md:hidden` block the track measures 0 while
    // hidden and gets its real width the moment the breakpoint flips.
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
            style={{ background: C.buyTint, opacity: disabled ? 0.5 : 1 }}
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

// ─────────────────────────────────────────────────────────────────────────────
// Own-listing price + promotion editor (identical to HomeProductFeed).
// ─────────────────────────────────────────────────────────────────────────────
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
            className="fixed inset-0 z-[999] flex items-center justify-center overflow-y-auto bg-black/50 px-4 py-6 backdrop-blur-sm"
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

// Compact trigger shown in the seller row for YOUR OWN listing.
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
                <div className="grid items-baseline gap-x-1 gap-y-0.5" style={{ gridTemplateColumns: "auto auto" }}>
                    {priceRows.map((r) => (
                        <div key={r.label} className="contents">
                            <span className="whitespace-nowrap text-right text-[13px] font-extrabold tabular-nums" style={{ color: C.ink }}>{r.value}</span>
                            <span className="whitespace-nowrap text-left text-[9px] font-semibold tracking-wide" style={{ color: C.muted }}>/{r.label}</span>
                        </div>
                    ))}
                </div>

                <div className="flex w-full items-center gap-1.5 border-t pt-1" style={{ borderColor: C.hairSoft }}>
                    <span className="text-[9.5px] font-bold tracking-wide" style={{ color: C.muted }}>Promo</span>
                    <span className="text-[10.5px] font-extrabold tabular-nums" style={{ color: C.ink }}>{commissionPercent}%</span>
                </div>

                <span
                    className="mt-0.5 flex items-center gap-1 self-stretch justify-center rounded-lg px-2 py-1 text-[9.5px] font-bold tracking-wide transition-colors duration-150"
                    style={{ background: pressed ? `${C.secondary}14` : C.hairSoft, color: C.secondary }}
                >
                    <Pencil className="h-2.5 w-2.5" strokeWidth={2.5} />
                    Edit price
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

// ─────────────────────────────────────────────────────────────────────────────
// PRODUCT CARD — gallery with thumbnails, name, facts, Specs + Sell actions.
//   < sm : stacked. sm..lg : gallery left, details right. lg+ : sticky column.
// ─────────────────────────────────────────────────────────────────────────────
function ProductGallery({ images, onOpen }) {
    const [i, setI] = useState(0);
    const [failed, setFailed] = useState({});
    useEffect(() => { setI(0); setFailed({}); }, [images[0]]);
    const src = images[i];
    const go = (d) => setI((p) => (p + d + images.length) % images.length);

    return (
        <div>
            <div className="group relative aspect-square w-full overflow-hidden rounded-xl" style={{ background: C.imgBg }}>
                {src && !failed[i] ? (
                    <button type="button" onClick={onOpen} aria-label="View product image full screen" className="flex h-full w-full cursor-zoom-in items-center justify-center p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006F83]">
                        <img
                            key={src}
                            src={resizedImageUrl(src, { width: 800 })}
                            alt=""
                            referrerPolicy="no-referrer"
                            decoding="async"
                            onError={() => setFailed((f) => ({ ...f, [i]: true }))}
                            className="h-full w-full object-contain mix-blend-multiply"
                        />
                    </button>
                ) : (
                    <div className="flex h-full w-full items-center justify-center"><Package className="h-10 w-10" style={{ color: C.muted }} strokeWidth={1.4} /></div>
                )}
                {images.length > 1 && (
                    <>
                        <button type="button" aria-label="Previous image" onClick={() => go(-1)} className="absolute left-2 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow transition-opacity hover:bg-white sm:flex lg:opacity-0 lg:group-hover:opacity-100"><ChevronLeft className="h-4 w-4" /></button>
                        <button type="button" aria-label="Next image" onClick={() => go(1)} className="absolute right-2 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 shadow transition-opacity hover:bg-white sm:flex lg:opacity-0 lg:group-hover:opacity-100"><ChevronRight className="h-4 w-4" /></button>
                    </>
                )}
            </div>
            {images.length > 1 && (
                <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {images.slice(0, 6).map((u, k) => (
                        <button
                            key={u}
                            type="button"
                            onClick={() => setI(k)}
                            aria-label={`Image ${k + 1}`}
                            aria-current={k === i}
                            className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 p-0.5 transition-colors"
                            style={{ borderColor: k === i ? C.ink : "transparent", background: C.imgBg }}
                        >
                            <img src={resizedImageUrl(u, { width: 128 })} alt="" loading="lazy" className="h-full w-full object-contain mix-blend-multiply" />
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function BrandMark({ name, image }) {
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [image]);
    if (!name) return null;
    if (image && !failed) {
        return <img src={resizedImageUrl(image, { width: 128 })} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-5 w-7 shrink-0 rounded object-cover" />;
    }
    return <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-black/[0.06] text-[9px] font-extrabold" style={{ color: C.ink }}>{name.trim().slice(0, 2).toUpperCase()}</span>;
}

// Phones: a slim bar (~92px) so sellers are visible immediately. Gallery and the
// full fact table stay on lg+, where there is room. Specs open in the modal.
function MobileProductBar({ product, packaging, resolving, sellerCount, onInfo, onImageOpen, canSell, onSell }) {
    const images = getProductImages(product);
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [images[0]]);
    const name = product.name ? toTitleCase(product.name) : null;
    const line = [product.brand_name, product.model_no].filter(Boolean).join(" · ");

    return (
        <div className="rounded-2xl border bg-white p-2.5 lg:hidden" style={{ borderColor: C.hair }}>
            <div className="flex items-start gap-3">
                <button
                    type="button"
                    onClick={() => images.length && onImageOpen(images)}
                    aria-label="View product image"
                    className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl p-1"
                    style={{ background: C.imgBg }}
                >
                    {images[0] && !failed ? (
                        <img src={resizedImageUrl(images[0], { width: 256 })} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-contain mix-blend-multiply" />
                    ) : (
                        <Package className="h-6 w-6" style={{ color: C.muted }} strokeWidth={1.5} />
                    )}
                </button>

                <div className="min-w-0 flex-1">
                    {name ? (
                        <h1 className="text-[15px] font-extrabold leading-snug" style={{ color: C.ink, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>{name}</h1>
                    ) : resolving ? (
                        <div className="space-y-1.5 py-1" aria-hidden>
                            <div className="h-3.5 w-4/5 animate-pulse rounded" style={{ background: C.hairSoft }} />
                            <div className="h-3.5 w-2/5 animate-pulse rounded" style={{ background: C.hairSoft }} />
                        </div>
                    ) : (
                        <h1 className="text-[15px] font-extrabold" style={{ color: C.ink }}>Product</h1>
                    )}
                    {line && <p className="mt-0.5 truncate text-[12px] font-semibold" style={{ color: C.teal }}>{line}</p>}
                    {packaging && <p className="mt-0.5 truncate text-[11.5px]" style={{ color: C.muted }}>{packaging}</p>}
                </div>
            </div>

            <div className="mt-2 flex items-center gap-2">
                <button type="button" onClick={onInfo} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[12px] font-bold active:scale-[0.98]" style={{ borderColor: C.hair, color: C.ink }}>
                    <Info className="h-3.5 w-3.5" /> Specs
                </button>
                {canSell && (
                    <button type="button" onClick={onSell} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-bold text-white active:scale-[0.98]" style={{ background: C.sell }}>
                        <Store className="h-3.5 w-3.5" /> Sell this
                    </button>
                )}
            </div>
        </div>
    );
}

function ProductPanel({ product, packaging, resolving, sellerCount, onInfo, onImageOpen, canSell, onSell }) {
    const images = getProductImages(product);
    const name = product.name ? toTitleCase(product.name) : null;
    const category = isHiddenLabel(product.category_name) ? null : product.category_name;
    const subcategory = isHiddenLabel(product.subcategory_name) ? null : product.subcategory_name;
    const crumbs = [category, subcategory].filter(Boolean);
    const specs = [
        product.brand_name ? { k: "Brand", v: product.brand_name } : null,
        product.model_no ? { k: "Model", v: product.model_no } : null,
        packaging ? { k: "Packing", v: packaging } : null,
        sellerCount != null ? { k: "Sellers", v: String(sellerCount) } : null,
    ].filter(Boolean);

    return (
        <>
            <MobileProductBar product={product} packaging={packaging} resolving={resolving} sellerCount={sellerCount} onInfo={onInfo} onImageOpen={onImageOpen} canSell={canSell} onSell={onSell} />

            <aside aria-label="Selected product" className="hidden lg:sticky lg:block" style={{ top: `calc(${BELOW_HEADER} + 12px)` }}>
                <div className="rounded-2xl border bg-white p-4" style={{ borderColor: C.hair }}>
                    <ProductGallery images={images} onOpen={() => images.length && onImageOpen(images)} />

                    <div className="mt-4 min-w-0">
                        {crumbs.length > 0 && <p className="mb-1.5 truncate text-[12px] font-medium" style={{ color: C.muted }}>{crumbs.join(" / ")}</p>}

                        {name ? (
                            <h1 className="text-[21px] font-extrabold leading-snug" style={{ color: C.ink, overflowWrap: "anywhere" }}>{name}</h1>
                        ) : resolving ? (
                            <div className="space-y-2 py-1" aria-hidden>
                                <div className="h-5 w-4/5 animate-pulse rounded" style={{ background: C.hairSoft }} />
                                <div className="h-5 w-3/5 animate-pulse rounded" style={{ background: C.hairSoft }} />
                            </div>
                        ) : (
                            <h1 className="text-[19px] font-extrabold" style={{ color: C.ink }}>Product</h1>
                        )}

                        {specs.length > 0 && (
                            <dl className="mt-3 border-y text-[13px]" style={{ borderColor: C.hairSoft }}>
                                {specs.map((r) => (
                                    <div key={r.k} className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0" style={{ borderColor: C.hairSoft }}>
                                        <dt className="shrink-0" style={{ color: C.muted }}>{r.k}</dt>
                                        <dd className="flex min-w-0 items-center gap-1.5 text-right font-bold" style={{ color: C.ink }}>
                                            {r.k === "Brand" && <BrandMark name={product.brand_name} image={product.brand_image} />}
                                            <span className={r.k === "Packing" ? "" : "truncate"}>{r.v}</span>
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        )}

                        <div className="mt-3 flex flex-col gap-2">
                            <button type="button" onClick={onInfo} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border text-[13px] font-bold transition-colors hover:bg-black/[0.03] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006F83]" style={{ borderColor: C.hair, color: C.ink }}>
                                <Info className="h-4 w-4" /> Specs and details
                            </button>
                            {canSell && (
                                <button
                                    type="button"
                                    onClick={onSell}
                                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold text-white transition-colors active:scale-[0.99]"
                                    style={{ background: C.sell }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = C.sellDeep; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = C.sell; }}
                                >
                                    <Store className="h-4 w-4" /> Sell this product
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </aside>
        </>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Seller table: header row (desktop) + one row per seller
// ─────────────────────────────────────────────────────────────────────────────
// Seller logo with initial fallback. The field name is not known for sure, so the
// common ones are tried in order; a broken URL falls back to the initial.
const sellerLogoOf = (s) =>
    s.shop_logo || s.shop_logo_url || s.seller_logo || s.logo_url || s.logo || s.shop_image || s.avatar_url || s.profile_image || null;

function SellerAvatar({ seller }) {
    const src = sellerLogoOf(seller);
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [src]);
    const initial = (seller.display_name || "?").trim().charAt(0).toUpperCase();
    return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white text-[16px] font-extrabold" style={{ borderColor: C.hair, color: C.ink, background: src && !failed ? "#fff" : C.imgBg }}>
            {src && !failed ? (
                <img src={resizedImageUrl(src, { width: 128 })} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-contain p-0.5" />
            ) : initial}
        </span>
    );
}

function SellerTableHeader() {
    const h = "text-[12px] font-semibold";
    return (
        <div className={`hidden items-center gap-4 border-b px-4 py-2.5 lg:grid ${ROW_GRID}`} style={{ borderColor: C.hair, background: "#FAFAFB", color: C.muted }}>
            <span className={h}>Seller</span>
            <span className={h}>Min order</span>
            <span className={h}>Delivery</span>
            <span className={`${h} text-right`}>Price</span>
            <span className={h}>&nbsp;</span>
        </div>
    );
}

// Same default basis rule as the Home feed / BuyNowModal, so lines added here and there agree.
const cartBasisFor = (s) => (Number(s.units_per_master_pack) >= 1 ? "per_master_pack" : "per_pack");

// Add to cart at the seller's minimum order quantity (quantity is changed in the cart).
// Uses the same CartContext + cart API as the Home feed. Once added it shows "In cart" with Remove.
function SellerCartButton({ seller: s, token, isLoggedIn, onRequireLogin, onToast }) {
    const { getLine, setLine } = useCart();
    const id = s.submission_id;
    const line = getLine(id);
    const basis = line?.basis || cartBasisFor(s);
    const lim = useMemo(() => purchaseLimits({
        purchase_basis: basis, pack_size: s.pack_size, units_per_master_pack: s.units_per_master_pack,
        moq: s.moq, stock_type: s.stock_type, available_stock: s.stock_quantity,
    }), [basis, s.pack_size, s.units_per_master_pack, s.moq, s.stock_type, s.stock_quantity]);
    const [busy, setBusy] = useState(false);

    const needLogin = () => {
        if (!isLoggedIn || !token) { onRequireLogin?.(); return true; }
        return false;
    };

    const add = async (e) => {
        e.stopPropagation();
        if (busy || lim.outOfStock || needLogin()) return;
        setBusy(true);
        let res = null;
        try { res = await addToCart(token, { submissionId: id, quantity: Number(lim.min), purchaseBasis: basis }); } catch { res = null; }
        setBusy(false);
        if (!res?.success) { onToast?.(res?.message || "Couldn't add to cart."); return; }
        setLine(id, Number(lim.min), basis);
        track("add_to_cart", { source: "seller_page", purchase_basis: basis, quantity: Number(lim.min) });
        onToast?.("Added to cart");
    };

    const remove = async (e) => {
        e.stopPropagation();
        if (busy || needLogin()) return;
        setBusy(true);
        let res = null;
        try { res = await removeFromCart(token, id); } catch { res = null; }
        setBusy(false);
        if (res && res.success === false) { onToast?.(res.message || "Couldn't remove the item."); return; }
        setLine(id, 0);
        onToast?.("Removed from cart");
    };

    if (line) {
        return (
            <div className="relative z-10 flex h-10 items-center justify-between gap-2 rounded-lg border px-3 md:w-full" style={{ borderColor: "#22A06B66", background: "#22A06B14" }}>
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-[13.5px] font-bold" style={{ color: C.greenInk }}>
                    <Check className="h-3.5 w-3.5" strokeWidth={3} /> In cart
                </span>
                <button type="button" onClick={remove} disabled={busy} className="whitespace-nowrap text-[11.5px] font-bold underline-offset-2 hover:underline disabled:opacity-50" style={{ color: C.muted }}>
                    {busy ? "…" : "Remove"}
                </button>
            </div>
        );
    }

    return (
        <button
            type="button"
            onClick={add}
            disabled={busy || lim.outOfStock}
            className="relative z-10 flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-bold transition-transform active:scale-[0.98] disabled:opacity-60 md:w-full"
            style={{ background: "#FFD60A", color: C.ink }}
        >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
            Add to cart
        </button>
    );
}

function SellerRow({
    s, sortMode, includeGst, isFastest, isBest, isOwn, isLoggedIn, notDeliverable, buyerAddress,
    showOutOfStockLabel, token, savingOwn, slideTick,
    onBuy, onRequireLogin, onOwnApply, onEditOwn, onToast,
}) {
    const pricing = sellerPricingForMode(s, sortMode, includeGst);
    const outOfStock = isSellerOutOfStock(s);
    const days = s.total_delivery_days;
    const interactive = !outOfStock && !notDeliverable && !isOwn;
    const moqUnit = `${priceUnitLabel(s.units_per_master_pack)}${Number(s.moq) === 1 ? "" : "s"}`;
    const place = [s.city, s.state].filter(Boolean).join(", ");

    return (
        <Fragment>
            {showOutOfStockLabel && (
                <p className="border-b px-4 py-2 text-[12px] font-bold" style={{ color: C.muted, borderColor: C.hair, background: "#FAFAFB" }}>Out of stock</p>
            )}
            <div
                role={interactive ? "button" : undefined}
                tabIndex={interactive ? 0 : -1}
                onClick={() => interactive && onBuy()}
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && interactive && e.target === e.currentTarget) { e.preventDefault(); onBuy(); } }}
                className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 border-b px-3.5 py-3.5 transition-colors last:border-b-0 sm:px-4 lg:items-center ${ROW_GRID} ${interactive ? "cursor-pointer hover:bg-[#FFF8F5] max-md:cursor-default" : ""} ${isBest || isFastest ? "bg-[#FFFBF9]" : ""}`}
                style={{ borderColor: C.hairSoft, ...(outOfStock ? { opacity: 0.55, pointerEvents: "none" } : notDeliverable ? { opacity: 0.75 } : null) }}
            >
                {/* Seller */}
                <div className="flex min-w-0 items-start gap-3">
                    <SellerAvatar seller={s} />
                    <div className="min-w-0">
                        <p className="flex min-w-0 items-center gap-1.5 text-[15px] font-bold leading-tight" style={{ color: C.ink }}>
                            <span className="truncate">{s.display_name}</span>
                            {isOwn && <span className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-bold text-white" style={{ background: C.ink }}>You</span>}
                        </p>
                        {place && <p className="mt-1 flex items-center gap-1 truncate text-[12.5px]" style={{ color: C.muted }}><MapPin className="h-3.5 w-3.5 shrink-0" />{place}</p>}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {isBest && <Tag Icon={BadgePercent}>Best price</Tag>}
                            {isFastest && <Tag Icon={Zap} tone="ink">Fastest</Tag>}
                            <Fact Icon={Truck} tone={s.freight_included ? C.teal : undefined}>{s.freight_included ? "Freight included" : "Freight extra"}</Fact>
                            {/* mobile/tablet only: MOQ + delivery live here (separate columns on lg+) */}
                            <span className="contents lg:hidden">
                                <Fact Icon={Boxes}>{s.moq ? `MOQ ${s.moq} ${moqUnit}` : "MOQ -"}</Fact>
                                {!notDeliverable && days != null && <Fact Icon={Clock}>~{days}d</Fact>}
                            </span>
                        </div>
                        {!notDeliverable && !s.is_custom_priced && pricing?.discountPercent > 0 && (
                            <p className="mt-1.5 text-[12px] font-bold" style={{ color: C.greenInk }}>
                                {pricing.saleQty}+ {pricing.saleUnit}{pricing.saleQty === 1 ? "" : "s"}: {pricing.discountPercent}% off
                            </p>
                        )}
                    </div>
                </div>

                {/* Min order (lg+) */}
                <div className="hidden lg:block">
                    <p className="text-[14px] font-bold tabular-nums" style={{ color: C.ink }}>{s.moq || "-"}</p>
                    <p className="text-[12px]" style={{ color: C.muted }}>{moqUnit}</p>
                </div>

                {/* Delivery (lg+) */}
                <div className="hidden lg:block">
                    {!notDeliverable && days != null ? (
                        <>
                            <p className="text-[14px] font-bold tabular-nums" style={{ color: C.ink }}>~{days} days</p>
                            {s.delivery_timeline && <p className="truncate text-[12px]" style={{ color: C.muted }} title={s.delivery_timeline}>{s.delivery_timeline}</p>}
                        </>
                    ) : (
                        <p className="text-[12.5px]" style={{ color: C.muted }}>{notDeliverable ? "-" : "Set Deliver to"}</p>
                    )}
                </div>

                {/* Price */}
                <div className="flex justify-end text-right">
                    {outOfStock ? (
                        <span className="rounded px-2 py-1 text-[11px] font-bold" style={{ background: "#f1f1f1", color: C.muted }}>Out of stock</span>
                    ) : notDeliverable ? (
                        <div className="flex max-w-[11rem] flex-col items-end gap-1">
                            <span className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold" style={{ background: "#FDECEC", color: "#B3261E" }}><Ban className="h-3 w-3" strokeWidth={2.6} /> Not deliverable</span>
                            <span className="text-[11.5px] leading-snug" style={{ color: C.muted }}>Doesn't ship to {buyerAddress?.city}{buyerAddress?.state ? `, ${buyerAddress.state}` : ""}</span>
                        </div>
                    ) : !isLoggedIn ? (
                        <div className="relative z-10"><LockedPriceBlock seed={s.submission_id} unit={s.unit} onClick={onRequireLogin} /></div>
                    ) : isOwn ? (
                        <OwnListingPriceCell seller={s} includeGst={includeGst} token={token} submitting={savingOwn} onApply={onOwnApply} />
                    ) : (
                        <SellerPriceBlock pricing={pricing} unit={s.unit} />
                    )}
                </div>

                {/* Action. md+: Buy now with Add to cart stacked under it. Mobile: slider and Add to cart in one row. */}
                <div className="col-span-2 lg:col-span-1">
                    {isOwn ? (
                        <button type="button" onClick={(e) => { e.stopPropagation(); onEditOwn(s.submission_id); }} className="relative z-10 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold text-white" style={{ background: C.ink }}>
                            <Pencil className="h-3.5 w-3.5" /> Edit listing
                        </button>
                    ) : interactive && isLoggedIn ? (
                        <div className="flex items-stretch gap-2 md:flex-col">
                            {/* <div data-swipe-buy="" className="relative z-10 min-w-0 flex-1 md:hidden" onClick={(e) => e.stopPropagation()}>
                                <SlideToConfirm compact label="Swipe to buy" busyLabel="Opening…" doneLabel="Opening…" resetKey={`${s.submission_id}:${slideTick}`} onConfirm={onBuy} />
                            </div> */}

                            <SellerCartButton seller={s} token={token} isLoggedIn={isLoggedIn} onRequireLogin={onRequireLogin} onToast={onToast} />
                            <span className="h-10 w-full items-center justify-center rounded-lg text-[15px] font-bold text-white flex" style={{ background: C.buy }}>Buy now</span>
                        </div>
                    ) : null}
                </div>
            </div>
        </Fragment>
    );
}

function RowSkeleton() {
    const bar = (cls) => <div className={`animate-pulse rounded ${cls}`} style={{ background: C.hairSoft }} />;
    return (
        <div className="flex items-center gap-3 border-b px-4 py-4" style={{ borderColor: C.hairSoft }}>
            <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg" style={{ background: C.hairSoft }} />
            <div className="flex-1 space-y-2">{bar("h-3.5 w-2/5")}{bar("h-3 w-1/4")}</div>
            <div className="hidden w-40 space-y-2 sm:block">{bar("ml-auto h-4 w-20")}{bar("ml-auto h-3 w-14")}</div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

export default function BrandItemSellersPage() {
    const { idOrSlug } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const brandItemHint = location.state?.brandItem;
    // A navigation that built the URL from a missing id/slug produces the literal
    // string "undefined" — never treat that as a real id.
    const routeId = idOrSlug && idOrSlug !== "undefined" && idOrSlug !== "null" ? idOrSlug : null;
    const brandItemId = brandItemHint?.id || brandItemHint?.brand_item_id || routeId;

    const { profile, token, effectiveLoggedIn, needsOnboarding } = useAuth();
    const currentUserId = profile?.shop_slug ?? null;
    const isLoggedIn = effectiveLoggedIn;

    const { selectedAddress: buyerAddress } = useBuyerAddress();

    const [sortMode, setSortMode] = useState("best_price");
    // GST switch is the global one (Header), shared with Home.
    const { includeGst } = useHomeFilters();
    // Seller search box lives in the Header on this route.
    const { query: sellerQuery, setQuery: setSellerQuery } = useSellerSearch();
    const [filters, setFilters] = useState(EMPTY_FILTERS);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const [error, setError] = useState(null);
    const [fetchedItem, setFetchedItem] = useState(null);
    const [detailItem, setDetailItem] = useState(null);

    const [buySeller, setBuySeller] = useState(null);
    const [sellOpen, setSellOpen] = useState(false);
    const [loginPrompt, setLoginPrompt] = useState(null);
    const [editingSubmissionId, setEditingSubmissionId] = useState(null);
    const [savingOwnPriceId, setSavingOwnPriceId] = useState(null);
    const [toast, setToast] = useState(null); // { message }
    const [slideTick, setSlideTick] = useState(0); // bump to reset every "Swipe to buy" slider
    const [infoOpen, setInfoOpen] = useState(false);
    const [lightboxImages, setLightboxImages] = useState(null);

    const abortRef = useRef(null);
    const reqSeqRef = useRef(0);
    const toastTimerRef = useRef(null);
    const reconcileTimerRef = useRef(null);
    const lastTsRef = useRef(new Map());
    const itemsRef = useRef([]);
    const runQueryRef = useRef(null);
    itemsRef.current = items;

    const showToast = useCallback((message, ms = 2200) => {
        clearTimeout(toastTimerRef.current);
        setToast({ message });
        toastTimerRef.current = setTimeout(() => setToast(null), ms);
    }, []);

    // If the buyer's address becomes unavailable while "Fastest delivery" was
    // selected, fall back to a mode that still makes sense.
    useEffect(() => {
        if (sortMode === "fastest_delivery" && !(buyerAddress?.city && buyerAddress?.state)) {
            setSortMode("best_price");
        }
    }, [buyerAddress, sortMode]);

    // Single fetch function. A sequence number makes sure only the LATEST
    // request ever touches state.
    const runQuery = useCallback((offset, { append = false, silent = false, limit = PAGE_SIZE } = {}) => {
        if (!brandItemId) {
            reqSeqRef.current += 1;
            setError("Couldn't open this product. Please go back and try again.");
            setLoading(false);
            setIsRefreshing(false);
            setLoadingMore(false);
            setHasMore(false);
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        const seq = ++reqSeqRef.current;

        if (append) setLoadingMore(true);
        else { setLoadingMore(false); (silent ? setIsRefreshing : setLoading)(true); }

        fetchBrandItemSellers(brandItemId, {
            sort: sortModeToApiSort(sortMode),
            limit,
            offset,
            destPincode: buyerAddress?.pincode || undefined,
            destState: buyerAddress?.state || undefined,
            signal: controller.signal,
            token,
        })
            .then((res) => {
                if (seq !== reqSeqRef.current) return;
                if (!res?.success) {
                    if (!append) setError("Couldn't load sellers.");
                    else setHasMore(false);
                    return;
                }
                setError(null);
                const incoming = res.items || [];
                setItems((prev) => (append ? mergeUniqueSellers(prev, incoming) : incoming));
                setTotal(res.total ?? incoming.length);
                setHasMore(!!res.hasMore);
                const meta = res.brandItem || res.brand_item || res.product;
                if (meta && typeof meta === "object") setFetchedItem(meta);
            })
            .catch((err) => {
                if (seq !== reqSeqRef.current || err?.name === "AbortError") return;
                if (append) setHasMore(false);
                else setError("Couldn't load sellers.");
            })
            .finally(() => {
                if (seq !== reqSeqRef.current) return;
                setLoading(false);
                setIsRefreshing(false);
                setLoadingMore(false);
            });
    }, [brandItemId, sortMode, buyerAddress, token]);
    runQueryRef.current = runQuery;

    // Fresh load on brand item change.
    useEffect(() => {
        setItems([]);
        setTotal(null);
        setError(null);
        setHasMore(true);
        setFetchedItem(null);
        setFilters(EMPTY_FILTERS);
        setSellerQuery("");
        runQuery(0, { append: false, silent: false });
    }, [brandItemId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Leaving the page clears the header's seller search so it never leaks into other routes.
    useEffect(() => () => setSellerQuery(""), [setSellerQuery]);

    // Product info for the panel when the router state doesn't have it (URL / refresh).
    useEffect(() => {
        setDetailItem(null);
        if (!brandItemId) return undefined;
        const hintComplete = !!(brandItemHint?.name && brandItemHint?.brand_name && getProductImages(brandItemHint).length);
        if (hintComplete) return undefined;
        const controller = new AbortController();
        fetchBrandItemInfo(brandItemId, { signal: controller.signal, token })
            .then((res) => { if (res?.success && res.item) setDetailItem(normalizeBrandItem(res.item)); })
            .catch(() => { /* panel keeps what it has; the info button still works */ });
        return () => controller.abort();
    }, [brandItemId, brandItemHint, token]);

    // Silent re-sort/re-fetch (rows stay visible) on tab switch or once the buyer's address resolves.
    const isFirstSortRun = useRef(true);
    useEffect(() => {
        if (isFirstSortRun.current) { isFirstSortRun.current = false; return; }
        runQuery(0, { append: false, silent: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortMode, buyerAddress]);

    useEffect(() => () => {
        abortRef.current?.abort();
        clearTimeout(toastTimerRef.current);
        clearTimeout(reconcileTimerRef.current);
    }, []);

    // Search / filters active -> load every seller in the background instead of on scroll.
    const searchTokens = useMemo(
        () => String(sellerQuery || "").trim().split(/\s+/).map(norm).filter(Boolean),
        [sellerQuery]
    );
    const activeFilterCount = Object.entries(filters).filter(([, v]) => v !== false && v !== "").length;
    const filterActive = searchTokens.length > 0 || activeFilterCount > 0;

    const sentinelRef = useInfiniteScrollSentinel(
        () => !loadingMore && !isRefreshing && hasMore && runQuery(itemsRef.current.length, { append: true }),
        { lookahead: 600, disabled: loading || loadingMore || isRefreshing || !hasMore || filterActive }
    );

    const needMoreForFilter = filterActive && hasMore && !loading && !loadingMore && !isRefreshing && !error
        && items.length > 0 && items.length < MAX_FILTER_LOAD;
    useEffect(() => {
        if (needMoreForFilter) runQueryRef.current?.(itemsRef.current.length, { append: true, limit: FILTER_PAGE_SIZE });
    }, [needMoreForFilter, items.length]);

    // ── REALTIME ────────────────────────────────────────────────────────
    const { socket, connected } = useSocket() || {};

    const silentReload = useCallback(() => {
        const limit = Math.min(Math.max(itemsRef.current.length, PAGE_SIZE), MAX_RELOAD_SIZE);
        runQueryRef.current?.(0, { append: false, silent: true, limit });
    }, []);

    const scheduleReconcile = useCallback(() => {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = setTimeout(silentReload, RECONCILE_DELAY_MS);
    }, [silentReload]);

    useEffect(() => {
        if (!socket) return;
        const onConnect = () => lastTsRef.current.clear(); // a server restart resets timestamps
        const onUpdate = (evt) => {
            const { brandItemId: evtItemId, submissionId, patch, available, ts } = evt || {};
            if (!evtItemId || !submissionId) return;
            const known = itemsRef.current.some((r) => r.submission_id === submissionId);
            const sameProduct =
                String(evtItemId) === String(brandItemId) ||
                (brandItemHint?.id != null && String(evtItemId) === String(brandItemHint.id)) ||
                (detailItem?.id != null && String(evtItemId) === String(detailItem.id));
            if (!known && !sameProduct) return;

            if ((lastTsRef.current.get(submissionId) || 0) > (ts || 0)) return;
            lastTsRef.current.set(submissionId, ts || 0);

            if (known) {
                if (available) {
                    setItems((prev) => prev.map((r) => (r.submission_id === submissionId ? { ...r, ...patch } : r)));
                } else {
                    setItems((prev) => prev.filter((r) => r.submission_id !== submissionId));
                    setTotal((t) => (t == null ? t : Math.max(0, t - 1)));
                }
                scheduleReconcile();
            } else if (available) {
                silentReload();
            }
        };
        socket.on("connect", onConnect);
        socket.on("listing:update", onUpdate);
        return () => {
            socket.off("connect", onConnect);
            socket.off("listing:update", onUpdate);
        };
    }, [socket, brandItemId, brandItemHint?.id, detailItem?.id, scheduleReconcile, silentReload]);

    // Safety net: poll while the socket is down; resync when the tab becomes visible.
    useEffect(() => {
        const onVisible = () => { if (document.visibilityState === "visible") silentReload(); };
        document.addEventListener("visibilitychange", onVisible);
        const poll = !connected ? setInterval(silentReload, 15000) : null;
        return () => {
            document.removeEventListener("visibilitychange", onVisible);
            if (poll) clearInterval(poll);
        };
    }, [connected, silentReload]);

    // ── DERIVED LIST ────────────────────────────────────────────────────
    const { check: checkDeliverable, version: deliverabilityVersion } = useSellerDeliverability(items, buyerAddress, isLoggedIn);

    const hasKnownDestination = !!(buyerAddress?.city && buyerAddress?.state);
    const availableSortOptions = useMemo(
        () => (hasKnownDestination ? SELLER_SORT_OPTIONS : SELLER_SORT_OPTIONS.filter((o) => o.value !== "fastest_delivery")),
        [hasKnownDestination]
    );

    // "Best price" is sorted client-side over the loaded pages. Then a stable
    // split: in-stock sellers on top, out-of-stock at the bottom.
    const sortedItems = useMemo(() => {
        if (!items.length) return items;
        let list = items;
        if (sortMode === "best_price") {
            const withMeta = items.map((s) => ({ s, pricing: bestAchievablePricing(s, includeGst) }));
            withMeta.sort((a, b) => (a.pricing?.pack?.final ?? Infinity) - (b.pricing?.pack?.final ?? Infinity));
            list = withMeta.map((x) => x.s);
        }
        const inStock = [];
        const outOfStock = [];
        list.forEach((s) => (isSellerOutOfStock(s) ? outOfStock : inStock).push(s));
        return outOfStock.length ? [...inStock, ...outOfStock] : list;
    }, [items, sortMode, includeGst]);

    // Search + filters over every loaded seller. Order (sort) is preserved.
    const canCheckDelivery = isLoggedIn && hasKnownDestination;
    const maxMoqNum = Number(filters.maxMoq);
    const maxDaysNum = Number(filters.maxDays);
    const myStateNorm = norm(buyerAddress?.state);
    const filteredItems = useMemo(() => {
        if (!filterActive) return sortedItems;
        return sortedItems.filter((s) => {
            if (!sellerMatchesQuery(s, searchTokens)) return false;
            if (filters.inStock && isSellerOutOfStock(s)) return false;
            if (filters.freight && !s.freight_included) return false;
            if (filters.myState && myStateNorm && norm(s.state) !== myStateNorm) return false;
            if (filters.maxMoq !== "" && maxMoqNum > 0 && moqInSaleUnits(s) > maxMoqNum) return false;
            if (filters.maxDays !== "" && hasKnownDestination) {
                const d = Number(s.total_delivery_days);
                if (!Number.isFinite(d) || s.total_delivery_days == null || d > maxDaysNum) return false;
            }
            if (filters.deliverable && canCheckDelivery && !isOwnSellerRow(s, currentUserId) && checkDeliverable(s)) return false;
            return true;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortedItems, filterActive, searchTokens, filters, myStateNorm, maxMoqNum, maxDaysNum, hasKnownDestination, canCheckDelivery, currentUserId, deliverabilityVersion]);

    // "Fastest" badge must never land on an out-of-stock or non-deliverable seller.
    const fastestSubmissionId = useMemo(() => {
        if (sortMode !== "fastest_delivery" || !hasKnownDestination) return null;
        return filteredItems.find((s) => !isSellerOutOfStock(s) && !checkDeliverable(s))?.submission_id ?? null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortMode, hasKnownDestination, filteredItems, deliverabilityVersion]);

    // "Best price" badge: first in-stock, deliverable seller (only when there is something to compare).
    const bestSubmissionId = useMemo(() => {
        if (sortMode !== "best_price" || filteredItems.length < 2) return null;
        return filteredItems.find((s) => !isSellerOutOfStock(s) && !checkDeliverable(s))?.submission_id ?? null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sortMode, filteredItems, deliverabilityVersion]);

    const firstOutOfStockId = useMemo(
        () => filteredItems.find(isSellerOutOfStock)?.submission_id ?? null,
        [filteredItems]
    );

    // ── PRODUCT (what is selected) ──────────────────────────────────────
    const product = useMemo(() => {
        const merged = mergeDefined(fetchedItem, detailItem, brandItemHint);
        return { ...merged, id: brandItemHint?.id || detailItem?.id || fetchedItem?.id || brandItemId };
    }, [fetchedItem, detailItem, brandItemHint, brandItemId]);
    const packaging = useMemo(() => {
        const first = items[0];
        return packagingLabel(
            product.lowest_price_pack_size ?? first?.pack_size,
            product.lowest_price_master_pack_size ?? first?.units_per_master_pack,
            product.lowest_price_unit ?? first?.unit
        );
    }, [product, items]);
    const resolvingProduct = loading && !product.name;

    // ── LOGIN ───────────────────────────────────────────────────────────
    const requireLogin = useCallback(
        (message) => setLoginPrompt({
            message: message || (needsOnboarding
                ? "Finish setting up your account to view seller pricing and place orders."
                : "You need to login to view seller pricing and place an order."),
        }),
        [needsOnboarding]
    );
    // Send the FULL current URL so AuthPage can bring the person back here.
    const confirmLogin = useCallback(() => {
        setLoginPrompt(null);
        navigate("/login", {
            state: { from: `${location.pathname}${location.search}${location.hash || ""}` },
        });
    }, [navigate, location.pathname, location.search, location.hash]);
    const cancelLogin = useCallback(() => setLoginPrompt(null), []);

    // ── BUY ─────────────────────────────────────────────────────────────
    // intent (optional) = { quantity, basis } to pre-fill checkout; the slider/row start a purchase without one.
    const handleBuySeller = (seller, intent = null) => {
        if (!effectiveLoggedIn) { setSlideTick((t) => t + 1); requireLogin(); return; }
        if (!token) { setSlideTick((t) => t + 1); requireLogin("You need to login to place an order with this seller."); return; }
        setBuySeller({ seller, intent });
    };

    const closeBuyModal = () => {
        setBuySeller(null);
        setSlideTick((t) => t + 1); // slider snaps back to the start
    };

    const buyerSellerPayload = buySeller ? toBuyerSellerPayload(buySeller.seller) : null;

    // ── OWN LISTING ─────────────────────────────────────────────────────
    const patchOwnListing = useCallback((submissionId, patch) => {
        setItems((prev) => prev.map((row) => (row.submission_id === submissionId ? { ...row, ...patch } : row)));
    }, []);

    // Saves the price, the staged promotion plan, or both, then always re-syncs from the server.
    const handleOwnPriceSave = async (submissionId, { basePrice, priceBasis, finalInclusive, priceChanged, promotionServices }) => {
        setSavingOwnPriceId(submissionId);
        let priceOk = null;
        let promoOk = null;
        let failMsg = null;

        if (priceChanged) {
            patchOwnListing(submissionId, { price: finalInclusive });
            const payload = { basePrice: String(basePrice), priceBasis, gstInclusive: false };
            let res = null;
            try { res = await updateSellerProductSubmission(token, submissionId, payload); } catch { res = null; }
            priceOk = !!res?.success;
            if (!priceOk) failMsg = res?.message || "Couldn't update the price. Try again.";
        }

        if (promotionServices) {
            const r = await savePromotionPlan(token, submissionId, promotionServices);
            promoOk = r.ok;
            if (r.ok) patchOwnListing(submissionId, r.patch);
            else failMsg = failMsg || r.message || "Couldn't update the promotion. Try again.";
        }

        setSavingOwnPriceId(null);
        const message = saveResultMessage({ priceOk, promoOk, failMsg });
        if (message) showToast(message);
        silentReload();
    };

    // Hide "Sell this product" if you already sell it.
    const alreadySelling = brandItemHint?.has_own_listing === true || items.some((s) => isOwnSellerRow(s, currentUserId));
    const showFullSkeleton = loading && items.length === 0;
    const canSell = !alreadySelling && !showFullSkeleton;
    const sellClick = () => (effectiveLoggedIn ? setSellOpen(true) : requireLogin("Login to list your own offer for this product."));

    const sellerTotal = total ?? items.length;
    const countLabel = showFullSkeleton
        ? "Finding sellers…"
        : filterActive
            ? `${filteredItems.length} of ${sellerTotal} seller${sellerTotal === 1 ? "" : "s"}`
            : total != null
                ? `${total} seller${total === 1 ? "" : "s"} listing this`
                : "Sellers";
    const loadingAll = filterActive && hasMore && !error && items.length < MAX_FILTER_LOAD;
    const cappedAll = filterActive && hasMore && items.length >= MAX_FILTER_LOAD;
    const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
    const clearAllFilters = () => { setFilters(EMPTY_FILTERS); setSellerQuery(""); };
    const unitWord = items[0] ? priceUnitLabel(items[0].units_per_master_pack) : "pack";

    const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate("/home"));

    return (
        <div className="bg-[#F6F7F8]">
            <div className="mx-auto w-full max-w-[1680px] px-3 pb-24 pt-3 sm:px-5 lg:px-8 lg:pb-14">
                <nav className="flex items-center gap-2 text-[13px]" style={{ color: C.muted }}>
                    <button type="button" onClick={goBack} className="inline-flex items-center gap-1 font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006F83]" style={{ color: C.ink }}>
                        <ArrowLeft className="h-4 w-4" strokeWidth={2.4} /> Back
                    </button>
                    {product.category_name && !isHiddenLabel(product.category_name) && (
                        <><span aria-hidden>/</span><span className="truncate">{product.category_name}</span></>
                    )}
                </nav>

                <div className="mt-3 grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
                    <ProductPanel
                        product={product}
                        packaging={packaging}
                        resolving={resolvingProduct}
                        sellerCount={total}
                        canSell={canSell}
                        onSell={sellClick}
                        onInfo={() => setInfoOpen(true)}
                        onImageOpen={(imgs) => imgs.length && setLightboxImages(imgs)}
                    />

                    <section aria-label="Sellers" className="min-w-0 rounded-2xl border bg-white" style={{ borderColor: C.hair }}>
                        {/* Sticky toolbar under the global Header. Search lives in the Header. */}
                        <div className="sticky z-20 rounded-t-2xl border-b bg-white/95 px-3.5 py-3 backdrop-blur sm:px-4" style={{ top: BELOW_HEADER, borderColor: C.hair }}>
                            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                                <h2 className="min-w-0 truncate text-[16px] font-extrabold" style={{ color: C.ink }}>{countLabel}</h2>
                                {items.length > 1 && (
                                    <div className="flex max-w-full items-center gap-2">
                                        <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                            <SellerSortToggle value={sortMode} onChange={setSortMode} options={availableSortOptions} />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setFiltersOpen((v) => !v)}
                                            aria-expanded={filtersOpen}
                                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border bg-white px-3 text-[12px] font-bold transition hover:bg-black/[0.03] active:scale-[0.98]"
                                            style={{ borderColor: filtersOpen || activeFilterCount ? C.ink : C.hair, color: C.ink }}
                                        >
                                            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2.4} />
                                            Filters
                                            {activeFilterCount > 0 && <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-black px-1 text-[10px] font-extrabold text-white">{activeFilterCount}</span>}
                                        </button>
                                    </div>
                                )}
                            </div>

                            <AnimatePresence initial={false}>
                                {filtersOpen && items.length > 1 && (
                                    <motion.div key="filters" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: EASE }} className="overflow-hidden">
                                        <div className="mt-3 flex flex-wrap items-end gap-x-3 gap-y-3">
                                            <div className="flex flex-wrap gap-1.5">
                                                <FilterChip active={filters.inStock} onClick={() => setFilter("inStock", !filters.inStock)}>In stock</FilterChip>
                                                <FilterChip active={filters.freight} onClick={() => setFilter("freight", !filters.freight)}>Freight included</FilterChip>
                                                <FilterChip active={filters.deliverable} disabled={!canCheckDelivery} title={canCheckDelivery ? undefined : "Log in and set Deliver to"} onClick={() => setFilter("deliverable", !filters.deliverable)}>Delivers to me</FilterChip>
                                                <FilterChip active={filters.myState} disabled={!myStateNorm} title={myStateNorm ? undefined : "Set Deliver to first"} onClick={() => setFilter("myState", !filters.myState)}>In my state</FilterChip>
                                            </div>
                                            <label className="flex flex-col gap-1">
                                                <span className="text-[12px] font-semibold" style={{ color: C.muted }}>MOQ up to ({unitWord}s)</span>
                                                <input
                                                    type="number" inputMode="numeric" min="1" value={filters.maxMoq} placeholder="Any"
                                                    onChange={(e) => setFilter("maxMoq", e.target.value === "" ? "" : String(Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                                                    className="h-9 w-28 rounded-lg border bg-white px-2.5 text-[13px] font-semibold outline-none focus:border-black" style={{ borderColor: C.hair, color: C.ink }}
                                                />
                                            </label>
                                            <label className="flex flex-col gap-1">
                                                <span className="text-[12px] font-semibold" style={{ color: C.muted }}>Delivery within</span>
                                                <select
                                                    value={filters.maxDays} disabled={!hasKnownDestination} onChange={(e) => setFilter("maxDays", e.target.value)}
                                                    className="h-9 w-32 rounded-lg border bg-white px-2 text-[13px] font-semibold outline-none focus:border-black disabled:opacity-50" style={{ borderColor: C.hair, color: C.ink }}
                                                >
                                                    <option value="">{hasKnownDestination ? "Any time" : "Set Deliver to"}</option>
                                                    {DELIVERY_DAY_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
                                                </select>
                                            </label>
                                            {filterActive && <button type="button" onClick={clearAllFilters} className="pb-2 text-[12.5px] font-bold hover:underline" style={{ color: C.buy }}>Clear all</button>}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>

                            {searchTokens.length > 0 && <p className="mt-2 text-[12px] font-semibold" style={{ color: C.muted }}>Searching sellers for “{String(sellerQuery).trim()}”</p>}
                            {loadingAll && (
                                <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: C.muted }}>
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Checking all sellers… {items.length}{total != null ? ` of ${total}` : ""}
                                </p>
                            )}
                            {cappedAll && <p className="mt-1.5 text-[12px] font-semibold" style={{ color: C.buy }}>Results cover the first {MAX_FILTER_LOAD} sellers. Narrow the search to see others.</p>}
                        </div>

                        <SellerTableHeader />

                        <div style={{ opacity: isRefreshing ? 0.7 : 1, transition: "opacity 0.15s ease" }}>
                            {showFullSkeleton ? (
                                Array.from({ length: 5 }).map((_, i) => <RowSkeleton key={i} />)
                            ) : error && items.length === 0 ? (
                                <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                                    <p className="text-[13px] font-semibold" style={{ color: C.muted }}>{error}</p>
                                    <button type="button" onClick={() => { setError(null); runQuery(0, { append: false, silent: false }); }} className="rounded-lg px-4 py-2 text-[13px] font-bold text-white active:scale-[0.98]" style={{ background: C.ink }}>Try again</button>
                                </div>
                            ) : sortedItems.length > 0 && filteredItems.length === 0 ? (
                                loadingAll ? (
                                    <div className="flex items-center justify-center gap-2 px-6 py-14 text-[13px] font-semibold" style={{ color: C.muted }}>
                                        <Loader2 className="h-4 w-4 animate-spin" /> Checking all sellers…
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                                        <SearchX className="h-6 w-6" style={{ color: C.muted }} />
                                        <p className="text-[14px] font-bold" style={{ color: C.ink }}>No sellers match</p>
                                        <p className="max-w-[280px] text-[12.5px] leading-snug" style={{ color: C.muted }}>Try a different name or city, or remove a filter.</p>
                                        <button type="button" onClick={clearAllFilters} className="mt-1 rounded-lg px-4 py-2 text-[13px] font-bold text-white active:scale-[0.98]" style={{ background: C.ink }}>Clear all</button>
                                    </div>
                                )
                            ) : sortedItems.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                                    <Store className="h-6 w-6" style={{ color: C.muted }} />
                                    <p className="text-[14px] font-bold" style={{ color: C.ink }}>No one sells this yet</p>
                                    <p className="max-w-[280px] text-[12.5px] leading-snug" style={{ color: C.muted }}>List it and buyers will find you here.</p>
                                    {canSell && <button type="button" onClick={sellClick} className="mt-1 rounded-lg px-4 py-2 text-[13px] font-bold text-white" style={{ background: C.sell }}>Sell this product</button>}
                                </div>
                            ) : (
                                <>
                                    {filteredItems.map((s) => {
                                        const isOwn = isOwnSellerRow(s, currentUserId);
                                        const outOfStock = isSellerOutOfStock(s);
                                        // Seller doesn't ship to the buyer's selected address -> no buy action.
                                        const notDeliverable = !isOwn && !outOfStock && isLoggedIn ? checkDeliverable(s) : null;
                                        return (
                                            <SellerRow
                                                key={s.submission_id}
                                                s={s}
                                                sortMode={sortMode}
                                                includeGst={includeGst}
                                                isFastest={fastestSubmissionId != null && s.submission_id === fastestSubmissionId}
                                                isBest={bestSubmissionId != null && s.submission_id === bestSubmissionId}
                                                isOwn={isOwn}
                                                isLoggedIn={isLoggedIn}
                                                notDeliverable={notDeliverable}
                                                buyerAddress={buyerAddress}
                                                showOutOfStockLabel={s.submission_id === firstOutOfStockId}
                                                token={token}
                                                savingOwn={savingOwnPriceId === s.submission_id}
                                                slideTick={slideTick}
                                                onBuy={() => handleBuySeller(s)}
                                                onToast={(message) => showToast(message, 2200)}
                                                onRequireLogin={() => requireLogin("Login to view real seller pricing.")}
                                                onOwnApply={(payload) => handleOwnPriceSave(s.submission_id, payload)}
                                                onEditOwn={setEditingSubmissionId}
                                            />
                                        );
                                    })}
                                    {loadingMore && <RowSkeleton />}
                                </>
                            )}
                            {hasMore && !loading && !filterActive && <div ref={sentinelRef} className="h-1" />}
                        </div>
                    </section>
                </div>
            </div>

            {infoOpen && (
                <BrandItemDetailModal
                    brandItemId={product.id || brandItemId}
                    onClose={() => setInfoOpen(false)}
                    onViewSellers={() => setInfoOpen(false)}
                />
            )}

            <AnimatePresence>
                {loginPrompt && (
                    <LoginPromptModal open message={loginPrompt.message} onConfirm={confirmLogin} onCancel={cancelLogin} />
                )}
                {sellOpen && (
                    <SellThisItemModal brand={product} onClose={() => setSellOpen(false)} />
                )}
                {buySeller && buyerSellerPayload && (
                    <BuyNowModal
                        seller={buyerSellerPayload}
                        product={{
                            id: product.id,
                            name: product.name,
                            brand_name: product.brand_name,
                            brand_image: product.brand_image,
                            image: product.image,
                            model_no: product.model_no,
                            category_name: product.category_name,
                            subcategory_name: product.subcategory_name,
                        }}
                        onClose={closeBuyModal}
                        resumeIntent={buySeller.intent ? {
                            source: "buynow",
                            offerId: buySeller.seller.submission_id,
                            quantity: buySeller.intent.quantity,
                            basis: buySeller.intent.basis,
                            orderMode: "standard",
                            notes: "",
                            addressId: null,
                        } : undefined}
                    />
                )}
            </AnimatePresence>

            {editingSubmissionId && createPortal(
                <EditListingModal
                    token={token}
                    submissionId={editingSubmissionId}
                    focusSection={null}
                    onClose={() => setEditingSubmissionId(null)}
                    onSaved={() => {
                        setEditingSubmissionId(null);
                        silentReload();
                    }}
                />,
                document.body
            )}

            {lightboxImages && lightboxImages.length > 0 && (
                <ImageLightbox images={lightboxImages} alt="" onClose={() => setLightboxImages(null)} />
            )}

            <div className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom,0px))] z-[80] flex justify-center px-4 md:bottom-6">
                <AnimatePresence>
                    {toast && (
                        <motion.div
                            role="status"
                            initial={{ opacity: 0, y: 10, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.96 }}
                            transition={{ duration: 0.18, ease: EASE }}
                            className="pointer-events-auto flex items-center rounded-full bg-black px-3.5 py-2 text-[12px] font-bold text-white shadow-lg"
                        >
                            <span className="whitespace-nowrap">{toast.message}</span>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}