// src/components/save/SaveRfqSummary.jsx
// Top block of /buy: a compact, inline "What do you want to buy?" form, so a buyer can ask for prices
// without opening the 4-step wizard. Same backend and rules as SavePostWizard:
// createRfq + validateRfqForm + toPayload, one quantity (packSize "1"), recurringQuantity = quantity.
//
// Rows (kept tight so the whole card stays about the height of the old tiles + buttons):
//   1. Product name ............................. [photo]
//   2. Specifications (optional) ................ [Similar OK]
//   3. [Unit]  [Total quantity]
//   4. How often:  One-time | Weekly | Monthly ...           (scrolls sideways)
//   5. Quotes from: My city | My state | Anywhere in India | Choose places
//      (city and state come from the Deliver to address; "Choose places" opens the location picker)
//   6. Deliver to: the same address picker as the Home header (AddressBook compact, via DeliverToBar)
//   7. [ Get prices ]
//
// Payment is always "advance" and is not shown. The delivery fields always follow the address picked in
// the Deliver to picker (BuyerAddressContext), so there is one way to set the address across the app.
//   then a slim line: counts (waiting / received) · Add many at once · Browse

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Send, Upload, ArrowRight, ImagePlus, Loader2, Check, X, Search, Hourglass, Inbox, ChevronRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { useBuyerAddress } from "../../context/BuyerAddressContext.jsx";
import useRfqLive from "../../hooks/useRfqLive.js";
import RfqBulkUploadModal from "../rfq/RfqBulkUploadModal.jsx";
import { fetchRfqList, createRfq } from "../../utils/rfqApi.js";
import { uploadSellerFile } from "../../utils/api.js";
import { fetchGeoCountries } from "../../utils/sellerListingApi.js";
import DeliverToBar from "../shipping/DeliverToBar.jsx";
import DispatchingLocationsPicker from "../seller/listingForm/DispatchingLocationsPicker.jsx";
import {
    EMPTY_RFQ_FORM, validateRfqForm, toPayload, RFQ_UNITS, PAYMENT_OPTIONS, FREQ_OPTIONS,
} from "../../utils/rfqUtils.js";
import { MENU_ROUTES } from "../menuItems.js";

const MAX_IMAGES = 5;
const ov = (o) => (o && typeof o === "object" ? o.value : o);
const ol = (o) => (o && typeof o === "object" ? o.label ?? o.value : o);
const quoteCountOf = (item) =>
    Number(item.quotesCount ?? item.quoteCount ?? (Array.isArray(item.quotes) ? item.quotes.length : 0)) || 0;

// Payment is always advance (not asked). Uses the option whose value is "advance" in PAYMENT_OPTIONS.
const ADVANCE = (() => {
    const hit = (PAYMENT_OPTIONS || []).map(ov).find((v) => /advance/i.test(String(v)));
    return hit || "advance";
})();

// Same normalisation as SavePostWizard: one quantity, pack size 1, regular quantity = total quantity,
// payment always advance.
const normalizeForm = (f) => {
    const out = { ...f, packSize: "1", paymentTerms: ADVANCE, creditDays: "" };
    if (out.consumptionType === "regular") out.recurringQuantity = out.quantity;
    else { out.consumptionType = "one_time"; out.recurringFrequency = ""; out.recurringQuantity = ""; }
    return out;
};

const str = (v) => (v == null ? "" : String(v).trim());
const readAddress = (a) => {
    if (!a || typeof a !== "object") return null;
    const pincode = str(a.pincode ?? a.pinCode ?? a.postalCode ?? a.zip).replace(/\D/g, "").slice(0, 6);
    const city = str(a.city ?? a.district ?? a.town);
    const state = str(a.state);
    const line = [a.address_line1 ?? a.addressLine1 ?? a.line1 ?? a.address, a.address_line2 ?? a.addressLine2 ?? a.line2]
        .map(str).filter(Boolean).join(", ");
    return pincode || city || state ? { pincode, city, state, line } : null;
};

// supplierLocations uses DispatchingLocationsPicker's own value shape:
//   { country, mode: "exclude" | "include", excludedStates, citiesByState, includedStates, includedCitiesByState }
// "Include" mode with one state = only that state. Adding includedCitiesByState[state] = [city] narrows it to
// that city (no entry = every city in the state). So "My city" / "My state" open in the picker exactly as chosen.
const onlyIn = (country, state, city) => ({
    country: country || { name: "India" },
    mode: "include",
    excludedStates: [],
    citiesByState: {},
    includedStates: [state],
    includedCitiesByState: city ? { [state]: [city] } : {},
});
const emptyLocations = () => {
    const v = EMPTY_RFQ_FORM.supplierLocations;
    return v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v;
};

const DELIVERY_KEYS = ["deliveryPincode", "deliveryCity", "deliveryState"];
const ORDER = ["productName", "unit", "quantity", "recurringFrequency", "supplierLocations", ...DELIVERY_KEYS];
const EMPTY = () => ({ ...EMPTY_RFQ_FORM, packSize: "1", consumptionType: "one_time", paymentTerms: ADVANCE, supplierScope: "any", supplierLocations: emptyLocations() });

const CSS = `
.sv .qf{margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:20px;background:#fff;box-shadow:0 10px 26px -20px rgba(8,34,43,.45)}
.sv .qf-r{display:flex;gap:8px;align-items:stretch;min-width:0}
.sv .qf-r + .qf-r,.sv .qf-r + .qf-s,.sv .qf-s + .qf-r,.sv .qf-s + .qf-s{margin-top:8px}
.sv .qf-i{flex:1;min-width:0;height:42px;padding:0 12px;border:1.5px solid var(--line);border-radius:12px;background:#F7FAFB;font:600 .92rem var(--f);color:inherit;outline:none;transition:border-color .15s,background .15s}
.sv .qf-i::placeholder{color:var(--mute);font-weight:500}
.sv .qf-i:focus{border-color:var(--bl);background:#fff}
.sv .qf-i[aria-invalid="true"]{border-color:#D93025;background:#FFF5F4}
.sv select.qf-i{appearance:none;padding-right:26px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 15px) 18px,calc(100% - 10px) 18px;background-size:5px 5px;background-repeat:no-repeat}
.sv .qf-unit{flex:0 0 38%}
.sv .qf-ph{position:relative;flex:none;width:42px;height:42px;display:grid;place-items:center;border:1.5px dashed var(--line);border-radius:12px;background:#F7FAFB;background-size:cover;background-position:center;color:var(--mute);cursor:pointer}
.sv .qf-ph:focus-within{outline:3px solid color-mix(in srgb,var(--bl) 45%,transparent)}
.sv .qf-ph.has{border-style:solid}
.sv .qf-ph em{position:absolute;right:-6px;top:-6px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:var(--bl,#1E78D6);color:#fff;font:800 10px/18px var(--f);font-style:normal;text-align:center}
.sv .qf-phx{position:absolute;left:-6px;top:-6px;width:18px;height:18px;display:grid;place-items:center;border:0;border-radius:50%;background:#141B22;color:#fff;cursor:pointer}
.sv .qf-eq{flex:none;display:flex;align-items:center;gap:6px;height:42px;padding:0 10px;border:1.5px solid var(--line);border-radius:12px;background:#F7FAFB;font:700 .8rem var(--f);color:inherit;white-space:nowrap;cursor:pointer}
.sv .qf-eq i{width:18px;height:18px;display:grid;place-items:center;border:1.5px solid var(--mute);border-radius:5px;color:#fff}
.sv .qf-eq[aria-checked="true"]{border-color:var(--gr,#22A06B);background:color-mix(in srgb,var(--gr,#22A06B) 10%,#fff)}
.sv .qf-eq[aria-checked="true"] i{border-color:var(--gr,#22A06B);background:var(--gr,#22A06B)}
.sv .qf-s{display:flex;align-items:center;gap:6px;min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.sv .qf-s::-webkit-scrollbar{display:none}
.sv .qf-s > span{flex:none;color:var(--mute);font:700 .78rem var(--f);margin-right:2px}
.sv .qf-c{flex:none;height:32px;padding:0 11px;border:1.5px solid var(--line);border-radius:999px;background:#fff;font:700 .8rem var(--f);color:inherit;white-space:nowrap;cursor:pointer}
.sv .qf-c[aria-pressed="true"]{border-color:var(--bl,#1E78D6);background:var(--bl,#1E78D6);color:#fff}
.sv .qf-s.bad .qf-c{border-color:#F2B8B5}
.sv .qf-loc{margin-top:8px;padding:8px;border:1.5px solid var(--line);border-radius:12px;background:#F7FAFB}
.sv .qf-loc.bad{border-color:#D93025;background:#FFF5F4}
.sv .qf-dt{display:flex;align-items:center;gap:8px;min-width:0;margin-top:5px;margin-left:-3px;border-radius:12px;background:#F7FAFB}
.sv .qf-dt.bad{border-color:#D93025;background:#FFF5F4}
.sv .qf-dt > span{flex:none;color:var(--mute);font:700 .78rem var(--f)}
.sv .qf-dt > div{min-width:0;flex:1}
.sv .qf-go{width:100%;height:46px;margin-top:10px;display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:14px;background:linear-gradient(135deg,#FFD60A,#FFB703);color:#06161C;font:800 .98rem var(--f);cursor:pointer;box-shadow:0 8px 18px -10px rgba(255,183,3,.9)}
.sv .qf-go:disabled{opacity:.7;cursor:default}
.sv .qf-go.ok{background:var(--gr,#22A06B);color:#fff;box-shadow:none}
.sv .qf-err{margin:6px 2px 0;color:#D93025;font:700 .78rem var(--f)}
/* Footer: two status cards (tap = open the list) + two secondary actions */
.sv .qf-ft{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--line)}
.sv .qf-st{display:flex;align-items:center;gap:10px;min-width:0;padding:8px 10px;border:1.5px solid transparent;border-radius:14px;background:var(--bg);text-align:left;cursor:pointer;color:#141B22;transition:border-color .15s,transform .1s}
.sv .qf-st:hover{border-color:var(--ac)}
.sv .qf-st:active{transform:scale(.98)}
.sv .qf-st i{flex:none;width:32px;height:32px;display:grid;place-items:center;border-radius:10px;background:#fff;color:var(--ac)}
.sv .qf-st span{display:flex;flex-direction:column;min-width:0;flex:1}
.sv .qf-st b{font:900 1.15rem/1.05 var(--f)}
.sv .qf-st small{font:700 .74rem/1.2 var(--f);color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sv .qf-st > svg{flex:none;color:var(--mute)}
.sv .qf-st.new b{color:var(--ac)}
.sv .qf-ln{display:flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 10px;border:1.5px solid var(--line);border-radius:12px;background:#fff;font:800 .82rem var(--f);color:#141B22;text-decoration:none;white-space:nowrap;cursor:pointer;transition:background .15s}
.sv .qf-ln:hover{background:#F2F6F8}
@media (min-width:640px){.sv .qf-ft{grid-template-columns:1fr 1fr auto auto}.sv .qf-ln{height:auto}}
@media (prefers-reduced-motion:reduce){.sv .qf-st,.sv .qf-ln{transition:none}}
.sv .qf button:focus-visible,.sv .qf a:focus-visible{outline:3px solid color-mix(in srgb,var(--bl) 45%,transparent);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.sv .qf-i{transition:none}}
`;

export default function SaveRfqSummary() {
    const nav = useNavigate();
    const { token } = useAuth();
    let ctxAddr = null;
    try { ctxAddr = useBuyerAddress()?.selectedAddress || null; } catch { /* no provider: no prefill */ }
    const addr = useMemo(() => readAddress(ctxAddr), [ctxAddr]);

    const [form, setForm] = useState(EMPTY);
    const [attempted, setAttempted] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState("");
    const [uploading, setUploading] = useState(false);
    // Quotes from: "city" | "state" | "any" | "custom". City / state follow the Deliver to address.
    const [where, setWhere] = useState("any");
    // India, as the geo API returns it (with its id), so preset places match what the picker would save.
    const [india, setIndia] = useState(null);
    useEffect(() => {
        let live = true;
        fetchGeoCountries()
            .then((r) => { if (live && r?.success) setIndia(r.items.find((c) => c.name?.toLowerCase() === "india") || null); })
            .catch(() => { });
        return () => { live = false; };
    }, []);

    const [openCount, setOpenCount] = useState(null);
    const [quotesTotal, setQuotesTotal] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);
    const [tick, setTick] = useState(0);
    const [toast, setToast] = useState("");
    const nameRef = useRef(null);

    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

    // Delivery always follows the address picked in the Deliver to picker (same one the Home header uses).
    useEffect(() => {
        setForm((f) => ({
            ...f,
            deliveryPincode: addr?.pincode || "",
            deliveryCity: addr?.city || "",
            deliveryState: addr?.state || "",
            deliveryAddress: addr?.line || "",
        }));
    }, [addr]);

    // Turn the "Quotes from" choice into supplierScope + supplierLocations.
    // City / state are rebuilt whenever the Deliver to address changes; "Choose places" keeps what the buyer picked.
    useEffect(() => {
        setForm((f) => {
            if (where === "any") return { ...f, supplierScope: "any", supplierLocations: emptyLocations() };
            if (where === "custom") return { ...f, supplierScope: "specific" };
            if (where === "city" && addr?.city && addr?.state) {
                return { ...f, supplierScope: "specific", supplierLocations: onlyIn(india, addr.state, addr.city) };
            }
            if (where === "state" && addr?.state) {
                return { ...f, supplierScope: "specific", supplierLocations: onlyIn(india, addr.state) };
            }
            return f;
        });
    }, [where, addr, india]);

    // No address yet: My city / My state can't work, fall back to anywhere.
    useEffect(() => {
        if ((where === "city" && !addr?.city) || (where === "state" && !addr?.state)) setWhere("any");
    }, [where, addr]);

    const pickCustom = () => {
        // Start "Choose places" from the buyer's own city so they only add more, not start from scratch.
        setForm((f) => ({
            ...f,
            supplierScope: "specific",
            // Keep a city / state already chosen; otherwise start from the buyer's city (or an empty picker).
            supplierLocations: f.supplierLocations?.mode === "include" && f.supplierLocations.includedStates?.length
                ? f.supplierLocations
                : addr?.city && addr?.state ? onlyIn(india, addr.state, addr.city) : emptyLocations(),
        }));
        setWhere("custom");
    };

    // Counts for the footer line.
    useEffect(() => {
        if (!token) return undefined;
        let live = true;
        fetchRfqList(token, { scope: "mine", q: "", status: "approved", limit: 1, offset: 0 })
            .then((r) => { if (live) setOpenCount(r?.success ? r.total ?? 0 : null); })
            .catch(() => { });
        fetchRfqList(token, { scope: "mine", q: "", status: "", limit: 30, offset: 0 })
            .then((r) => {
                if (live && r?.success) setQuotesTotal(r.quotesTotal ?? (r.items || []).reduce((s, it) => s + quoteCountOf(it), 0));
            })
            .catch(() => { });
        return () => { live = false; };
    }, [token, tick]);

    useRfqLive(useCallback(() => setTick((t) => t + 1), []), { enabled: !!token });

    useEffect(() => {
        if (!toast) return undefined;
        const t = setTimeout(() => setToast(""), 2800);
        return () => clearTimeout(t);
    }, [toast]);

    const errs = useMemo(() => validateRfqForm(normalizeForm(form)), [form]);
    const bad = (k) => (attempted && errs[k] ? "true" : undefined);
    const placeBad = attempted && DELIVERY_KEYS.some((k) => errs[k]);

    const onFiles = async (e) => {
        const files = Array.from(e.target.files || []).filter((f) => f.type?.startsWith("image/"));
        e.target.value = "";
        const room = MAX_IMAGES - form.images.length;
        if (!files.length || room <= 0) return;
        setUploading(true); setError("");
        try {
            const urls = [];
            for (const file of files.slice(0, room)) {
                const res = await uploadSellerFile(token, file, "listings");
                if (!res?.success) throw new Error("Photo didn't upload. Try again.");
                urls.push(res.url);
            }
            setForm((f) => ({ ...f, images: [...f.images, ...urls].slice(0, MAX_IMAGES) }));
        } catch (err) { setError(err.message); }
        finally { setUploading(false); }
    };

    const setFrequency = (v) => setForm((f) => (v === "one_time"
        ? { ...f, consumptionType: "one_time", recurringFrequency: "", recurringQuantity: "" }
        : { ...f, consumptionType: "regular", recurringFrequency: v, recurringQuantity: f.quantity }));

    const submit = async () => {
        if (submitting) return;
        const clean = normalizeForm(form);
        const all = validateRfqForm(clean);
        const first = ORDER.find((k) => all[k]) || Object.keys(all)[0];
        if (first) {
            setAttempted(true);
            setError(
                first === "productName" ? "Tell us which product you need."
                    : DELIVERY_KEYS.includes(first) ? "Pick where you want it delivered."
                        : first === "supplierLocations" ? "Choose at least one place, or pick Anywhere in India."
                            : all[first]
            );
            return;
        }
        setSubmitting(true); setError("");
        try {
            const res = await createRfq(token, toPayload(clean));
            if (!res?.success) { setError(res?.message || "Couldn't send. Please try again."); return; }
            setSent(true);
            setToast(`${clean.productName} sent. We'll check it and share it with sellers.`);
            setTick((t) => t + 1);
            // Fresh form for the next product; keep the delivery place.
            setForm((f) => ({
                ...EMPTY(),
                supplierScope: f.supplierScope, supplierLocations: f.supplierLocations,
                deliveryPincode: f.deliveryPincode, deliveryCity: f.deliveryCity, deliveryState: f.deliveryState, deliveryAddress: f.deliveryAddress,
            }));
            setAttempted(false);
            setTimeout(() => setSent(false), 2200);
        } catch {
            setError("Couldn't send. Check your connection and try again.");
        } finally { setSubmitting(false); }
    };

    const freqValue = form.consumptionType === "regular" ? form.recurringFrequency : "one_time";

    return (
        <section aria-labelledby="buy-rfq-title" style={{ marginTop: 14 }}>
            <style>{CSS}</style>
            <h2 id="buy-rfq-title" className="sh-pt">Get the best price</h2>
            <p className="sh-sub" style={{ marginTop: 4 }}>Tell us what you need. Sellers send you their price.</p>

            <form className="qf" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
                {/* 1. Product + photo */}
                <div className="qf-r">
                    <input
                        ref={nameRef}
                        className="qf-i"
                        value={form.productName}
                        onChange={(e) => set("productName", e.target.value)}
                        placeholder="What do you want to buy?"
                        aria-label="Product name"
                        aria-invalid={bad("productName")}
                        enterKeyHint="next"
                    />
                    <label
                        className={`qf-ph${form.images.length ? " has" : ""}`}
                        style={form.images[0] ? { backgroundImage: `url(${form.images[0]})` } : undefined}
                        title={form.images.length ? "Add more photos" : "Add a photo"}
                    >
                        {uploading ? <Loader2 size={18} className="sh-spin" /> : !form.images.length && <ImagePlus size={18} />}
                        {form.images.length > 0 && <em>{form.images.length}</em>}
                        <input type="file" accept="image/*" multiple hidden disabled={uploading || form.images.length >= MAX_IMAGES} onChange={onFiles} aria-label="Add product photos" />
                        {form.images.length > 0 && !uploading && (
                            <button type="button" className="qf-phx" aria-label="Remove photos" onClick={(e) => { e.preventDefault(); set("images", []); }}>
                                <X size={11} strokeWidth={3} />
                            </button>
                        )}
                    </label>
                </div>

                {/* 2. Details + similar OK */}
                <div className="qf-r">
                    <input
                        className="qf-i"
                        value={form.specifications}
                        onChange={(e) => set("specifications", e.target.value)}
                        placeholder="Size, grade, brand (optional)"
                        aria-label="Product details"
                    />
                    <button
                        type="button"
                        role="checkbox"
                        aria-checked={!!form.acceptEquivalent}
                        className="qf-eq"
                        onClick={() => set("acceptEquivalent", !form.acceptEquivalent)}
                        title="Sellers may offer a similar product"
                    >
                        <i>{form.acceptEquivalent && <Check size={13} strokeWidth={3.5} />}</i>Similar OK
                    </button>
                </div>

                {/* 3. Unit + quantity */}
                <div className="qf-r">
                    <select className="qf-i qf-unit" value={form.unit} onChange={(e) => set("unit", e.target.value)} aria-label="Unit" aria-invalid={bad("unit")}>
                        <option value="">Unit</option>
                        {(RFQ_UNITS || []).map((o) => <option key={ov(o)} value={ov(o)}>{ol(o)}</option>)}
                    </select>
                    <input
                        className="qf-i"
                        inputMode="decimal"
                        value={form.quantity}
                        onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setForm((f) => ({ ...f, quantity: v, recurringQuantity: f.consumptionType === "regular" ? v : f.recurringQuantity })); }}
                        placeholder={form.unit ? `How many ${form.unit}?` : "How much?"}
                        aria-label="Total quantity"
                        aria-invalid={bad("quantity")}
                    />
                </div>

                {/* 4. How often */}
                <div className={`qf-s${bad("recurringFrequency") ? " bad" : ""}`} role="group" aria-label="How often do you need this?">
                    <span>How often</span>
                    <button type="button" className="qf-c" aria-pressed={freqValue === "one_time"} onClick={() => setFrequency("one_time")}>Just once</button>
                    {(FREQ_OPTIONS || []).map((o) => (
                        <button key={ov(o)} type="button" className="qf-c" aria-pressed={freqValue === ov(o)} onClick={() => setFrequency(ov(o))}>{ol(o)}</button>
                    ))}
                </div>

                {/* 5. Quotes from: city / state from the Deliver to address */}
                <div className={`qf-s${bad("supplierLocations") ? " bad" : ""}`} role="group" aria-label="Get prices from sellers in">
                    <span>Quotes from</span>
                    {addr?.city && (
                        <button type="button" className="qf-c" aria-pressed={where === "city"} onClick={() => setWhere("city")} title="Sellers in your city">
                            {addr.city} only
                        </button>
                    )}
                    {addr?.state && (
                        <button type="button" className="qf-c" aria-pressed={where === "state"} onClick={() => setWhere("state")} title="Sellers anywhere in your state">
                            {addr.state} only
                        </button>
                    )}
                    <button type="button" className="qf-c" aria-pressed={where === "any"} onClick={() => setWhere("any")}>Anywhere in India</button>
                    <button type="button" className="qf-c" aria-pressed={where === "custom"} onClick={pickCustom}>Choose places</button>
                </div>
                {where === "custom" && (
                    <div className={`qf-loc${bad("supplierLocations") ? " bad" : ""}`}>
                        <DispatchingLocationsPicker value={form.supplierLocations} onChange={(v) => set("supplierLocations", v)} />
                    </div>
                )}

                {/* 6. Deliver to: the same picker as the Home header */}
                <div className={`qf-dt${placeBad ? " bad" : ""}`}>
                    <div><DeliverToBar /></div>
                </div>

                {error && <p className="qf-err" role="alert">{error}</p>}

                <button type="submit" className={`qf-go${sent ? " ok" : ""}`} disabled={submitting || uploading}>
                    {submitting ? <Loader2 size={18} className="sh-spin" />
                        : sent ? <><Check size={18} strokeWidth={3} />Sent to sellers</>
                            : <><Send size={17} strokeWidth={2.4} />Get prices</>}
                </button>

                {/* Status (tap to see the full list) + other ways to add */}
                <div className="qf-ft">
                    <button
                        type="button"
                        className="qf-st"
                        style={{ "--ac": "var(--or,#F4511E)", "--bg": "color-mix(in srgb, var(--or,#F4511E) 9%, #fff)" }}
                        onClick={() => nav("/buy/rfq")}
                        aria-label={`${openCount ?? 0} waiting for prices. Open your list`}
                    >
                        <i><Hourglass size={16} strokeWidth={2.4} /></i>
                        <span><b>{openCount ?? "–"}</b><small>Waiting for prices</small></span>
                        <ChevronRight size={16} />
                    </button>
                    <button
                        type="button"
                        className={`qf-st${quotesTotal > 0 ? " new" : ""}`}
                        style={{ "--ac": "var(--bl,#1E78D6)", "--bg": "color-mix(in srgb, var(--bl,#1E78D6) 9%, #fff)" }}
                        onClick={() => nav("/buy/rfq")}
                        aria-label={`${quotesTotal ?? 0} prices received. Compare them`}
                    >
                        <i><Inbox size={16} strokeWidth={2.4} /></i>
                        <span><b>{quotesTotal ?? "–"}</b><small>{quotesTotal > 0 ? "Prices to compare" : "Prices received"}</small></span>
                        <ChevronRight size={16} />
                    </button>
                    <button type="button" className="qf-ln" onClick={() => setBulkOpen(true)}>
                        <Upload size={15} strokeWidth={2.4} />Add a list
                    </button>
                    <Link className="qf-ln" to={MENU_ROUTES.home}>
                        <Search size={15} strokeWidth={2.4} />Browse products<ArrowRight size={14} />
                    </Link>
                </div>
            </form>

            {createPortal(
                <AnimatePresence>
                    {bulkOpen && (
                        <RfqBulkUploadModal
                            key="bulk"
                            token={token}
                            onClose={() => setBulkOpen(false)}
                            onUploaded={(res, skipped) => {
                                setBulkOpen(false);
                                setToast(`${res.message}${skipped ? ` ${skipped} row${skipped === 1 ? " was" : "s were"} skipped.` : ""}`);
                                setTick((t) => t + 1);
                            }}
                        />
                    )}
                </AnimatePresence>,
                document.body
            )}

            <div className={`sh-toast${toast ? " on" : ""}`} role="status">{toast}</div>
        </section>
    );
}