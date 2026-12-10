// src/components/save/SaveRfqSummary.jsx
// Top block of /buy for logged-in buyers: RFQ title, the two summary tiles (Open RFQs / Quotes received),
// "Add to my price list", Bulk upload and Explore products. Same markup and classes as SaveHomePage, so it
// looks identical. Counts refresh live when a seller sends a quote (useRfqLive).
//
// "Add to my price list" opens the wizard on /buy/rfq (SaveHomePage already reads ?new=1).
// The tiles open the full RFQ page.
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Send, ArrowRight, Upload } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import useRfqLive from "../../hooks/useRfqLive.js";
import RfqBulkUploadModal from "../rfq/RfqBulkUploadModal.jsx";
import { fetchRfqList } from "../../utils/rfqApi.js";
import { MENU_ROUTES } from "../menuItems.js";

const quoteCountOf = (item) =>
    Number(item.quotesCount ?? item.quoteCount ?? (Array.isArray(item.quotes) ? item.quotes.length : 0)) || 0;

export default function SaveRfqSummary() {
    const nav = useNavigate();
    const { token } = useAuth();
    const [openCount, setOpenCount] = useState(null);
    const [quotesTotal, setQuotesTotal] = useState(null);
    const [bulkOpen, setBulkOpen] = useState(false);
    const [tick, setTick] = useState(0);
    const [toast, setToast] = useState("");

    useEffect(() => {
        if (!token) return undefined;
        let live = true;
        // Open = live to suppliers (status approved), same as the Live filter on the RFQ page.
        fetchRfqList(token, { scope: "mine", q: "", status: "approved", limit: 1, offset: 0 })
            .then((r) => { if (live) setOpenCount(r?.success ? r.total ?? 0 : null); })
            .catch(() => { if (live) setOpenCount(null); });
        // Quotes: the server's total across all enquiries; falls back to summing the first page.
        fetchRfqList(token, { scope: "mine", q: "", status: "", limit: 30, offset: 0 })
            .then((r) => {
                if (!live || !r?.success) return;
                setQuotesTotal(r.quotesTotal ?? (r.items || []).reduce((s, it) => s + quoteCountOf(it), 0));
            })
            .catch(() => { });
        return () => { live = false; };
    }, [token, tick]);

    useRfqLive(useCallback(() => setTick((t) => t + 1), []), { enabled: !!token });

    useEffect(() => {
        if (!toast) return undefined;
        const t = setTimeout(() => setToast(""), 2600);
        return () => clearTimeout(t);
    }, [toast]);

    const openRfqs = () => nav("/buy/rfq");
    const startPost = () => nav("/buy/rfq?new=1");

    return (
        <section className="sh-wd" aria-labelledby="buy-rfq-title" style={{ paddingInline: 0 }}>
            <div className="sh-sec" style={{ marginTop: 18 }}>
                <div>
                    <h2 id="buy-rfq-title" className="sh-pt" style={{ fontWeight: 900 }}>Get the best price</h2>
                    <p className="sh-sub" style={{ marginTop: 4 }}>Tell us what you need. Sellers send you their price.</p>
                </div>
            </div>

            <div className="sh-kp">
                <button type="button" style={{ "--a": "var(--or)" }} onClick={openRfqs}>
                    <b>{openCount ?? "–"}</b><span>Waiting for prices</span>
                </button>
                <button type="button" style={{ "--a": "var(--bl)" }} onClick={openRfqs}>
                    <b>{quotesTotal ?? "–"}</b><span>Prices received</span>
                </button>
            </div>

            <div className="sh-act">
                <button type="button" className="sh-post" onClick={startPost}>
                    <span className="pi"><Send size={22} strokeWidth={2.4} /></span>
                    <span className="tx">
                        <b>What do you want to buy?</b>
                        <small>Add the product and quantity. Sellers reply with their best price.</small>
                    </span>
                    <ArrowRight className="ar" size={22} />
                </button>
                <button type="button" className="sh-btn" onClick={() => setBulkOpen(true)}><Upload size={17} />Add many products at once</button>
                <Link className="sh-btn" to={MENU_ROUTES.home}>Browse products<ArrowRight size={17} /></Link>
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