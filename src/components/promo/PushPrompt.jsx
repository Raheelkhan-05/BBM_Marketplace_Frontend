// PushPrompt.jsx — mount <PushPromptHost city state /> once in the buyer layout. Then call askForPush("order_placed")
// right after a buyer places an order or saves a product. It asks at most once every 14 days, never on first page load.
import { useCallback, useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { enablePush, markAsked, refreshPush, shouldAskPush, syncPromoProfile } from "../../utils/promoClient.js";
import "./promo-prompt.css";

export function askForPush(trigger = "manual") {
    try { window.dispatchEvent(new CustomEvent("bbm:ask-push", { detail: { trigger } })); } catch { /* ignore */ }
}

const COPY = {
    order_placed: "Get updates and offers from sellers you buy from.",
    saved_product: "Want to know when sellers offer a deal on products like this?",
    manual: "Get deal alerts from BBM sellers. At most one a day.",
};

export default function PushPromptHost({ city, state }) {
    const { token } = useAuth();
    const [open, setOpen] = useState(null); // trigger name
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");

    useEffect(() => {
        if (!token) return;
        syncPromoProfile(token, { city, state });
        refreshPush(token);
    }, [token, city, state]);

    const onAsk = useCallback((e) => { if (token && shouldAskPush()) setOpen(e.detail?.trigger || "manual"); }, [token]);
    useEffect(() => {
        window.addEventListener("bbm:ask-push", onAsk);
        return () => window.removeEventListener("bbm:ask-push", onAsk);
    }, [onAsk]);

    if (!open) return null;
    const close = () => { markAsked(); setOpen(null); setMsg(""); };
    const allow = async () => {
        setBusy(true);
        const r = await enablePush(token);
        setBusy(false);
        markAsked();
        if (r.ok) { setMsg("Done. You will get deal alerts."); setTimeout(() => setOpen(null), 1500); }
        else setMsg(r.reason === "denied" ? "Notifications are blocked in your browser settings." : "We could not turn this on. Please try again later.");
    };

    return (
        <div className="pp-wrap" role="dialog" aria-label="Deal alerts" aria-live="polite">
            <div className="pp-card">
                <button type="button" className="pp-x" aria-label="Not now" onClick={close}><X size={16} aria-hidden="true" /></button>
                <span className="pp-ico" aria-hidden="true"><Bell size={20} /></span>
                <div className="pp-body">
                    <b>Turn on deal alerts?</b>
                    <p>{msg || COPY[open] || COPY.manual}</p>
                    <small>At most 1 a day and 3 a week, never at night. You can turn them off any time.</small>
                </div>
                {!msg && (
                    <div className="pp-actions">
                        <button type="button" className="pp-btn ghost" onClick={close}>Not now</button>
                        <button type="button" className="pp-btn" disabled={busy} onClick={allow}>{busy ? "Please wait…" : "Allow"}</button>
                    </div>
                )}
            </div>
        </div>
    );
}