// placementCopy.js: ALL seller-facing wording for the placements, in plain simple English.
// Change a sentence here and it changes everywhere (cards, header, preview, map).

export const lanesOf = (p) => Math.max(1, Number(p?.lanes) || 1);

// "deal" = limited paid seats in the top shelf. "featured" = open, bid-ordered sponsored cards.
export function productMode(p) {
    if (p?.kind !== "product") return null;
    const id = `${p.key || ""} ${p.name || ""}`.toLowerCase();
    return id.includes("deal") ? "deal" : "featured";
}

// hero | duo | strip | deal | shelf
export function kindOf(p) {
    if (p?.key === "home_hero") return "hero";
    if (p?.key === "home_duo") return "duo";
    if (p?.key === "home_strip") return "strip";
    const m = productMode(p);
    if (m === "deal") return "deal";
    if (m === "featured") return "shelf";
    return "hero";
}

export const GROUPS = [
    {
        key: "banner",
        title: "Digital marketing: banners",
        help: "Show your own picture (banner) on the Home page. Buyers tap it to open your shop or one of your products.",
    },
    {
        key: "product",
        title: "Product promotion",
        help: "Show one of your products to buyers. They can tap it and place an order.",
    },
];

export const groupOf = (p) => (p?.kind === "product" ? "product" : "banner");

const ORDER = { hero: 0, duo: 1, strip: 2, deal: 3, shelf: 4 };
export const orderOf = (p) => ORDER[kindOf(p)] ?? 9;

export function plainCopy(p) {
    const hi = kindOf(p);
    const n = lanesOf(p);
    const k = Math.max(n, 3);
    switch (hi) {
        case "hero":
            return {
                hi, kind: "Banner", name: "Top Banner", badge: "Seen first", exclusive: false,
                tagline: "A big banner at the very top of the Home page. Every buyer sees it first.",
                title: "Top of the Home page",
                where: "Very top of the Home page, above all products.",
                share: `Up to ${k} shops take turns. One banner is shown at a time.`,
                shareShort: `Up to ${k} shops take turns`,
            };
        case "duo":
            return {
                hi, kind: "Banner", name: "Two Banners Together", badge: null, exclusive: false,
                tagline: "Your banner in the middle of the page, side by side with one more shop.",
                title: "Middle of the Home page",
                where: "In the middle of the Home page, after the first few products.",
                share: "2 banners in one row. You get 1 of the 2.",
                shareShort: "2 shops in one row",
            };
        case "strip":
            return {
                hi, kind: "Banner", name: "Three Small Banners", badge: null, exclusive: false,
                tagline: "A small square banner in a row of three. Easy way to get your shop seen.",
                title: "Lower on the Home page",
                where: "Lower on the Home page, after more products.",
                share: "3 small square banners in one row. You get 1 of the 3.",
                shareShort: "3 shops in one row",
            };
        case "deal":
            return {
                hi, kind: "Product", name: "Deal of the Day", badge: "Top shelf", exclusive: false,
                tagline: "Put one product on the top shelf. It gets an orange border and a “Deal of the Day” tag.",
                title: "Top shelf of the Home page",
                where: "Top shelf of the Home page, where most buyers look first.",
                share: `Only ${n} seat${n > 1 ? "s" : ""} for sellers. Once they are full, no one else can book that hour.`,
                shareShort: `Only ${n} seat${n > 1 ? "s" : ""}`,
            };
        default:
            return {
                hi, kind: "Product", name: "Sponsored Products", badge: null, exclusive: false,
                tagline: "Your product comes first in the Featured list, with a “Sponsored” tag.",
                title: "Featured list",
                where: "The Featured list on the Home page. Sponsored products come first.",
                share: p?.biddable
                    ? "Any seller can join. The seller who adds more money per hour is shown first."
                    : "Any seller can join.",
                shareShort: p?.biddable ? "Open to all · more money = shown first" : "Open to all sellers",
            };
    }
}

// Same shape the old helpers returned, so other files keep working.
export function placementLabel(p) {
    const c = plainCopy(p);
    return { kind: c.kind, name: c.name, count: c.shareShort, exclusive: c.exclusive };
}
export function placementPosition(p) {
    const c = plainCopy(p);
    return { title: c.title, where: c.where };
}

// 24 -> "1 day", 48 -> "2 days", 6 -> "6 hours"
export function durText(h) {
    const n = Number(h) || 0;
    if (n >= 24 && n % 24 === 0) { const d = n / 24; return `${d} day${d === 1 ? "" : "s"}`; }
    return `${n} hour${n === 1 ? "" : "s"}`;
}

const SHAPE_WORD = { wide: "Wide (16:9)", landscape: "4:3", square: "Square (1:1)", portrait: "Tall (3:4)" };
export const pictureSize = (p) => (p?.aspectKeys || []).map((k) => SHAPE_WORD[k] || k).join(" + ");