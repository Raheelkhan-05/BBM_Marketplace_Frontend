import { useCallback, useEffect, useRef, useState } from "react";
import { X, Loader2, Check } from "lucide-react";
import { lookupSalesCustomer, addSalesCustomer } from "../../utils/salesApi.js";
import useGstCheck from "../../hooks/useGstCheck.js";
import { ContactRowsEditor, blankContact, collectContacts } from "./ContactFields.jsx";

const existingMsg = (r) => (r.existingMine ? "You've already added this customer." : "This business is already in your company's customer list.");

export default function SalesAddCustomerSheet({ token, onClose, onAdded }) {
    const [gstin, setGstin] = useState("");
    const [name, setName] = useState("");         // company name: only used when there is no GST number
    const [city, setCity] = useState("");         // typed city: used until the GST records provide one
    const [rows, setRows] = useState(() => [blankContact()]);
    const [touched, setTouched] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const saving = useRef(false);

    useEffect(() => {
        const k = (e) => { if (e.key === "Escape") onClose(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [onClose]);

    const lookup = useCallback((g) => lookupSalesCustomer(token, g), [token]);
    const { look, shapeOk } = useGstCheck(gstin, lookup, { existingMessage: existingMsg });

    const hasGst = gstin.length > 0;
    const partialGst = hasGst && !shapeOk;
    const f = look.state === "ok" ? look.data : null;
    const gstCity = f?.city || "";                               // the GST city replaces anything typed
    const typedName = name.trim();
    const nameOk = typedName.length >= 2;
    const typedCity = city.trim();
    const cityOk = !!gstCity || !typedCity || typedCity.length >= 2;

    // Rows with something typed show their problem at once; the "add a contact" hint waits until the person tried to save.
    const col = collectContacts(rows);
    const errs = { ...col.errors };
    if (col.blank && !touched && rows[0]) delete errs[rows[0].key];

    const ready = (hasGst ? look.state === "ok" : nameOk) && col.ok && cityOk;

    const save = async () => {
        setTouched(true);
        if (!ready || saving.current) return;
        saving.current = true; setBusy(true); setError("");
        let r;
        try {
            r = await addSalesCustomer(token, {
                gstin: hasGst ? gstin : "",
                name: hasGst ? "" : typedName,
                city: gstCity ? "" : typedCity,
                contacts: col.list.map(({ name: n, phone, email }) => ({ name: n, phone, email })),
            });
        } catch { r = { success: false, message: "Couldn't add this customer." }; }
        saving.current = false; setBusy(false);
        if (!r.success) return setError(r.message || "Couldn't add this customer.");
        onAdded(r.message);
    };

    return (
        <div className="gk gk-shade" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="gk-sheet" role="dialog" aria-modal="true" aria-label="Add customer" style={{ maxHeight: "92dvh" }}>
                <div className="gk-sheet-h">
                    <h2>Add customer</h2>
                    <button type="button" className="gk-icbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
                </div>
                <div className="gk-sheet-b">
                    <form className="gs-form" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
                        <div className="gk-field">
                            <label htmlFor="sc-gst">GST number (optional)</label>
                            <input id="sc-gst" className="gk-inp" style={{ textTransform: "uppercase" }} maxLength={15} autoFocus
                                autoCapitalize="characters" spellCheck={false} placeholder="22AAAAA0000A1Z5" value={gstin}
                                onChange={(e) => { setGstin(e.target.value.toUpperCase().replace(/\s/g, "")); setError(""); }} />
                            {look.state === "checking" && <span className="gs-hint" role="status"><Loader2 size={14} className="gk-spin" style={{ verticalAlign: "-2px" }} /> Checking GST number…</span>}
                            {look.state === "error" && <span className="gs-err" role="alert">{look.error}</span>}
                            {partialGst && look.state !== "error" && (
                                gstin.length === 15 || touched
                                    ? <span className="gs-err">Enter all 15 characters of the GST number, or clear it to add without one.</span>
                                    : null
                            )}
                            {!hasGst && <span className="gs-hint">With a GST number we fill in the company name, city and address. Without one, enter the company name below and add the GST number later.</span>}
                        </div>

                        {f && (
                            <div className="gs-found">
                                <b><Check size={15} style={{ verticalAlign: "-2px" }} /> {f.name}</b>
                                <small>{f.state === "registered" ? "On BBM" : "Not on BBM yet"}</small>
                                {f.addressLine && <small>{f.addressLine}</small>}
                            </div>
                        )}

                        {!f && (
                            <div className="gk-field">
                                <label htmlFor="sc-name">Company name{!hasGst && " *"}</label>
                                <input id="sc-name" className="gk-inp" maxLength={160} autoComplete="off" placeholder="Customer's company name"
                                    value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
                                {touched && !hasGst && !nameOk
                                    ? <span className="gs-err" role="alert">Enter the company name, or a GST number.</span>
                                    : <span className="gs-hint">Required when there is no GST number. Adding the GST number later replaces it with the verified name.</span>}
                            </div>
                        )}

                        <div className="gk-field">
                            <label htmlFor="sc-city">City (optional)</label>
                            <input id="sc-city" className="gk-inp" maxLength={60} autoComplete="off" placeholder="e.g. Surat"
                                value={gstCity || city} disabled={!!gstCity}
                                onChange={(e) => { setCity(e.target.value); setError(""); }} />
                            {!cityOk
                                ? <span className="gs-err" role="alert">Enter a valid city name.</span>
                                : <span className="gs-hint">{gstCity ? "Taken from the GST records." : "Enter it until the GST records provide a city. The GST city replaces it."}</span>}
                        </div>

                        <ContactRowsEditor rows={rows} errors={errs} idPrefix="ac"
                            onChange={(next) => { setRows(next); setError(""); }} />
                        <span className="gs-hint">Add at least one contact with a mobile number or an email. The contact person's name is optional, and you can add more contacts any time from the customer card.</span>

                        {error && <p className="gs-err" role="alert">{error}</p>}
                        <button type="submit" className="gk-btn go blk" disabled={!ready || busy}>
                            {busy ? <><Loader2 size={18} className="gk-spin" />Adding…</> : "Add customer"}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}