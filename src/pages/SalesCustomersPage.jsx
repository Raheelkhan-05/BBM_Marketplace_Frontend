import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { UserPlus, MapPin, Receipt, StickyNote, ChevronRight, Search, X, Plus, Loader2, BadgeCheck } from "lucide-react";
import useGstCheck from "../hooks/useGstCheck.js";
import { useAuth } from "../context/AuthContext.jsx";
import useInfiniteScrollSentinel from "../hooks/useInfiniteScrollSentinel";
import useSalesRealtime from "../hooks/useSalesRealtime.js";
import { fetchSalesCustomers, setCustomerCity, lookupSalesCustomer, attachSalesCustomerGst } from "../utils/salesApi.js";
import { toTitleCase } from "../components/growSeller/sellerHelpers.js";
import SalesAddCustomerSheet from "../components/sales/SalesAddCustomerSheet.jsx";
import SalesNewEnquirySheet from "../components/sales/SalesNewEnquirySheet.jsx";
import SalesEnquiryHistory from "../components/sales/SalesEnquiryHistory.jsx";
import CustomerNotesSheet from "../components/sales/CustomerNotesSheet.jsx";
import { ContactManager } from "../components/sales/ContactFields.jsx";
import "../components/sales/sales-city.css";
import "../components/growSeller/customer-gst.css";

const PAGE = 12;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const mergeUnique = (prev, inc) => { const s = new Set(prev.map((i) => i.id)); return [...prev, ...inc.filter((i) => !s.has(i.id))]; };

// The customer's city. From the GST records it is read-only; otherwise it can be typed (and is replaced by the GST city later).
function CityLine({ c, token, say, onCity }) {
    const [edit, setEdit] = useState(false);
    const [val, setVal] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");

    const open = () => { setVal(c.city || ""); setErr(""); setEdit(true); };
    const save = async () => {
        if (busy) return;
        const v = val.trim();
        if (v && v.length < 2) return setErr("Enter a valid city name.");
        setBusy(true); setErr("");
        const r = await setCustomerCity(token, c.id, v);
        setBusy(false);
        if (!r.success) return setErr(r.message || "Couldn't save the city.");
        onCity(c.id, r.city || null);
        setEdit(false);
        say?.(r.message);
    };
    const onKey = (e) => {
        if (e.key === "Enter") { e.preventDefault(); save(); }
        if (e.key === "Escape") setEdit(false);
    };

    if (edit) {
        return (
            <div className="ct-ed">
                <div className="ct-ed-r">
                    <input className="ct-in" value={val} maxLength={60} autoFocus autoComplete="off" placeholder="City, e.g. Surat" aria-label="City"
                        onChange={(e) => { setVal(e.target.value); setErr(""); }} onKeyDown={onKey} />
                    <button type="button" className="ct-btn" disabled={busy} onClick={() => setEdit(false)}>Cancel</button>
                    <button type="button" className="ct-btn pri" disabled={busy} onClick={save}>{busy ? <Loader2 size={14} className="gk-spin" /> : "Save"}</button>
                </div>
                {err && <p className="ct-err" role="alert">{err}</p>}
            </div>
        );
    }
    if (c.city) {
        return (
            <div className="ct-line">
                <span className="ct-loc" title={c.cityFromGst ? "From the GST records" : "Added by you"}><MapPin size={12} aria-hidden="true" />{c.city}</span>
                {!c.cityFromGst && <button type="button" className="ct-lnk" onClick={open}>Edit</button>}
            </div>
        );
    }
    return (
        <div className="ct-line">
            <span className="ct-loc none"><MapPin size={12} aria-hidden="true" />City not set</span>
            <button type="button" className="ct-lnk" onClick={open}>Add city</button>
        </div>
    );
}

// A customer saved without a GST number can get one later. The GST records then replace the name, city and address.
function GstLine({ c, token, say, onGst }) {
    const [edit, setEdit] = useState(false);
    const [val, setVal] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const lookup = useCallback((g) => lookupSalesCustomer(token, g), [token]);
    const { look } = useGstCheck(val, lookup, {
        enabled: edit,
        existingMessage: (r) => (r.existingMine ? "You've already added a customer with this GST number." : "This GST number is already in your company's customer list."),
    });
    const f = look.state === "ok" ? look.data : null;

    const open = () => { setVal(""); setErr(""); setEdit(true); };
    const save = async () => {
        if (busy || !f) return;
        setBusy(true); setErr("");
        const r = await attachSalesCustomerGst(token, c.id, val);
        setBusy(false);
        if (!r.success) return setErr(r.message || "Couldn't add the GST number.");
        onGst(r.customer);
        say?.(r.message);
    };
    const onKey = (e) => {
        if (e.key === "Enter") { e.preventDefault(); save(); }
        if (e.key === "Escape") setEdit(false);
    };

    if (!edit) {
        return (
            <div className="cstmr-gst-line">
                <button type="button" className="cstmr-gst-link" onClick={open}>
                    <BadgeCheck size={14} aria-hidden="true" />Add GST number
                </button>
            </div>
        );
    }
    return (
        <div className="cstmr-gst-ed">
            <div className="cstmr-gst-row">
                <input className="cstmr-gst-in" value={val} maxLength={15} autoFocus autoComplete="off" spellCheck={false}
                    autoCapitalize="characters" placeholder="22AAAAA0000A1Z5" aria-label="GST number"
                    onChange={(e) => { setVal(e.target.value.toUpperCase().replace(/\s/g, "")); setErr(""); }} onKeyDown={onKey} />
                <button type="button" className="cstmr-gst-btn" disabled={busy} onClick={() => setEdit(false)}>Cancel</button>
                <button type="button" className="cstmr-gst-btn cstmr-gst-btn--pri" disabled={busy || !f} onClick={save}>
                    {busy ? <Loader2 size={14} className="cstmr-gst-spin" /> : "Apply"}
                </button>
            </div>
            {look.state === "checking" && <p className="cstmr-gst-hint" role="status"><Loader2 size={12} className="cstmr-gst-spin" style={{ verticalAlign: "-2px" }} /> Checking GST number…</p>}
            {f && (
                <div className="cstmr-gst-found">
                    <b>{f.name}</b>
                    {f.addressLine && <small>{f.addressLine}</small>}
                    <small>The company name, city and address will be replaced with these GST records.</small>
                </div>
            )}
            {look.state === "error" && <p className="cstmr-gst-err" role="alert">{look.error}</p>}
            {err && <p className="cstmr-gst-err" role="alert">{err}</p>}
        </div>
    );
}

function Card({ c, token, say, onContacts, onEnquire, onCity, onNotes, onGst }) {
    const active = c.status === "active";
    return (
        <article className="gk-card gs-card">
            <h3>{toTitleCase(c.name)}
                <span className="gk-pill" style={{ "--a": active ? "var(--k-gt)" : "var(--k-mute)" }}>{active ? "On BBM" : "Not on BBM yet"}</span>
            </h3>
            <b className="q">{c.gstin ? `GSTIN ${c.gstin}` : "No GST number yet"}</b>
            {!c.gstin && !c.userId && <GstLine key={c.id} c={c} token={token} say={say} onGst={onGst} />}
            <CityLine key={`${c.id}:${c.city || ""}`} c={c} token={token} say={say} onCity={onCity} />
            <div className="gs-lines">
                {c.addressLine && <span className="sc-addr"><MapPin size={15} />{c.addressLine}</span>}
                {active && <span><Receipt size={15} />{c.ordersCount ? `${c.ordersCount} order${c.ordersCount === 1 ? "" : "s"}${c.lastOrderAt ? ` · last ${day(c.lastOrderAt)}` : ""}` : "No orders yet"}</span>}
            </div>
            <div style={{ marginTop: 12 }}>
                <ContactManager token={token} customer={c} onContacts={onContacts} say={say} />
            </div>
            <button type="button" className="cn-open" onClick={() => onNotes(c)}>
                <span className="ci"><StickyNote size={17} /></span>
                <span className="ct">
                    <b>Notes &amp; files</b>
                    <small>{c.notesCount > 0 && c.lastNoteAt ? `Last note ${day(c.lastNoteAt)}` : "Add the first note about this customer"}</small>
                </span>
                {c.notesCount > 0 && <em>{c.notesCount}</em>}
                <ChevronRight size={16} className="ch" />
            </button>
            {/* collapsed; the list loads when opened and is reloaded when the number of enquiries changes */}
            {c.enquiriesCount > 0 && (
                <SalesEnquiryHistory key={`${c.id}:${c.enquiriesCount}`} token={token} gstin={c.gstin || ""} name={c.name || ""} count={c.enquiriesCount} lazy />
            )}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
                <small>Added {day(c.addedAt)}</small>
                <button type="button" className="gk-btn go" onClick={() => onEnquire(c)}><Plus size={15} />New enquiry</button>
            </div>
        </article>
    );
}

export default function SalesCustomersPage() {
    const { token } = useAuth();
    const { say } = useOutletContext();
    const nav = useNavigate();
    const [sp, setSp] = useSearchParams();

    const [qInput, setQInput] = useState("");
    const [q, setQ] = useState("");
    const [filter, setFilter] = useState("all");
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [counts, setCounts] = useState({ all: 0, active: 0, invited: 0 });
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");
    const [notReady, setNotReady] = useState(false);
    const [adding, setAdding] = useState(false);
    const [enquiryFor, setEnquiryFor] = useState(null);   // the customer a new enquiry is being started for
    const [notesFor, setNotesFor] = useState(null);

    const abortRef = useRef(null);
    const seqRef = useRef(0);
    const itemsRef = useRef([]); itemsRef.current = items;

    useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
    useEffect(() => { if (sp.get("add") === "1") { setAdding(true); setSp({}, { replace: true }); } }, [sp, setSp]);

    const load = useCallback(async (offset, append, silent = false) => {
        abortRef.current?.abort();
        const ctl = new AbortController(); abortRef.current = ctl;
        const my = ++seqRef.current;
        if (append) setLoadingMore(true); else if (!silent) { setError(""); setLoading(true); }
        try {
            // a silent refresh re-reads what is on screen, so scrolled pages don't collapse
            const limit = silent && !append ? Math.min(Math.max(PAGE, itemsRef.current.length), 100) : PAGE;
            const res = await fetchSalesCustomers(token, { q, filter, limit, offset, signal: ctl.signal });
            if (my !== seqRef.current) return;
            if (!res.success) { if (!silent) { setError(res.message || "Couldn't load your customers."); setHasMore(false); } return; }
            setNotReady(res.sellerReady === false);
            setItems(append ? mergeUnique(itemsRef.current, res.items || []) : res.items || []);
            setTotal(res.total ?? 0); setHasMore(!!res.hasMore);
            if (res.counts) setCounts(res.counts);
            setError("");
        } catch (e) {
            if (e?.name !== "AbortError" && !silent && my === seqRef.current) setHasMore(false);
        } finally {
            if (my === seqRef.current) { setLoading(false); setLoadingMore(false); }
        }
    }, [token, q, filter]);

    const loadRef = useRef(load); loadRef.current = load;
    useEffect(() => { if (!token) return undefined; load(0, false); return () => abortRef.current?.abort(); }, [load, token]);
    useSalesRealtime(() => loadRef.current(0, false, true));

    const sentinelRef = useInfiniteScrollSentinel(
        () => !loadingMore && hasMore && load(items.length, true),
        { lookahead: 600, disabled: loading || loadingMore || !hasMore },
    );

    // A contact was added / edited / removed on a card: update that card at once (the server list is primary-first).
    const onContacts = useCallback((id, contacts) => {
        setItems((prev) => prev.map((c) => (c.id === id
            ? { ...c, contacts, contactName: contacts[0]?.name || null, phone: contacts[0]?.phone || null, email: contacts[0]?.email || null }
            : c)));
    }, []);

    // The manual city of a card was saved: update that card at once.
    const onCity = useCallback((id, city) => {
        setItems((prev) => prev.map((c) => (c.id === id ? { ...c, city, cityFromGst: false } : c)));
    }, []);

    const onNotesCount = useCallback((id, n) => {
        setItems((prev) => prev.map((c) => (c.id === id && c.notesCount !== n ? { ...c, notesCount: n } : c)));
    }, []);

    const onGst = useCallback((cu) => {
        setItems((prev) => prev.map((x) => (x.id === cu.id ? cu : x)));
        loadRef.current(0, false, true);   // counts / On BBM status may have moved
    }, []);

    const chips = [["all", "All", counts.all], ["active", "On BBM", counts.active], ["invited", "Not on BBM yet", counts.invited]];

    return (
        <div className="gd">
            <div className="gk-ph" style={{ marginTop: 22 }}>
                <div><h1>Customers</h1><p>Businesses assigned to you or added by you.</p></div>
                <button type="button" className="gk-btn or" onClick={() => setAdding(true)} disabled={notReady}><UserPlus size={16} />Add customer</button>
            </div>

            <div className="gk-search" style={{ marginTop: 14 }}>
                <Search size={16} />
                <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search by company, contact, mobile, city, email or GST number" aria-label="Search customers" />
                {qInput && <button type="button" className="gk-icbtn" style={{ width: 28, height: 28, border: 0 }} aria-label="Clear search" onClick={() => setQInput("")}><X size={14} /></button>}
            </div>

            <div className="gd-ranges" role="group" aria-label="Filter" style={{ marginTop: 12 }}>
                {chips.map(([v, l, n]) => <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} · {n}</button>)}
            </div>

            {!loading && !error && !notReady && <p className="gd-note">{total} customer{total === 1 ? "" : "s"}</p>}

            {notReady ? (
                <div className="gk-empty"><b>Your company isn't set up to sell yet</b>You can add customers as soon as your admin finishes seller setup.</div>
            ) : loading && items.length === 0 ? (
                <div className="gs-list">{[0, 1, 2].map((i) => <div key={i} className="gk-skel" style={{ height: 150 }} />)}</div>
            ) : (
                <div className="gs-list">
                    {items.map((c) => <Card key={c.id} c={c} token={token} say={say} onContacts={onContacts} onEnquire={setEnquiryFor} onCity={onCity} onNotes={setNotesFor} onGst={onGst} />)}
                    {!loading && !error && items.length === 0 && (
                        <div className="gk-empty" style={{ gridColumn: "1 / -1" }}>
                            <b>{q ? "No customers match your search" : "No customers yet"}</b>
                            {q ? "Try a different name, contact, city or GST number." : "Add a business by its GST number or company name. Customers your admin assigns to you show up here instantly."}
                        </div>
                    )}
                </div>
            )}

            {!loading && error && <div className="gk-empty"><b>{error}</b><button type="button" className="gk-btn go" onClick={() => load(0, false)}>Try again</button></div>}
            {hasMore && !loading && <div ref={sentinelRef} style={{ height: 4 }} />}

            {adding && (
                <SalesAddCustomerSheet token={token} onClose={() => setAdding(false)}
                    onAdded={(m) => { setAdding(false); say(m); load(0, false, true); }} />
            )}

            {enquiryFor && (
                <SalesNewEnquirySheet token={token} initialCustomer={enquiryFor} onClose={() => setEnquiryFor(null)}
                    onCreated={(t) => { setEnquiryFor(null); say("Enquiry created."); nav(`/sales/enquiries/${t.id}`); }} />
            )}
            {notesFor && <CustomerNotesSheet scope="sales" token={token} customer={notesFor} say={say} onClose={() => setNotesFor(null)} onCount={onNotesCount} />}
        </div>
    );
}