// src/components/save/PriceListRow.jsx
// One enquiry in "My price list": summary card + quotes panel.
import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Clock, ExternalLink, Info, MapPin, Package, Pencil, Share2, ShoppingCart, Truck, XCircle } from "lucide-react";
import { STATUS_LABEL } from "./SaveEnquiryInfoModal.jsx";
import { inr, etaText, validText } from "../../utils/rfqQuoteFmt.js";
import { fmtNum, timeAgo } from "../../utils/rfqUtils.js";

const STATUS_TONE = {
    pending_review: "bg-[#FFF6CC] text-[#7A5B00]",
    approved: "bg-[#E4F5EC] text-[#12794A]",
    rejected: "bg-[#FDECE6] text-[#C23A0B]",
    closed: "bg-[#EEF1F2] text-[#52686F]",
};

const title = (s) => String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const money = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: n < 10 ? 4 : 2 });

// Price per single unit (incl. GST); null when it can't be worked out.
const unitPrice = (q, units) => {
    for (const k of ["pricePerUnit", "price_per_unit", "unitPrice", "perUnitPrice"]) {
        if (Number(q[k]) > 0) return Number(q[k]);
    }
    return Number(q.total) > 0 && units > 0 ? Number(q.total) / units : null;
};

function Fact({ Icon, children }) {
    return <span className="inline-flex items-center gap-1"><Icon className="h-3.5 w-3.5" />{children}</span>;
}

function Quote({ q, unit, units, best }) {
    const each = unitPrice(q, units);
    const place = [q.city, q.state].filter(Boolean).join(", ");
    const product = [q.productName, q.brandName].filter(Boolean).join(", ");
    return (
        <li className={`rounded-2xl border bg-white p-3 ${best ? "border-[#22A06B] ring-1 ring-[#22A06B]" : "border-[#DCE6E9]"}`}>
            {best && <p className="mb-1.5 text-[12px] font-extrabold text-[#12794A]">Lowest price</p>}
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[14.5px] font-extrabold text-[#08222B]">{q.sellerName || "Supplier"}</p>
                    {product && <p className="text-[12px] font-medium text-[#52686F]">{product}</p>}
                    {place && <p className="text-[12px] font-medium text-[#52686F]"><Fact Icon={MapPin}>{place}</Fact></p>}
                </div>
                <div className="shrink-0 text-right">
                    <p className="text-[18px] font-extrabold tabular-nums text-[#08222B]">{each ? money(each) : inr(q.price)}</p>
                    <p className="text-[11px] font-semibold text-[#52686F]">per {each ? unit : "pack"}, incl. GST</p>
                    <p className="text-[12px] font-bold text-[#08222B]">Total {inr(q.total)}</p>
                </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] font-semibold text-[#52686F]">
                {q.moq != null && <Fact Icon={Package}>MOQ {fmtNum(q.moq)}</Fact>}
                {q.deliveryDays != null && <Fact Icon={Clock}>{etaText(q)}</Fact>}
                {q.freightIncluded != null && <Fact Icon={Truck}>{q.freightIncluded ? "Freight included" : "Freight extra"}</Fact>}
                <span>{validText(q)}</span>
            </div>
            {q.submissionId && (
                <Link to={`/p/${q.submissionId}`} className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl bg-[#F4511E] text-[13.5px] font-extrabold text-white active:scale-[0.98]">
                    <ShoppingCart className="h-4 w-4" />Buy this product
                </Link>
            )}
        </li>
    );
}

function Action({ Icon, label, onClick }) {
    return (
        <button type="button" onClick={onClick} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#DCE6E9] bg-white px-3.5 text-[12.5px] font-bold text-[#08222B] active:scale-95">
            <Icon className="h-4 w-4" />{label}
        </button>
    );
}

export default function PriceListRow({ item, isOpen, onToggle, onInfo, onOpenPage, onShare, onEdit, onClose, onZoom }) {
    const [showAll, setShowAll] = useState(false);
    const sales = item.source === "sales";
    const units = Math.round((Number(item.quantity) || 0) * (Number(item.packSize) || 1) * 1e6) / 1e6;
    const quotes = (Array.isArray(item.quotes) ? [...item.quotes] : [])
        .sort((a, b) => (unitPrice(a, units) ?? Infinity) - (unitPrice(b, units) ?? Infinity));
    const salesQuotes = item.salesQuotes || [];
    const count = sales ? salesQuotes.length : Number(item.quotesCount ?? item.quoteCount ?? quotes.length) || 0;
    const best = quotes.length ? unitPrice(quotes[0], units) : null;
    const name = title(item.productName) || (sales ? "Sales enquiry" : "Untitled product");
    const images = (item.images || []).filter(Boolean);
    const status = sales && item.status === "approved" ? "Open" : STATUS_LABEL[item.status] || item.status;

    const summary = best ? `Best ${money(best)} per ${item.unit}`
        : count ? `${count} quote${count === 1 ? "" : "s"} received`
            : item.status === "pending_review" ? "Our team is checking this"
                : item.status === "rejected" ? "Needs your changes"
                    : item.status === "closed" ? "Closed" : "Waiting for quotes";

    const empty = item.status === "pending_review" ? "Suppliers can quote once our team approves this."
        : item.status === "closed" ? "Suppliers can no longer send quotes."
            : count ? "Open the enquiry page to compare quotes." : "Quotes will appear here as soon as suppliers send them.";

    return (
        <article className={`overflow-hidden rounded-2xl bg-white ${isOpen ? "border-[#1E78D6]" : "border-[#DCE6E9]"}`}>
            <div className="flex gap-3 p-3">
                <button
                    type="button"
                    disabled={!images.length}
                    onClick={() => onZoom(images, 0, name)}
                    aria-label={`View image of ${name}`}
                    className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#F2F7F8] text-[22px] font-extrabold text-[#0F63B5]"
                >
                    {images.length ? <img src={images[0]} alt="" loading="lazy" className="h-full w-full object-cover" /> : name[0]}
                </button>
                <button type="button" aria-expanded={isOpen} onClick={onToggle} className="min-w-0 flex-1 text-left">
                    <span className="block break-words text-[15px] font-extrabold leading-snug text-[#08222B]">{name}</span>
                    {units > 0 && <span className="mt-0.5 block text-[13px] font-bold text-[#08222B]">{fmtNum(units)} {item.unit}</span>}
                    {sales && <span className="block text-[12px] text-[#52686F]">For {item.customerName || item.customerGstin || "customer"}</span>}
                    <span className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${STATUS_TONE[item.status] || STATUS_TONE.closed}`}>{status}</span>
                        <span className="text-[11.5px] font-medium text-[#52686F]">{timeAgo(item.createdAt || item.publishedAt)}</span>
                    </span>
                </button>
            </div>

            <button type="button" aria-expanded={isOpen} onClick={onToggle} className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left ${count ? "bg-[#E4F5EC] text-[#12794A]" : "bg-[#F2F7F8] text-[#52686F]"}`}>
                <span className="text-[13px] font-extrabold">{summary}</span>
                <span className="flex shrink-0 items-center gap-1 text-[12px] font-bold">
                    {count > 0 ? `${count} quote${count === 1 ? "" : "s"}` : "View"}
                    <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </span>
            </button>

            <AnimatePresence initial={false}>
                {isOpen && (
                    <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.25, ease: "easeInOut" }} className="overflow-hidden">
                        <div className="border-t border-[#DCE6E9] bg-[#F8FAFB] p-3">
                            {item.status === "rejected" && item.reviewNote && <p className="mb-2 rounded-xl bg-[#FDECE6] p-3 text-[13px] font-bold text-[#C23A0B]">{item.reviewNote}</p>}

                            {sales ? (
                                <ul className="space-y-2">
                                    {salesQuotes.map((q) => (
                                        <li key={q.id} className="flex justify-between gap-3 rounded-2xl border border-[#DCE6E9] bg-white p-3 text-[13px] font-bold text-[#08222B]">
                                            <span>Quotation, {q.itemsCount} item{q.itemsCount === 1 ? "" : "s"}
                                                <small className="block font-medium text-[#52686F]">{timeAgo(q.createdAt)}{q.channels?.length ? ` via ${q.channels.join(", ")}` : ""}</small>
                                            </span>
                                            <span className="text-[16px] font-extrabold">{inr(q.total)}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <ul className="space-y-2">
                                    {(showAll ? quotes : quotes.slice(0, 3)).map((q, i) => (
                                        <Quote key={q.id ?? i} q={q} unit={item.unit} units={units} best={i === 0 && quotes.length > 1 && !!best} />
                                    ))}
                                </ul>
                            )}

                            {!sales && quotes.length > 3 && (
                                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 h-10 w-full text-[13px] font-extrabold text-[#0F63B5]">
                                    {showAll ? "Show fewer" : `Show all ${quotes.length} quotes`}
                                </button>
                            )}
                            {(sales ? !salesQuotes.length : !quotes.length) && (
                                <p className="py-2 text-center text-[13px] font-semibold text-[#52686F]">{sales ? "No quotations sent yet." : empty}</p>
                            )}

                            <div className="mt-3 flex flex-wrap gap-2">
                                <Action Icon={Info} label="Details" onClick={onInfo} />
                                {!sales && <Action Icon={ExternalLink} label="Enquiry page" onClick={onOpenPage} />}
                                {!sales && item.status === "approved" && <Action Icon={Share2} label="Share" onClick={onShare} />}
                                {!sales && ["pending_review", "rejected"].includes(item.status) && <Action Icon={Pencil} label={item.status === "rejected" ? "Fix and resubmit" : "Edit"} onClick={onEdit} />}
                                {["pending_review", "approved"].includes(item.status) && <Action Icon={XCircle} label="Close" onClick={onClose} />}
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </article>
    );
}