// Collapsed "Past enquiries" for one customer: product, quantity, date and status of every earlier enquiry.
//  - Sheet (lazy=false): loads when shown and hides itself when the customer has no past enquiries.
//  - Customer card (lazy=true): the number comes from the customers list (`count`); the list loads on first open.
// Rows open the enquiry (newTab keeps a half-filled form open).
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { History, ChevronDown, Loader2 } from "lucide-react";
import { fetchEnquiryHistory } from "../../utils/salesExtrasApi.js";
import { dateShort, qty } from "./salesThreadFmt.js";
import "./sales-history.css";

const STATE = { open: "Open", won: "Won", lost: "Lost", closed: "Closed" };

function Row({ e, newTab }) {
    const cold = !e.productName;
    const main = (
        <>
            <span className="eh-main">
                <b>{cold ? "Cold call" : e.productName}</b>
                <small>{cold ? (e.preview || "No product yet") : `${qty(e.quantity)} ${e.unit}`}</small>
            </span>
            <span className="eh-side">
                <time dateTime={e.createdAt}>{dateShort(e.createdAt)}</time>
                <span className={`eh-st ${e.state}`}>{STATE[e.state] || "Closed"}</span>
            </span>
        </>
    );
    const to = `/sales/enquiries/${e.id}`;
    return (
        <li>
            {newTab
                ? <a className="eh-row" href={to} target="_blank" rel="noreferrer">{main}</a>
                : <Link className="eh-row" to={to}>{main}</Link>}
        </li>
    );
}

export function HistoryRows({ items, newTab = false }) {
    return <ul className="eh-list">{items.map((e) => <Row key={e.id} e={e} newTab={newTab} />)}</ul>;
}

export default function SalesEnquiryHistory({ token, gstin = "", name = "", count = null, lazy = false, newTab = false }) {
    const [open, setOpen] = useState(false);
    const [st, setSt] = useState({ status: "idle", items: [], total: 0 });
    const seq = useRef(0);

    const load = useCallback(async () => {
        const my = ++seq.current;
        setSt((s) => ({ ...s, status: "loading" }));
        const r = await fetchEnquiryHistory(token, { gstin, name });
        if (my !== seq.current) return;
        setSt(r.success ? { status: "ok", items: r.items || [], total: r.total ?? 0 } : { status: "error", items: [], total: 0 });
    }, [token, gstin, name]);

    useEffect(() => {
        if (!lazy) load();
        return () => { seq.current++; };
    }, [lazy, load]);

    const toggle = () => {
        const next = !open;
        setOpen(next);
        if (next && lazy && st.status === "idle") load();
    };

    const n = st.status === "ok" ? st.total : count;
    if (lazy ? count === 0 : st.status !== "ok" || st.total === 0) return null;

    return (
        <section className="eh" aria-label="Past enquiries">
            <button type="button" className="eh-tg" aria-expanded={open} onClick={toggle}>
                <History size={16} aria-hidden="true" />
                <span className="eh-t">Past enquiries</span>
                {n != null && <span className="eh-n">{n}</span>}
                <ChevronDown size={16} className="eh-chev" aria-hidden="true" />
            </button>

            {open && (
                <div className="eh-body">
                    {st.status === "loading" && <p className="eh-msg" role="status"><Loader2 size={14} className="eh-spin" style={{ verticalAlign: "-2px" }} /> Loading…</p>}
                    {st.status === "error" && <p className="eh-msg">Couldn't load. <button type="button" className="eh-retry" onClick={load}>Try again</button></p>}
                    {st.status === "ok" && (
                        <>
                            <HistoryRows items={st.items} newTab={newTab} />
                            {st.total > st.items.length && <p className="eh-more">Showing the latest {st.items.length} of {st.total}.</p>}
                        </>
                    )}
                </div>
            )}
        </section>
    );
}