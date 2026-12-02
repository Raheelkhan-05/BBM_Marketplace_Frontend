// src/components/sales/SalesNewEnquirySheet.jsx
// Start an enquiry or log a call.
//  CUSTOMER: pick one of your existing customers (search) -> or add a new one by GST number / company name + one or more contacts.
//            A contact has an optional person name and a mobile number and/or an email.
//            Every new customer is SAVED with these contacts and city when the enquiry is created (also without a GST number),
//            so next time they can simply be searched and picked with all their contacts. A GST number is only needed to send a quotation.
//            CITY: a new customer's city can be typed. It is used until the GST records provide a city, which then replaces it
//            (a found GST city is shown read-only). Picked customers bring their own city.
//            HISTORY: once a customer is chosen, a collapsed "Past enquiries" list shows what they asked for before.
//  TYPE:     "Enquiry" (the customer asked for a product / price) or "Cold call / other" (no enquiry yet).
//    Enquiry   -> tag a product from your company catalog (locked afterwards) or type its name, plus the quantity.
//                 If the customer already has an open (or very recent) enquiry for the same product, the server answers
//                 409 "duplicate": the existing ones are shown and the person confirms with "Create anyway".
//    Cold call -> a free text note about what happened. The product can be added later from the thread.
// `initialCustomer` pre-selects a customer (used from the Customers page).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, BadgeCheck, UserPlus, PhoneCall, MessageSquareText, AlertTriangle } from "lucide-react";
import { createThread } from "../../utils/salesThreadApi.js";
import { fetchSalesCustomers } from "../../utils/salesApi.js";
import { useSheetBehavior, useGstLookup } from "../../hooks/useSalesSheet.js";
import { GSTIN_RE, cleanGstin, initialOf } from "./salesThreadFmt.js";
import { ContactRowsEditor, blankContact, collectContacts } from "./ContactFields.jsx";
import { SearchList, useDebounced, useRemoteList, useProductForm, ProductFields, LIST_PAGE } from "./SalesProductFields.jsx";
import SalesEnquiryHistory, { HistoryRows } from "./SalesEnquiryHistory.jsx";
import "./sales-threads.css";
import "../orderBook/order-book.css";
import "./sales-threads.cold.css";
import "./sales-history.css";

const NOTE_MAX = 4000;
const QUICK_NOTES = ["Didn't pick up", "Call back later", "Not interested", "Interested, will share requirement", "Need to Visit", "Follow-up Required"];
const blankCustomer = { mode: "pick", picked: null, gstin: "", name: "", city: "", fromGst: false };
const justContact = ({ name, phone, email }) => ({ name, phone, email });

// "Ravi · 98xxxxxx · a@b.com" for one contact, "3 contacts" for several.
const contactsLine = (list) => {
    if (!list?.length) return "";
    return list.length > 1 ? `${list.length} contacts` : [list[0].name, list[0].phone, list[0].email].filter(Boolean).join(" · ");
};

export default function SalesNewEnquirySheet({ token, onClose, onCreated, initialCustomer = null }) {
    useSheetBehavior(onClose);
    const [c, setC] = useState(() => (initialCustomer ? { ...blankCustomer, mode: "picked", picked: initialCustomer } : blankCustomer));
    const [rows, setRows] = useState(() => [blankContact()]);   // new customer: the contacts typed
    const [kind, setKind] = useState("enquiry");     // enquiry | cold_call
    const [note, setNote] = useState("");
    const [cSearch, setCSearch] = useState("");
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [formErr, setFormErr] = useState("");
    const [dup, setDup] = useState(null);            // existing enquiries the server found for this customer + product
    const dupRef = useRef(null);
    const gst = useGstLookup(token);

    // Any edit clears the error and the duplicate warning (the next save checks again).
    const touch = useCallback(() => { setFormErr(""); setDup(null); }, []);
    const patchC = (patch) => { setC((s) => ({ ...s, ...patch })); touch(); };
    const form = useProductForm(token, { enabled: kind === "enquiry", onTouch: touch });
    const cold = kind === "cold_call";

    useEffect(() => { if (dup) dupRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [dup]);

    // The city found in the GST records (shown read-only, and it replaces any typed city).
    const gstCity = c.mode === "new" && gst.status === "ok" ? gst.city || "" : "";

    // Whose past enquiries to show: the picked customer, or a new customer once a full GST number is typed.
    const histGstin = c.mode === "picked" ? (c.picked?.gstin || "")
        : c.mode === "new" && GSTIN_RE.test(cleanGstin(c.gstin)) ? cleanGstin(c.gstin) : "";
    const histName = c.mode === "picked" && !histGstin ? (c.picked?.name || "") : "";

    // ---- customers (the salesperson's own customers, same list as the Customers tab) ----
    const dCq = useDebounced(cSearch);
    const custList = useRemoteList(
        useCallback((q, offset) => fetchSalesCustomers(token, { q, filter: "all", limit: LIST_PAGE, offset }), [token]),
        dCq, c.mode === "pick", (i) => i.id,
    );

    // New customer: as soon as a full GST number is typed, the company name is fetched from it.
    useEffect(() => {
        if (c.mode !== "new") return undefined;
        const g = cleanGstin(c.gstin);
        if (!GSTIN_RE.test(g)) { gst.reset(); return undefined; }
        let live = true;
        gst.run(g).then((name) => { if (live && name) setC((s) => ({ ...s, name, fromGst: true })); });
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [c.gstin, c.mode]);

    const pickCustomer = (cu) => { setC({ ...blankCustomer, mode: "picked", picked: cu }); setErrors((e) => ({ ...e, customer: undefined })); touch(); };
    const startNew = () => { setC({ ...blankCustomer, mode: "new" }); setRows([blankContact()]); touch(); };
    const backToSearch = () => { setC({ ...blankCustomer }); setRows([blankContact()]); gst.reset(); touch(); };
    const changeRows = (next) => { setRows(next); setErrors((e) => ({ ...e, rows: undefined })); touch(); };

    const chooseKind = (k) => { setKind(k); setErrors({}); touch(); };
    const addQuick = (t) => { setNote((n) => (n.trim() ? `${n.trim()}\n${t}` : t).slice(0, NOTE_MAX)); setErrors((e) => ({ ...e, note: undefined })); touch(); };

    const validateCustomer = () => {
        const e = {};
        if (c.mode === "pick") e.customer = "Choose a customer, or add a new one.";
        if (c.mode === "new") {
            const g = cleanGstin(c.gstin);
            if (g && !GSTIN_RE.test(g)) e.gstin = "Enter all 15 characters of the GST number, or clear it.";
            if (!g && !c.name.trim()) e.name = "Enter the GST number or the company name.";
            if (!gstCity && c.city.trim() && c.city.trim().length < 2) e.city = "Enter a valid city name.";
            const col = collectContacts(rows);
            if (!col.blank && !col.ok) e.rows = col.errors;   // contacts are optional, but a typed one must be valid
        }
        return e;
    };

    // confirm = true: the person saw the duplicate warning and chose "Create anyway".
    const submit = async (confirm = false) => {
        if (busy) return;
        const ce = validateCustomer();
        const ne = {};
        let productOk = true;
        if (cold) { if (note.trim().length < 2) ne.note = "Write a short note about the call."; }
        else productOk = form.check();
        setErrors({ ...ce, ...ne });
        if (Object.keys(ce).length || Object.keys(ne).length || !productOk) return;

        const cu = c.mode === "picked"
            ? { customerGstin: c.picked.gstin || "", customerName: c.picked.name || "", customerCity: c.picked.city || "", contacts: (c.picked.contacts || []).map(justContact) }
            : { customerGstin: cleanGstin(c.gstin), customerName: c.name.trim(), customerCity: gstCity || c.city.trim(), contacts: collectContacts(rows).list.map(justContact) };

        const payload = cold
            ? { ...cu, kind: "cold_call", note: note.trim() }
            : { ...cu, kind: "enquiry", ...form.payload(), ...(confirm ? { confirmDuplicate: true } : {}) };

        setBusy(true); setFormErr("");
        const res = await createThread(token, payload);
        setBusy(false);
        if (!res.success) {
            if (res.code === "duplicate" && res.existing?.length) { setDup(res.existing); return; }
            return setFormErr(res.message || (cold ? "Couldn't log this call. Please try again." : "Couldn't create the enquiry. Please try again."));
        }
        onCreated?.(res.thread);
    };

    const gstHint = gst.status === "loading" ? "Finding the company…"
        : gst.status === "ok" ? "Company name filled from the GST number."
            : gst.status === "fail" ? "Couldn't find this GST number. Type the company name below." : "Optional. We fill in the company name from it.";

    const cityHint = gstCity ? "Taken from the GST records."
        : gst.status === "loading" ? "Checking the GST records…"
            : "Optional. Lets you filter your enquiries by city. The GST city replaces this once we find one.";

    const picked = c.picked;

    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
            <div className="st-sheet" role="dialog" aria-modal="true" aria-label="New enquiry">
                <div className="st-sh-h">
                    <div><h2>New enquiry</h2><p>Only you and your team admin can see it.</p></div>
                    <button type="button" className="st-ib" aria-label="Close" onClick={onClose}><X size={18} /></button>
                </div>

                <div className="st-sh-b" data-lenis-prevent>
                    {/* ------------------------------ customer ------------------------------ */}
                    <p className="st-sec">Customer</p>

                    {c.mode === "picked" && picked && (
                        <div className="st-sel">
                            <span className="st-av">{initialOf(picked.name)}</span>
                            <span className="st-prod-t">
                                <b>{picked.name}</b>
                                <small>{picked.gstin ? `GSTIN ${picked.gstin}` : "No GST number yet"}</small>
                                {picked.city && <small>{picked.city}</small>}
                                <small>{contactsLine(picked.contacts) || "No contact saved yet. You can add one in the thread."}</small>
                            </span>
                            <button type="button" className="st-lnk" onClick={backToSearch}>Change</button>
                        </div>
                    )}

                    {c.mode === "pick" && (
                        <>
                            <SearchList label="Search your customers" placeholder="Search your customers by name, GST number or contact"
                                value={cSearch} onChange={setCSearch} list={custList} keyOf={(i) => i.id}
                                empty={custList.notReady ? "Your company isn't set up to sell yet." : dCq ? "No customer matches your search." : "You have no customers yet."}
                                renderRow={(i) => (
                                    <button type="button" className="st-prod pick" onClick={() => pickCustomer(i)}>
                                        <span className="st-av">{initialOf(i.name)}</span>
                                        <span className="st-prod-t">
                                            <b>{i.name}</b>
                                            <small>{[i.gstin ? `GSTIN ${i.gstin}` : "No GST number yet", i.city || null, i.status === "active" ? "On BBM" : null].filter(Boolean).join(" · ")}</small>
                                            {i.contacts?.length > 0 && <small>{contactsLine(i.contacts)}</small>}
                                        </span>
                                    </button>
                                )} />
                            <button type="button" className="st-btn st-full st-new" onClick={startNew}>
                                <UserPlus size={16} />Customer not listed? Add a new one
                            </button>
                            {errors.customer && <p className="st-err" style={{ marginTop: 6 }}>{errors.customer}</p>}
                        </>
                    )}

                    {c.mode === "new" && (
                        <>
                            <div className="st-f">
                                <label htmlFor="ne-gst">GST number</label>
                                <div className="st-inw">
                                    <input id="ne-gst" className="st-in" value={c.gstin} maxLength={15} autoCapitalize="characters" autoComplete="off"
                                        placeholder="e.g. 24ABCDE1234F1Z5" onChange={(e) => patchC({ gstin: cleanGstin(e.target.value) })} />
                                    {gst.status === "loading" && <Loader2 size={16} className="st-spin st-inw-i" />}
                                    {gst.status === "ok" && <BadgeCheck size={18} className="st-inw-i ok" />}
                                </div>
                                <p className={`st-hint${gst.status === "fail" ? " warn" : ""}`}>{errors.gstin ? <span className="st-err">{errors.gstin}</span> : gstHint}</p>
                            </div>

                            <div className="st-f">
                                <label htmlFor="ne-name">Company name {!cleanGstin(c.gstin) && "*"}</label>
                                <input id="ne-name" className="st-in" value={c.name} placeholder="Customer's company name"
                                    onChange={(e) => patchC({ name: e.target.value, fromGst: false })} />
                                {c.fromGst && <p className="st-hint">From the GST records. The saved name always comes from the GST number.</p>}
                                {errors.name && <p className="st-err">{errors.name}</p>}
                            </div>

                            <div className="st-f">
                                <label htmlFor="ne-city">City</label>
                                <input id="ne-city" className="st-in" value={gstCity || c.city} maxLength={60} autoComplete="off"
                                    disabled={!!gstCity} placeholder="e.g. Surat"
                                    onChange={(e) => { patchC({ city: e.target.value }); setErrors((x) => ({ ...x, city: undefined })); }} />
                                <p className="st-hint">{errors.city ? <span className="st-err">{errors.city}</span> : cityHint}</p>
                            </div>

                            <p className="st-sec">Contacts (optional)</p>
                            <ContactRowsEditor rows={rows} onChange={changeRows} errors={errors.rows || {}} idPrefix="ne-c" />
                            <p className="st-hint">Add everyone you deal with: the person's name is optional, but each contact needs a mobile number or an email. This customer is saved to your customers with these contacts, so next time you can just search for them and pick them. You need the GST number and at least one contact to send a quotation.</p>
                            <button type="button" className="st-lnk" onClick={backToSearch}>Search my customers instead</button>
                        </>
                    )}

                    {/* what this customer asked for before (collapsed; hidden when there is nothing) */}
                    {(histGstin || histName) && (
                        <SalesEnquiryHistory key={histGstin || histName} token={token} gstin={histGstin} name={histName} newTab />
                    )}

                    {/* ------------------------------ type ------------------------------ */}
                    <p className="st-sec">What is this about?</p>
                    <div className="st-kind" role="radiogroup" aria-label="Type">
                        <button type="button" role="radio" aria-checked={!cold} onClick={() => chooseKind("enquiry")}>
                            <b><MessageSquareText size={15} />Enquiry</b>
                            <small>The customer asked for a product or a price</small>
                        </button>
                        <button type="button" role="radio" aria-checked={cold} onClick={() => chooseKind("cold_call")}>
                            <b><PhoneCall size={15} />Cold call / other</b>
                            <small>No enquiry yet. Log what happened</small>
                        </button>
                    </div>

                    {cold && (
                        <>
                            <div className="st-f" style={{ marginTop: 12 }}>
                                <label htmlFor="ne-note">Call notes *</label>
                                <textarea id="ne-note" className="st-in" rows={5} maxLength={NOTE_MAX} value={note}
                                    placeholder="Write anything: who you spoke to, what they said, when to call back…"
                                    onChange={(e) => { setNote(e.target.value); setErrors((x) => ({ ...x, note: undefined })); touch(); }} />
                                {errors.note && <p className="st-err">{errors.note}</p>}
                            </div>
                            <div className="st-qchips" aria-label="Quick notes">
                                {QUICK_NOTES.map((t) => <button key={t} type="button" onClick={() => addQuick(t)}>{t}</button>)}
                            </div>
                            <p className="st-hint" style={{ marginTop: 8 }}>This becomes the first message of the thread. You can add the product later from the thread, before sending a quotation.</p>
                        </>
                    )}

                    {!cold && <ProductFields form={form} idPrefix="ne" />}

                    {/* duplicate warning: shown after Create enquiry when the same product is already open / recent for this customer */}
                    {dup && (
                        <div className="eh-dup" role="alert" ref={dupRef}>
                            <p className="eh-dup-h">
                                <AlertTriangle size={16} aria-hidden="true" />
                                {dup.some((d) => d.state === "open")
                                    ? "This customer already has an open enquiry for this product."
                                    : "A recent enquiry for this product already exists for this customer."}
                            </p>
                            <HistoryRows items={dup} newTab />
                            <p className="eh-dup-f">If this is a new requirement, tap Create anyway. Otherwise open the existing enquiry and add an update there.</p>
                        </div>
                    )}
                </div>

                <div className="st-sh-f">
                    {formErr && <p className="st-err st-ferr" role="alert">{formErr}</p>}
                    <button type="button" className="st-btn" disabled={busy} onClick={onClose}>Cancel</button>
                    <button type="button" className="st-btn pri" disabled={busy || gst.status === "loading"} onClick={() => submit(!!dup)}>
                        {busy ? <Loader2 size={16} className="st-spin" /> : null}{cold ? "Submit" : dup ? "Create anyway" : "Create enquiry"}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}