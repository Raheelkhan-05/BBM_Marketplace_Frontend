// src/components/save/SaveRfqSummary.jsx
// Top block of /buy: a compact, inline "What do you want to buy?" form, so a buyer can ask for prices
// without opening the 4-step wizard. Same backend and rules as SavePostWizard:
// createRfq + validateRfqForm + toPayload, one quantity (packSize "1"), recurringQuantity = quantity.
//
// Layout (matches Get_Best_Price_Redesign.html):
//   Hero ....... "Get the best price" + subtitle ............ [Browse ->]
//   Dark shell (hero on top, footer band at the bottom) with one white form card overlapping both:
//     Form:
//       1. Product name (search icon) ......................... [camera: photo]
//       2. Specifications (optional)
//       3. [Quantity | Unit ▾] [Want this exact product? checkbox]
//       4. How often: segmented  Once | Weekly | Monthly ...   (scrolls sideways if long)
//       5. [Deliver to 360003 ▾] [Quotes from All India ▾]
//          - Deliver to = the shared address picker (AddressBook variant="tile", via DeliverToBar)
//          - Quotes from = menu: My city / My state / Anywhere in India / Choose places
//       6. [ Get prices ]
//     Footer (soft grey zone, same card):
//       "Your requests" label, Status strip: Waiting | Received (both open /buy/rfq)
//       [ Upload bulk requirements ]
//
// Payment is always "advance" and is not shown. The delivery fields always follow the address picked in
// the Deliver to picker (BuyerAddressContext), so there is one way to set the address across the app.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Send, Upload, ArrowRight, Camera, Loader2, Check, X, Search, Hourglass, Inbox, ChevronRight, ChevronDown, Globe } from "lucide-react";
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
// Short text for the "Quotes from" tile when the buyer used "Choose places".
const customSummary = (v) => {
    if (!v || typeof v !== "object") return "Choose places";
    if (v.mode === "include") {
        const n = v.includedStates?.length || 0;
        return n ? `${n} state${n === 1 ? "" : "s"}` : "Choose places";
    }
    const n = v.excludedStates?.length || 0;
    return n ? `India except ${n}` : "All India";
};

const DELIVERY_KEYS = ["deliveryPincode", "deliveryCity", "deliveryState"];
// Same top-to-bottom order as the form, so the first error shown is the first field the buyer sees.
const ORDER = ["productName", "quantity", "unit", "recurringFrequency", "supplierLocations", ...DELIVERY_KEYS];
const EMPTY = () => ({ ...EMPTY_RFQ_FORM, packSize: "1", consumptionType: "one_time", paymentTerms: ADVANCE, supplierScope: "any", supplierLocations: emptyLocations() });

// Colours come from the page palette (--ink, --bl, --or, --go, ...) with the same values as fallbacks.
const CSS = `
.sv .qf-wrap{--q-ink:var(--ink,#08222B);--q-mute:var(--mute,#52686F);--q-line:var(--line,#DCE6E9);--q-s2:var(--s2,#F2F7F8);--q-or:var(--or,#F4511E);--q-bl:var(--bl,#1E78D6);--q-gr:var(--gr,#22A06B);--q-go:var(--go,#FFD60A);--q-ot:var(--ot,#C23A0B);--q-bt:var(--bt,#0F63B5);--q-gt:var(--gt,#12794A);--q-tt:var(--tt,#0D6E7E);--q-ga:var(--ga,rgba(244,81,30,.10));--q-gb:var(--gb,rgba(30,120,214,.13));
  display:flex;flex-direction:column;gap:12px;margin-top:14px;color:var(--q-ink);font-family:var(--f,'Plus Jakarta Sans',system-ui,sans-serif);-webkit-font-smoothing:antialiased}
.sv .qf-wrap ::placeholder{color:#7C9096;font-weight:500}
/* Hero */
.sv .qf-shell{position:relative}
.sv .qf-hero{padding:18px 16px 56px;border-radius:24px;color:#fff;background:radial-gradient(120% 90% at 100% 0%,rgba(30,120,214,.55),transparent 55%),radial-gradient(80% 70% at 0% 100%,rgba(255,214,10,.20),transparent 60%),linear-gradient(140deg,var(--q-ink),#0B3A47 60%,var(--q-tt))}
.sv .qf-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.sv .qf-h1{margin:0;font-size:34px;line-height:32px;font-weight:800;letter-spacing:-.6px}
.sv .qf-sub{margin:4px 0 0;font-size:14px;letter-spacing:0.1px; line-height:20px;font-weight:500;color:rgba(255,255,255,.78)}
.sv .qf-browse{flex:none;display:flex;align-items:center;gap:4px;height:32px;padding:0 12px;border:1px solid rgba(255,255,255,.28);border-radius:999px;background:rgba(255,255,255,.12);color:#fff;font-size:12px;font-weight:700;text-decoration:none;white-space:nowrap;backdrop-filter:blur(6px);transition:background .15s}
.sv .qf-browse:hover{background:rgba(255,255,255,.22);color:#fff}
.sv .qf-steps{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:16px 0 0;padding:0;list-style:none}
.sv .qf-steps li{display:flex;align-items:center;gap:6px;font-size:16px;font-weight:700;color:rgba(255,255,255,.92);white-space:nowrap}
.sv .qf-steps li + li::before{content:"";width:14px;height:1.5px;margin-right:2px;background:rgba(255,255,255,.35)}
.sv .qf-steps i{width:20px;height:20px;display:grid;place-items:center;border-radius:50%;background:var(--q-go);color:var(--q-ink);font-style:normal;font-size:11px;font-weight:800}
/* Dark hero on top, dark footer at the bottom, white form card floating over the end of one and the start of the other */
.sv .qf{position:relative;z-index:1;margin:-36px 10px 0;display:flex;flex-direction:column;gap:14px;padding:18px 14px 16px;border:1px solid var(--q-line);border-radius:22px;background:#fff;box-shadow:0 18px 40px -18px rgba(8,34,43,.45),0 4px 12px -6px rgba(8,34,43,.18)}
.sv .qf::before{content:"";position:absolute;left:20px;right:20px;top:-1px;height:3px;border-radius:0 0 3px 3px;background:linear-gradient(90deg,var(--q-or),var(--q-go),var(--q-bl))}
.sv .qf-foot{position:relative;z-index:0;display:flex;flex-direction:column;gap:10px;margin-top:-56px;padding:70px 14px 18px;border-radius:0 0 24px 24px;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56' preserveAspectRatio='none'%3E%3Cpath d='M0 0C0 40 26 56 64 56H0Z'/%3E%3C/svg%3E") top left/64px 56px no-repeat,url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56' preserveAspectRatio='none'%3E%3Cpath d='M64 0C64 40 38 56 0 56H64Z'/%3E%3C/svg%3E") top right/64px 56px no-repeat,linear-gradient(#000,#000) bottom/100% calc(100% - 55px) no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56' preserveAspectRatio='none'%3E%3Cpath d='M0 0C0 58 28 58 64 56H0Z'/%3E%3C/svg%3E") top left/64px 56px no-repeat,url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56' preserveAspectRatio='none'%3E%3Cpath d='M64 0C64 56 38 56 0 56H64Z'/%3E%3C/svg%3E") top right/64px 56px no-repeat,linear-gradient(#000,#000) bottom/100% calc(100% - 55px) no-repeat;color:#fff;background:radial-gradient(120% 90% at 100% 0%,rgba(30,120,214,.55),transparent 55%),radial-gradient(80% 70% at 0% 100%,rgba(255,214,10,.20),transparent 60%),linear-gradient(140deg,var(--q-ink),#0B3A47 60%,var(--q-tt))}
.sv .qf-foot .qf-lb{color:rgba(255,255,255,.85)}
.sv .qf-g{display:flex;flex-direction:column;gap:8px;min-width:0}
.sv .qf-lb{margin:0 0 -2px 2px;font-size:15px;line-height:16px;font-weight:700;color:var(--q-mute)}
.sv .qf-r{display:flex;gap:8px;align-items:stretch;min-width:0}
/* Inputs */
.sv .qf-field,.sv .qf-in,.sv .qf-qty{border:1.5px solid var(--q-line);background:var(--q-s2);transition:border-color .15s,background .15s,box-shadow .15s}
.sv .qf-field{display:flex;align-items:center;gap:10px;min-width:0;height:54px;padding:0 8px 0 14px;border-radius:14px}
.sv .qf-field > svg{flex:none;color:var(--q-bt)}
.sv .qf-field input{flex:1;min-width:0;height:100%;padding:0;border:0;background:transparent;outline:none;font-family:inherit;font-size:16px;font-weight:700;color:inherit}
.sv .qf-in{width:100%;min-width:0;height:46px;box-sizing:border-box;padding:0 14px;border-radius:14px;outline:none;font-family:inherit;font-size:14.5px;font-weight:600;color:inherit}
.sv .qf-qty{flex:1;min-width:0;display:flex;align-items:center;height:48px;border-radius:14px;overflow:hidden}
.sv .qf-qty input{flex:1;min-width:0;height:100%;padding:0 14px;border:0;background:transparent;outline:none;font-family:inherit;font-size:16px;font-weight:700;color:inherit;font-variant-numeric:tabular-nums}
.sv .qf-unit{position:relative;flex:none;width:100px;height:100%;border-left:1.5px solid var(--q-line);background:rgba(255,255,255,.7)}
.sv .qf-unit select{appearance:none;-webkit-appearance:none;width:100%;height:100%;padding:0 28px 0 12px;border:0;background:transparent;outline:none;font-family:inherit;font-size:13.5px;font-weight:800;color:var(--q-bt);text-overflow:ellipsis;cursor:pointer}
.sv .qf-unit svg{position:absolute;right:10px;top:50%;margin-top:-7px;pointer-events:none;color:var(--q-bt)}
.sv .qf-field:focus-within,.sv .qf-in:focus,.sv .qf-qty:focus-within{border-color:var(--q-bl);background:#fff;box-shadow:0 0 0 4px var(--q-gb)}
.sv .qf-field[data-bad="true"],.sv .qf-qty[data-bad="true"],.sv .qf-in[aria-invalid="true"]{border-color:var(--q-ot);background:#fff;box-shadow:0 0 0 4px var(--q-ga)}
/* Photo */
.sv .qf-ph{position:relative;flex:none;width:38px;height:38px;display:grid;place-items:center;border:1px solid var(--q-line);border-radius:11px;background:#fff center/cover no-repeat;color:var(--q-bt);box-shadow:0 2px 6px -2px rgba(8,34,43,.25);cursor:pointer;transition:background-color .15s}
.sv .qf-ph:hover{background-color:var(--q-gb)}
.sv .qf-ph:focus-within{outline:3px solid color-mix(in srgb,var(--q-bl) 45%,transparent);outline-offset:1px}
.sv .qf-ph em{position:absolute;right:-6px;top:-6px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:var(--q-or);color:#fff;font-style:normal;font-size:10px;font-weight:800;line-height:17px;text-align:center}
.sv .qf-phx{position:absolute;left:-6px;top:-6px;width:18px;height:18px;display:grid;place-items:center;border:0;border-radius:50%;background:var(--q-ink);color:#fff;cursor:pointer}
.sv .qf-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
/* How often */
.sv .qf-seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr);gap:3px;padding:4px;border:1.5px solid var(--q-line);border-radius:14px;background:var(--q-s2);overflow-x:auto;scrollbar-width:none}
.sv .qf-seg::-webkit-scrollbar{display:none}
.sv .qf-seg.bad{border-color:var(--q-ot);box-shadow:0 0 0 4px var(--q-ga)}
.sv .qf-seg button{height:38px;padding:0 12px;border:0;border-radius:10px;background:transparent;font-family:inherit;font-size:13px;font-weight:700;white-space:nowrap;color:var(--q-mute);cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
.sv .qf-seg button:hover{color:var(--q-ink)}
.sv .qf-seg button[aria-pressed="true"]{background:linear-gradient(180deg,var(--q-bl),var(--q-bl));color:#fff;box-shadow:0 6px 12px -4px rgba(30,120,214,.6)}
/* Deliver to + Quotes from */
.sv .qf-tiles{position:relative;display:flex;gap:8px}
.sv .qf-slot{flex:1;min-width:0}
.sv .qf-slot:empty{display:none}
.sv .qf-tile{width:100%;height:56px;display:flex;align-items:center;gap:10px;padding:0 10px;border:1.5px solid var(--q-line);border-radius:14px;background:#fff;text-align:left;font-family:inherit;color:inherit;cursor:pointer;transition:border-color .15s,box-shadow .15s}
.sv .qf-tile:hover,.sv .qf-tile[aria-expanded="true"]{border-color:var(--q-bl);box-shadow:0 0 0 4px var(--q-gb)}
.sv .qf-tile > span{flex:1;min-width:0;display:flex;flex-direction:column}
.sv .qf-tile small{font-size:11px;line-height:14px;font-weight:600;color:var(--q-mute)}
.sv .qf-tile b{overflow:hidden;font-size:14px;line-height:18px;font-weight:800;text-overflow:ellipsis;white-space:nowrap}
.sv .qf-ic{flex:none;width:24px;height:32px;display:grid;place-items:center;border-radius:10px;color:var(--q-bt)}
.sv .qf-slot.bad button{border-color:var(--q-ot);background:#fff;box-shadow:0 0 0 4px var(--q-ga)}
.sv .qf-menu{position:absolute;z-index:30;left:0;right:0;top:calc(100% + 8px);padding:6px;border:1px solid var(--q-line);border-radius:16px;background:#fff;box-shadow:0 18px 36px -12px rgba(8,34,43,.4)}
.sv .qf-menu button{width:100%;min-height:50px;display:flex;align-items:center;gap:10px;padding:6px 12px;border:0;border-radius:12px;background:transparent;text-align:left;font-family:inherit;color:inherit;cursor:pointer}
.sv .qf-menu button:hover{background:var(--q-s2)}
.sv .qf-menu button[aria-pressed="true"]{background:var(--q-gb)}
.sv .qf-menu span{flex:1;min-width:0;display:flex;flex-direction:column}
.sv .qf-menu b{font-size:14px;font-weight:800}
.sv .qf-menu small{font-size:12px;font-weight:500;color:var(--q-mute)}
.sv .qf-menu svg{flex:none;color:var(--q-bt)}
.sv .qf-loc{padding:8px;border:1.5px solid var(--q-line);border-radius:14px;background:var(--q-s2)}
.sv .qf-loc.bad{border-color:var(--q-ot);box-shadow:0 0 0 4px var(--q-ga)}
/* Submit */
.sv .qf-go{width:100%;height:56px;margin-top:2px;display:flex;align-items:center;justify-content:center;gap:10px;border:0;border-radius:16px;background:var(--q-go);color:var(--q-ink);font-family:inherit;font-size:17px;font-weight:800;letter-spacing:-.1px;cursor:pointer;transition:transform .12s,box-shadow .12s}
.sv .qf-go:hover:not(:disabled){transform:translateY(-1px)}
.sv .qf-go:active:not(:disabled){transform:scale(.98)}
.sv .qf-go:disabled{opacity:.7;cursor:default}
.sv .qf-go.ok{background:linear-gradient(180deg,#34C48A,var(--q-gr));color:#fff;box-shadow:0 12px 22px -10px rgba(34,160,107,.9)}
.sv .qf-go-i{width:28px;height:28px;display:grid;place-items:center;border-radius:50%;background:var(--q-ink);color:var(--q-go)}
.sv .qf-note{display:flex;align-items:center;justify-content:center;gap:6px;margin:-4px 0 0;font-size:12px;line-height:16px;font-weight:600;color:var(--q-mute)}
.sv .qf-note svg{color:var(--q-gr)}
.sv .qf-err{margin:0;padding:9px 12px;border-radius:12px;background:var(--q-ga);color:var(--q-ot);font-size:13px;font-weight:700}
/* Status + bulk */
.sv .qf-strip{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.sv .qf-st{display:flex;align-items:center;gap:10px;min-width:0;padding:12px;border:1.5px solid transparent;border-radius:18px;color:inherit;text-decoration:none;transition:transform .12s,box-shadow .15s,border-color .15s}
.sv .qf-st:hover{transform:translateY(-1px);box-shadow:0 10px 20px -12px rgba(8,34,43,.45)}
.sv .qf-st.w{background:var(--q-ga);--t:var(--q-ot)}
.sv .qf-st.r{background:var(--q-gb);--t:var(--q-bt)}
.sv .qf-st.new{border-color:var(--q-bl)}
.sv .qf-st i{flex:none;width:38px;height:38px;display:grid;place-items:center;border-radius:12px;background:#fff;color:var(--t);box-shadow:0 2px 6px -2px rgba(8,34,43,.25)}
.sv .qf-st span{flex:1;min-width:0;display:flex;flex-direction:column}
.sv .qf-st b{font-size:22px;line-height:24px;font-weight:800;letter-spacing:-.5px;font-variant-numeric:tabular-nums;color:var(--q-ink)}
.sv .qf-st small{overflow:hidden;font-size:14px;line-height:16px;font-weight:700;color:var(--t);text-overflow:ellipsis;white-space:nowrap}
.sv .qf-st > svg{flex:none;color:var(--t)}
.sv .qf-bulk{width:100%;height:50px;flex:none;display:flex;align-items:center;justify-content:center;gap:10px;border:1.5px dashed rgba(255,255,255,.5);border-radius:16px;background:rgba(255,255,255,.08);font-family:inherit;font-size:15px;font-weight:800;color:#fff;cursor:pointer;transition:border-color .15s,background .15s,transform .12s}
.sv .qf-bulk:hover{border-color:#fff;background:rgba(255,255,255,.16)}
.sv .qf-bulk:active{transform:scale(.99)}
.sv .qf-bi{width:30px;height:30px;display:grid;place-items:center;border-radius:10px;background:#fff;color:var(--q-bt);box-shadow:0 2px 6px -2px rgba(8,34,43,.25)}
.sv .qf-foot .qf-st{background:#fff}
.sv .qf-foot .qf-st.w i{background:var(--q-ga)}
.sv .qf-foot .qf-st.r i{background:var(--q-gb)}
.sv .qf-foot .qf-st.new{border-color:var(--q-go)}
.sv .qf-wrap button:focus-visible,.sv .qf-wrap a:focus-visible,.sv .qf-unit select:focus-visible{outline:3px solid color-mix(in srgb,var(--q-bl) 45%,transparent);outline-offset:2px}
/* Exact product checkbox: compact, sits in the quantity row */
.sv .qf-exact{flex:none;display:flex;align-items:center;gap:6px;height:48px;padding:0 8px;border:1.5px solid var(--q-line);border-radius:14px;background:#fff;cursor:pointer;transition:background .15s,border-color .15s}
.sv .qf-exact:has(input:checked){background:color-mix(in srgb,var(--q-bl) 8%,#fff);border-color:color-mix(in srgb,var(--q-bl) 55%,#fff)}
.sv .qf-exact input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--q-bl);cursor:pointer}
.sv .qf-exact span{display:flex;flex-direction:column;white-space:nowrap}
.sv .qf-exact b{font-size:13.5px;letter-spacing:0.1px; line-height:15px;font-weight:800;color:var(--q-ink)}
.sv .qf-exact:focus-within{outline:3px solid color-mix(in srgb,var(--q-bl) 45%,transparent);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.sv .qf-wrap *{transition:none!important}}
`;

const REVEAL_CSS = `
.sv .qf-rv{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;grid-template-rows:0fr;margin-top:-14px;opacity:0;visibility:hidden;transition:grid-template-rows .4s cubic-bezier(.16,1,.3,1),margin .4s,opacity .3s,visibility 0s .4s}
.sv .qf-rv.on{grid-template-rows:1fr;margin:-5px 0;opacity:1;visibility:visible;transition:grid-template-rows .4s cubic-bezier(.16,1,.3,1),margin .4s,opacity .35s .1s}
.sv .qf-rv>div{min-width:0;min-height:0;overflow:hidden;margin:0 -5px}
.sv .qf-rv.on>div{animation:qf-unclip 0s .4s forwards}
.sv .qf-rv>div>div{display:flex;flex-direction:column;gap:14px;padding:5px}
@keyframes qf-unclip{to{overflow:visible}}
@media (prefers-reduced-motion:reduce){.sv .qf-rv,.sv .qf-rv.on{transition:none}}
/* one continuous dark panel; the white form sits inside it with matching corners */
.sv .qf-shell{display:flex;flex-direction:column;padding:8px;border-radius:30px;overflow:visible;color:#fff;background:radial-gradient(120% 45% at 100% 0%,rgba(30,120,214,.45),transparent 70%),linear-gradient(165deg,var(--q-ink),#0B3A47 65%,var(--q-tt))}
.sv .qf-hero{padding:14px 10px 18px;border-radius:0;background:none}
.sv .qf{margin:0;border:0;border-radius:22px;color:var(--q-ink);box-shadow:none}
.sv .qf-foot{margin:0;padding:16px 6px 6px;border-radius:0;background:none;-webkit-mask:none;mask:none}
/* artwork: a price tag hanging beside the heading */
.sv .qf-hero{position:relative;margin:-8px -8px 0;padding:22px 18px 18px}
.sv .qf-hero::before{content:"₹";position:absolute;right:22px;top:18px;width:50px;height:68px;display:grid;place-items:center;padding-top:12px;box-sizing:border-box;background:var(--q-go);color:var(--q-ink);font:800 30px/1 var(--f,sans-serif);clip-path:polygon(50% 0,100% 24%,100% 92%,88% 100%,12% 100%,0 92%,0 24%);-webkit-mask:radial-gradient(circle at 50% 14px,transparent 4.5px,#000 5px);mask:radial-gradient(circle at 50% 14px,transparent 4.5px,#000 5px);transform-origin:50% 14px;transform:rotate(14deg);animation:qf-swing 1.4s ease-out}
@keyframes qf-swing{0%{transform:rotate(-18deg)}35%{transform:rotate(28deg)}60%{transform:rotate(6deg)}80%{transform:rotate(18deg)}}
.sv .qf-hero .qf-top:first-child{padding-right:72px;min-height:68px;align-items:center}
@media (prefers-reduced-motion:reduce){.sv .qf-hero::before{animation:none}}
.sv .qf-hero>*{position:relative;z-index:1}
.sv .qf-foot{position:relative;margin-top:18px;padding-top:20px}
.sv .qf-foot::before{content:"";position:absolute;left:6px;right:6px;top:0;border-top:2px dashed rgba(255,255,255,.3)}
.sv .qf-foot::after{content:"";position:absolute;left:-18px;right:-18px;top:-9px;height:20px;pointer-events:none;background:radial-gradient(circle at 10px 10px,#fff 10px,transparent 10.5px),radial-gradient(circle at calc(100% - 10px) 10px,#fff 10px,transparent 10.5px)}
`;

const Reveal = ({ open, children }) => (
    <div className={`qf-rv${open ? " on" : ""}`}><div><div>{children}</div></div></div>
);

export default function SaveRfqSummary() {
    const { token } = useAuth();
    let ctxAddr = null;
    try { ctxAddr = useBuyerAddress()?.selectedAddress || null; } catch { /* no provider: no prefill */ }
    const addr = useMemo(() => readAddress(ctxAddr), [ctxAddr]);

    const [form, setForm] = useState(EMPTY);
    const [freqPicked, setFreqPicked] = useState(false);
    const [step, setStep] = useState(1);
    const [attempted, setAttempted] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState("");
    const [uploading, setUploading] = useState(false);
    const [where, setWhere] = useState("any");
    const [whereOpen, setWhereOpen] = useState(false);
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
    const tilesRef = useRef(null);
    const whereBtnRef = useRef(null);

    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

    // Steps only move forward, so editing a field never folds the form back up.
    useEffect(() => {
        const next = form.productName.trim().length <= 3 ? 1
            : !(Number(form.quantity) > 0) ? 2
                : !freqPicked ? 3 : 4;
        setStep((s) => Math.max(s, next));
    }, [form.productName, form.quantity, freqPicked]);

    const [searchParams, setSearchParams] = useSearchParams();
    useEffect(() => {
        const product = searchParams.get("product")?.trim();
        if (!product) return;
        setForm((f) => ({ ...f, productName: product }));
        const next = new URLSearchParams(searchParams);
        next.delete("product");
        setSearchParams(next, { replace: true });
        setTimeout(() => nameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    }, [searchParams, setSearchParams]);

    useEffect(() => {
        setForm((f) => ({
            ...f,
            deliveryPincode: addr?.pincode || "",
            deliveryCity: addr?.city || "",
            deliveryState: addr?.state || "",
            deliveryAddress: addr?.line || "",
        }));
    }, [addr]);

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

    useEffect(() => {
        if ((where === "city" && !addr?.city) || (where === "state" && !addr?.state)) setWhere("any");
    }, [where, addr]);

    const pickCustom = () => {
        setForm((f) => ({
            ...f,
            supplierScope: "specific",
            supplierLocations: f.supplierLocations?.mode === "include" && f.supplierLocations.includedStates?.length
                ? f.supplierLocations
                : addr?.city && addr?.state ? onlyIn(india, addr.state, addr.city) : emptyLocations(),
        }));
        setWhere("custom");
    };
    const chooseWhere = (id) => {
        setWhereOpen(false);
        if (id === "custom") pickCustom(); else setWhere(id);
    };

    useEffect(() => {
        if (!whereOpen) return undefined;
        const onDown = (e) => { if (tilesRef.current && !tilesRef.current.contains(e.target)) setWhereOpen(false); };
        const onKey = (e) => { if (e.key === "Escape") { setWhereOpen(false); whereBtnRef.current?.focus(); } };
        document.addEventListener("pointerdown", onDown);
        document.addEventListener("keydown", onKey);
        return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
    }, [whereOpen]);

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

    const setFrequency = (v) => {
        setFreqPicked(true);
        setForm((f) => (v === "one_time"
            ? { ...f, consumptionType: "one_time", recurringFrequency: "", recurringQuantity: "" }
            : { ...f, consumptionType: "regular", recurringFrequency: v, recurringQuantity: f.quantity }));
    };

    const submit = async () => {
        if (submitting || step < 4) return;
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
            setForm((f) => ({
                ...EMPTY(),
                supplierScope: f.supplierScope, supplierLocations: f.supplierLocations,
                deliveryPincode: f.deliveryPincode, deliveryCity: f.deliveryCity, deliveryState: f.deliveryState, deliveryAddress: f.deliveryAddress,
            }));
            setFreqPicked(false);
            setAttempted(false);
            setTimeout(() => { setSent(false); setStep(1); }, 2200);
        } catch {
            setError("Couldn't send. Check your connection and try again.");
        } finally { setSubmitting(false); }
    };

    const freqValue = !freqPicked ? "" : form.consumptionType === "regular" ? form.recurringFrequency : "one_time";
    const whereText = where === "city" ? `${addr?.city} only`
        : where === "state" ? `${addr?.state} only`
            : where === "custom" ? customSummary(form.supplierLocations)
                : "All India";
    const whereOptions = [
        addr?.city && { id: "city", label: `${addr.city} only`, hint: "Sellers in your city" },
        addr?.state && { id: "state", label: `${addr.state} only`, hint: "Sellers anywhere in your state" },
        { id: "any", label: "Anywhere in India", hint: "Sellers from all over India" },
        { id: "custom", label: "Choose places", hint: "Pick states and cities" },
    ].filter(Boolean);

    return (
        <section className="qf-wrap" aria-labelledby="buy-rfq-title">
            <style>{CSS + REVEAL_CSS}</style>

            <div className="qf-shell">
                <div className="qf-hero">
                    <div className="qf-top">
                        <div><h2 id="buy-rfq-title" className="qf-h1">Get the best price</h2></div>
                    </div>
                    <div className="qf-top">
                        <div><p className="qf-sub">Re-inquire multiple sellers, compare prices & reduce purchase costs. Find suppliers for your new requirements</p></div>
                    </div>
                    <ol className="qf-steps" aria-label="How it works">
                        <li><i>1</i>Tell us</li>
                        <li><i>2</i>Get quotes</li>
                        <li><i>3</i>Compare</li>
                    </ol>
                </div>

                <form className="qf" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
                    <div className="qf-g">
                        <label className="qf-lb" htmlFor="qf-name">Product</label>
                        <div className="qf-field" data-bad={bad("productName")}>
                            <Search size={20} strokeWidth={2.2} />
                            <input id="qf-name" ref={nameRef} value={form.productName} onChange={(e) => set("productName", e.target.value)}
                                placeholder="What do you want to buy?" aria-invalid={bad("productName")} enterKeyHint="next" />
                            <label className="qf-ph" style={form.images[0] ? { backgroundImage: `url(${form.images[0]})` } : undefined}
                                title={form.images.length ? "Add more photos" : "Add a photo"}>
                                {uploading ? <Loader2 size={18} className="sh-spin" /> : !form.images.length && <Camera size={18} strokeWidth={2.2} />}
                                {form.images.length > 0 && <em>{form.images.length}</em>}
                                <input className="qf-sr" type="file" accept="image/*" multiple disabled={uploading || form.images.length >= MAX_IMAGES} onChange={onFiles} aria-label="Add product photos" />
                                {form.images.length > 0 && !uploading && (
                                    <button type="button" className="qf-phx" aria-label="Remove photos" onClick={(e) => { e.preventDefault(); set("images", []); }}>
                                        <X size={11} strokeWidth={3} />
                                    </button>
                                )}
                            </label>
                        </div>
                        <input className="qf-in" value={form.specifications} onChange={(e) => set("specifications", e.target.value)}
                            placeholder="Size, grade, brand (optional)" aria-label="Product details" />
                    </div>

                    <Reveal open={step >= 2}>
                        <div className="qf-g">
                            <p className="qf-lb">Quantity</p>
                            <div className="qf-r">
                                <div className="qf-qty" data-bad={bad("quantity") || bad("unit")}>
                                    <input
                                        inputMode="decimal"
                                        value={form.quantity}
                                        onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setForm((f) => ({ ...f, quantity: v, recurringQuantity: f.consumptionType === "regular" ? v : f.recurringQuantity })); }}
                                        placeholder="How much?"
                                        aria-label="Total quantity"
                                        aria-invalid={bad("quantity")}
                                    />
                                    <div className="qf-unit">
                                        <select value={form.unit} onChange={(e) => set("unit", e.target.value)} aria-label="Unit" aria-invalid={bad("unit")}>
                                            <option value="">Unit</option>
                                            {(RFQ_UNITS || []).map((o) => <option key={ov(o)} value={ov(o)}>{ol(o)}</option>)}
                                        </select>
                                        <ChevronDown size={14} strokeWidth={2.6} />
                                    </div>
                                </div>
                                <label className="qf-exact" title="Do you want this exact product? Tick for yes, leave empty if similar products are fine.">
                                    <input type="checkbox" checked={!form.acceptEquivalent} onChange={(e) => set("acceptEquivalent", !e.target.checked)} />
                                    <span><b>Want this</b><b>exact product?</b></span>
                                </label>
                            </div>
                        </div>
                    </Reveal>

                    <Reveal open={step >= 3}>
                        <div className="qf-g">
                            <p className="qf-lb">How often do you need it?</p>
                            <div className={`qf-seg${bad("recurringFrequency") ? " bad" : ""}`} role="group" aria-label="How often do you need this?">
                                <button type="button" aria-pressed={freqValue === "one_time"} onClick={() => setFrequency("one_time")}>Once</button>
                                {(FREQ_OPTIONS || []).map((o) => (
                                    <button key={ov(o)} type="button" aria-pressed={freqValue === ov(o)} onClick={() => setFrequency(ov(o))}>{ol(o)}</button>
                                ))}
                            </div>
                        </div>
                    </Reveal>

                    <Reveal open={step >= 4}>
                        <div className="qf-g">
                            <p className="qf-lb">Delivery and sellers</p>
                            <div className="qf-tiles" ref={tilesRef}>
                                <div className={`qf-slot${placeBad ? " bad" : ""}`} onClickCapture={() => setWhereOpen(false)}>
                                    <DeliverToBar variant="tile" />
                                </div>
                                <div className={`qf-slot${bad("supplierLocations") ? " bad" : ""}`}>
                                    <button ref={whereBtnRef} type="button" className="qf-tile" aria-haspopup="true" aria-expanded={whereOpen}
                                        aria-controls="qf-where-menu" onClick={() => setWhereOpen((o) => !o)}>
                                        <i className="qf-ic"><Globe size={17} strokeWidth={2.2} /></i>
                                        <span><small>Quotes from</small><b>{whereText}</b></span>
                                        <ChevronDown size={14} strokeWidth={2.6} style={{ color: "var(--q-mute)" }} />
                                    </button>
                                </div>
                                {whereOpen && (
                                    <div id="qf-where-menu" className="qf-menu" role="group" aria-label="Get prices from sellers in">
                                        {whereOptions.map((o) => (
                                            <button key={o.id} type="button" aria-pressed={where === o.id} onClick={() => chooseWhere(o.id)}>
                                                <span><b>{o.label}</b><small>{o.hint}</small></span>
                                                {where === o.id && <Check size={17} strokeWidth={3} />}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            {where === "custom" && (
                                <div className={`qf-loc${bad("supplierLocations") ? " bad" : ""}`}>
                                    <DispatchingLocationsPicker value={form.supplierLocations} onChange={(v) => set("supplierLocations", v)} />
                                </div>
                            )}
                        </div>
                        <button type="submit" className={`qf-go${sent ? " ok" : ""}`} disabled={submitting || uploading}>
                            {submitting ? <Loader2 size={20} className="sh-spin" />
                                : sent ? <><Check size={20} strokeWidth={3} />Sent to sellers</>
                                    : <>Get prices<span className="qf-go-i"><Send size={15} strokeWidth={2.4} /></span></>}
                        </button>
                    </Reveal>

                    {error && <p className="qf-err" role="alert">{error}</p>}
                </form>

                <div className="qf-foot">
                    <p className="qf-lb">Your requests</p>
                    <div className="qf-strip">
                        <Link className="qf-st w" to="/buy?tab=list&status=approved" state={{ jump: true }} aria-label={`${openCount ?? 0} waiting for prices. Open your list`}>
                            <i><Hourglass size={18} strokeWidth={2.2} /></i>
                            <span><b>{openCount ?? "–"}</b><small>Waiting</small></span>
                            <ChevronRight size={16} strokeWidth={2.6} />
                        </Link>
                        <Link className={`qf-st r${quotesTotal > 0 ? " new" : ""}`} to="/buy?tab=list&status=all" state={{ jump: true }} aria-label={`${quotesTotal ?? 0} prices received. Compare them`}>
                            <i><Inbox size={18} strokeWidth={2.2} /></i>
                            <span><b>{quotesTotal ?? "–"}</b><small>{quotesTotal > 0 ? "To compare" : "Received"}</small></span>
                            <ChevronRight size={16} strokeWidth={2.6} />
                        </Link>
                    </div>
                    <button type="button" className="qf-bulk" onClick={() => setBulkOpen(true)}>
                        <i className="qf-bi"><Upload size={16} strokeWidth={2.4} /></i>Upload bulk requirements
                    </button>
                </div>
            </div>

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