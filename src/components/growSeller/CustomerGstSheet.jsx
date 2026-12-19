// Adds a GST number to a customer saved without one. The GST records replace the name, address and city.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Check, Loader2, BadgeCheck } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { lookupCustomer, attachCustomerGst } from "../../utils/sellerCustomersApi.js";
import useGstCheck from "../../hooks/useGstCheck.js";
import "./customers.css";

export default function CustomerGstSheet({ customer, onClose, onDone }) {
    const { token } = useAuth();
    const [gstin, setGstin] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const closeRef = useRef();
    closeRef.current = () => { if (!busy) onClose?.(); };

    useEffect(() => {
        const { style } = document.body;
        const po = style.overflow;
        style.overflow = "hidden";
        try { window.lenis?.stop?.(); } catch { /* ignore */ }
        const onKey = (e) => { if (e.key === "Escape") closeRef.current(); };
        document.addEventListener("keydown", onKey);
        return () => { style.overflow = po; try { window.lenis?.start?.(); } catch { /* ignore */ } document.removeEventListener("keydown", onKey); };
    }, []);

    const lookup = useCallback((g) => lookupCustomer(token, g), [token]);
    const { look } = useGstCheck(gstin, lookup, { existingMessage: () => "This GST number already belongs to a customer in your list." });
    const d = look.state === "ok" ? look.data : null;

    const apply = async () => {
        if (busy || !d) return;
        setBusy(true); setErr("");
        const res = await attachCustomerGst(token, customer.id, gstin);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't add the GST number.");
        onDone?.(res.message);
    };

    return createPortal(
        <div className="gcu" role="presentation">
            <div className="gcu-ov" onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current(); }}>
                <div className="gcu-sheet" role="dialog" aria-modal="true" aria-label="Add GST number">
                    <div className="gcu-hd">
                        <div className="gcu-ht"><h3>Add GST number</h3><p>{customer.name}</p></div>
                        <button type="button" className="gcu-ib" aria-label="Close" onClick={() => closeRef.current()}><X size={18} /></button>
                    </div>
                    <div className="gcu-bd" data-lenis-prevent>
                        <div className="gcu-f">
                            <label htmlFor="gcu-ag">GST number</label>
                            <div className="gcu-inp">
                                <input id="gcu-ag" value={gstin} maxLength={15} autoFocus placeholder="e.g. 24ABCDE1234F1Z5" autoComplete="off" autoCapitalize="characters"
                                    onChange={(e) => { setGstin(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "")); setErr(""); }} />
                                {look.state === "checking" && <Loader2 size={16} className="gcu-spin" />}
                            </div>
                            <p className="gcu-n">The company name, address and city will be replaced with the GST records. Contacts, notes and past enquiries stay with this customer.</p>
                        </div>
                        {look.state === "error" && <p className="gcu-err" role="alert">{look.error}</p>}
                        {d && (
                            <div className="gcu-card">
                                <div className="gcu-who">
                                    <span className="gcu-av">{(d.name || "?")[0].toUpperCase()}</span>
                                    <div><b>{d.name}</b><small>{[d.gstin, d.location].filter(Boolean).join(" · ")}</small></div>
                                </div>
                                <span className={`gcu-pill ${d.state === "registered" ? "ok" : "warn"}`}><Check size={13} />{d.state === "registered" ? "On BBM Marketplace" : "Not on BBM yet"}</span>
                                {d.addressLine && <p className="gcu-n" style={{ margin: 0 }}>{d.addressLine}</p>}
                            </div>
                        )}
                        {err && <p className="gcu-err" role="alert">{err}</p>}
                    </div>
                    <div className="gcu-ft">
                        <button type="button" className="gcu-btn go blk" disabled={busy || !d} onClick={apply}>
                            {busy ? <Loader2 size={16} className="gcu-spin" /> : <BadgeCheck size={16} />}{busy ? "Saving…" : "Add GST number"}
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}