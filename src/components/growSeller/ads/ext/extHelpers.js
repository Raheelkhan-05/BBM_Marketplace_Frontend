// extHelpers.js — shared helpers for the "Grow beyond BBM" screens (seller side).
import { money } from "../adsHelpers.js";
export { money };

const TZ = "Asia/Kolkata";
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, day: "numeric", month: "short" });
export const fmtDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : "");
export const nf = (n) => (Number(n) || 0).toLocaleString("en-IN");
export const rangeText = (r) => (Array.isArray(r) && r.length === 2 ? `${nf(r[0])} to ${nf(r[1])}` : "");
export const qtyText = (n, label) => `${n} ${label}${Number(n) === 1 ? "" : "s"}`;
export const qtyTitle = (label) => (label === "day" ? "How long should it run?" : `How many ${label}s?`);
export const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
export const labelOf = (list, key) => (list || []).find(([k]) => k === key)?.[1] || key;

export const EXT_GROUPS = [
    { key: "paid", title: "Paid ads", help: "We run Meta and Google ads for you. You only pick a package and who should see it." },
    { key: "owned", title: "BBM channels and your own customers", help: "Newsletter, web push, WhatsApp and email. Low cost, good return." },
    { key: "discover", title: "Be found more easily", help: "Get better results when buyers search online." },
    { key: "creative", title: "Ad designs and videos", help: "Good pictures bring better results. Every paid package already includes designs." },
];

/* ---------------- order status (seller wording) ---------------- */
export const STATUS = {
    paid: { label: "Paid", tone: "info" },
    contacted: { label: "We are in touch", tone: "info" },
    brief_confirmed: { label: "Brief confirmed", tone: "info" },
    creative_in_progress: { label: "Making your creative", tone: "info" },
    awaiting_approval: { label: "Needs your approval", tone: "warn" },
    compliance_check: { label: "Final check", tone: "info" },
    campaign_setup: { label: "Setting up", tone: "info" },
    live: { label: "Live now", tone: "good" },
    completed: { label: "Ended", tone: "mute" },
    report_sent: { label: "Report ready", tone: "good" },
    closed: { label: "Closed", tone: "mute" },
    on_hold: { label: "On hold", tone: "warn" },
    cancelled: { label: "Cancelled", tone: "bad" },
};

export const STEPS = [
    { key: "paid", label: "Order placed", covers: ["paid"] },
    { key: "contact", label: "We contact you", covers: ["contacted", "brief_confirmed"] },
    { key: "creative", label: "We make your ad", covers: ["creative_in_progress"] },
    { key: "approval", label: "You approve it", covers: ["awaiting_approval"] },
    { key: "setup", label: "Check and set up", covers: ["compliance_check", "campaign_setup"] },
    { key: "live", label: "Your ad runs", covers: ["live"] },
    { key: "report", label: "Results report", covers: ["completed", "report_sent", "closed"] },
];

export function stepIndex(order) {
    const s = order.status === "on_hold" ? order.held_from || "paid" : order.status;
    const i = STEPS.findIndex((x) => x.covers.includes(s));
    return i < 0 ? 0 : i;
}
export function stepState(order, i) {
    if (["report_sent", "closed"].includes(order.status)) return "done";
    const cur = stepIndex(order);
    if (i < cur) return "done";
    if (i === cur) return order.status === "on_hold" ? "hold" : "on";
    return "";
}
export function stepTime(events, step) {
    const hit = (events || []).find((e) => (step.key === "paid" ? e.kind === "paid" : e.kind === "status" && step.covers.includes(e.to_status)));
    return hit?.at || null;
}

export const EXT_REASON = {
    CAPACITY_FULL: "Our team is fully booked right now. Please try again later.",
    SERVICE_UNAVAILABLE: "This service isn't available right now.",
    INVALID_QTY: "That duration isn't allowed for this package.",
};

/* ---------------- catalog helpers ---------------- */
export const firstOption = (service) => service.options.find((o) => o.badge) || service.options[0];
export const fromTotal = (o) => Number(o.serviceFee) + Number(o.unitBudget) * Number(o.defaultQty);

/* ---------------- wallet round trip (own draft, own return URL) ---------------- */
export const RETURN_AFTER_EXT_TOPUP = "/sell/ads?resume=ext";
export const extTopUpPath = (shortfall) =>
    `/sell/wallet?amount=${Math.max(1, Math.ceil(Number(shortfall) || 0))}&returnTo=${encodeURIComponent(RETURN_AFTER_EXT_TOPUP)}`;

const DRAFT_KEY = "bbm_ext_draft_v1";
const DRAFT_TTL = 2 * 3600 * 1000;
function parseDraft(raw) {
    try {
        const d = JSON.parse(raw || "null");
        if (!d || !d.serviceKey || !d.optionId || Date.now() - Number(d.ts) > DRAFT_TTL) return null;
        return d;
    } catch { return null; }
}
export function readExtDraft() {
    let raw = null;
    try { raw = sessionStorage.getItem(DRAFT_KEY); } catch { /* ignore */ }
    const a = parseDraft(raw);
    if (a) return a;
    try { return parseDraft(localStorage.getItem(DRAFT_KEY)); } catch { return null; }
}
export function writeExtDraft(d) {
    const s = JSON.stringify({ ...d, ts: Date.now() });
    try { sessionStorage.setItem(DRAFT_KEY, s); } catch { /* private mode */ }
    try { localStorage.setItem(DRAFT_KEY, s); } catch { /* private mode */ }
}
export function clearExtDraft() {
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

/* ---------------- brief ---------------- */
export const STATES = [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
    "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha",
    "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
    "Delhi", "Jammu and Kashmir", "Ladakh", "Chandigarh", "Puducherry",
];

export const emptyTargeting = () => ({
    location: "city", states: [], buyerTypes: [], businessSize: "small", languages: [], gender: "all", ageMin: 25, ageMax: 55, categories: [],
});
export const emptyBrief = (contact = "") => ({
    target: "shop", submissionId: "", productName: "", productImageOk: true, offer: "", contact, notes: "", images: [], targeting: emptyTargeting(),
});

// "shop" | "product" | null (null = the service does not promote a shop or product)
export function effectiveTarget(service, brief) {
    if (service.needs === "shop") return "shop";
    if (service.needs === "product") return "product";
    if (service.needs === "shop_or_product") return brief.target === "product" ? "product" : "shop";
    return null;
}

// First thing missing, in plain words. null = the brief is ready.
export function briefIssue(service, b) {
    const target = effectiveTarget(service, b);
    if (target === "product") {
        if (!b.submissionId) return "Choose the product to promote.";
        if (!b.productImageOk) return "This product has no picture. Choose another product.";
    }
    if (service.needs !== "none") {
        if (clean(b.offer).length < 5) return "Write your offer in one short line.";
    } else if (clean(b.notes).length < 5) {
        return "Tell us in a few words what you need.";
    }
    if (service.hasTargeting) {
        const t = b.targeting;
        if (t.location === "selected_states" && !t.states.length) return "Choose at least one state.";
        if (!t.buyerTypes.length) return "Choose at least one type of buyer.";
        if (!t.languages.length) return "Choose at least one language.";
        if (Number(t.ageMin) > Number(t.ageMax)) return "The youngest age can't be above the oldest age.";
    }
    const phone = String(b.contact || "").replace(/[^\d+()\- ]/g, "").trim();
    if (!/^[\d+()\- ]{8,20}$/.test(phone)) return "Enter a phone number where our team can reach you.";
    return null;
}

export function toBriefInput(service, b) {
    const out = { contact: b.contact, notes: b.notes, images: b.images };
    const target = effectiveTarget(service, b);
    if (target) out.target = target;
    if (target === "product") out.submissionId = b.submissionId;
    if (service.needs !== "none") out.offer = b.offer;
    if (service.hasTargeting) out.targeting = { ...b.targeting };
    return out;
}