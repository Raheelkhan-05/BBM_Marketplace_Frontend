// ExtOrders.jsx — My ads > Outside BBM: the seller's external campaigns, status timeline, approval, report, messages.
// The detail view refreshes itself every 30 seconds while the page is visible.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BarChart3, Check, ChevronLeft, ExternalLink, Loader2, RotateCcw, Send, Video } from "lucide-react";
import { useAuth } from "../../../../context/AuthContext.jsx";
import { useGrowSeller } from "../../../../context/GrowSellerContext.js";
import {
    fetchExtOrders, fetchExtOrder, extApprove, extRequestChanges, extCancelOrder, extMessage,
} from "../../../../utils/extApi.js";
import { fmtDateTime } from "../adsHelpers.js";
import { money, fmtDate, nf, qtyText, STATUS, STEPS, stepState, stepTime } from "./extHelpers.js";

const STATUS_EVENT = {
    contacted: "We contacted you.", brief_confirmed: "Your brief was confirmed.", creative_in_progress: "We started your creative.",
    awaiting_approval: "Your creative is ready for your approval.", compliance_check: "We are checking your ad.",
    campaign_setup: "We are setting up your campaign.", live: "Your campaign went live.", on_hold: "Your order was put on hold.",
    report_sent: "Your results report is ready.", closed: "Your order is closed.",
};
const THREAD_KINDS = ["paid", "status", "message", "creative", "report", "cancelled", "completed", "goodwill"];

function eventLine(e) {
    switch (e.kind) {
        case "paid": return "Order placed and paid.";
        case "creative": return "We added a creative for you to check.";
        case "report": return e.data?.kind === "interim" ? "We added a progress update." : "We added your results report.";
        case "completed": return `Your campaign ended.${Number(e.data?.refund) > 0 ? ` ${money(e.data.refund)} of unspent ad budget was returned to your credits.` : ""}`;
        case "goodwill": return `${money(e.data?.amount)} credit was added to your credits.${e.note ? ` ${e.note}` : ""}`;
        case "cancelled": return `Order cancelled.${e.note ? ` ${e.note}` : ""}${Number(e.data?.refund) > 0 ? ` ${money(e.data.refund)} was returned to your credits.` : ""}`;
        case "status": {
            const to = e.to_status;
            if (e.from_status === "on_hold" && to !== "on_hold") return "We resumed your order.";
            if (e.actor_type === "seller" && to === "compliance_check") return "You approved your ad.";
            if (e.actor_type === "seller" && to === "creative_in_progress") return `You asked for changes${e.note ? `: ${e.note}` : "."}`;
            if (e.actor_type === "admin" && e.from_status === "awaiting_approval" && to === "compliance_check") return "Your approval was recorded.";
            if (to === "on_hold") return `Your order is on hold.${e.note ? ` ${e.note}` : ""}`;
            return STATUS_EVENT[to] || STATUS[to]?.label || "Status updated.";
        }
        default: return "";
    }
}

function Pill({ status }) {
    const s = STATUS[status] || { label: status, tone: "mute" };
    return <span className={`ex-pill tone-${s.tone}`}>{s.label}</span>;
}

export default function ExtOrders({ openId, onOpenHandled, onRenew, onGoGrow, onCount }) {
    const { token } = useAuth();
    const { say, refreshWallet } = useGrowSeller();
    const [list, setList] = useState({ loading: true, orders: [], error: null });
    const [selected, setSelected] = useState(null);
    const [detail, setDetail] = useState({ loading: false, data: null, error: null });
    const [busy, setBusy] = useState(false);
    const [actErr, setActErr] = useState(null);
    const selRef = useRef(null);

    const loadList = useCallback(async () => {
        setList((l) => ({ ...l, loading: true, error: null }));
        const res = await fetchExtOrders(token);
        if (res.aborted) return;
        if (res.success) {
            const orders = res.orders || [];
            setList({ loading: false, orders, error: null });
            onCount?.(orders.filter((o) => o.status === "awaiting_approval").length);
        } else setList({ loading: false, orders: [], error: res.message || "Could not load your orders." });
    }, [token, onCount]);
    useEffect(() => { if (token) loadList(); }, [token, loadList]);

    const loadDetail = useCallback(async (id, { silent = false } = {}) => {
        if (!silent) setDetail({ loading: true, data: null, error: null });
        const res = await fetchExtOrder(token, id);
        if (res.aborted || selRef.current !== id) return;
        if (res.success) setDetail({ loading: false, data: { order: res.order, events: res.events || [], reports: res.reports || [] }, error: null });
        else setDetail((d) => (silent ? d : { loading: false, data: null, error: res.message || "Could not load this order." }));
    }, [token]);

    useEffect(() => { if (openId) { setSelected(openId); onOpenHandled?.(); } }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { selRef.current = selected; setActErr(null); if (selected) loadDetail(selected); }, [selected, loadDetail]);
    useEffect(() => {
        if (!selected) return undefined;
        const t = setInterval(() => { if (document.visibilityState === "visible") loadDetail(selected, { silent: true }); }, 30000);
        return () => clearInterval(t);
    }, [selected, loadDetail]);

    const act = async (fn, okMsg) => {
        setBusy(true); setActErr(null);
        const res = await fn();
        setBusy(false);
        if (res.success) { say?.(okMsg); await loadDetail(selected, { silent: true }); loadList(); return true; }
        setActErr(res.message || "Something went wrong. Please try again.");
        return false;
    };

    const back = () => { setSelected(null); setDetail({ loading: false, data: null, error: null }); loadList(); };

    /* ---------------- detail ---------------- */
    if (selected) {
        if (detail.loading) return <section className="ad-card"><span className="ad-sk" /><span className="ad-sk" /><span className="ad-sk" /></section>;
        if (detail.error || !detail.data) {
            return (
                <section className="ad-card">
                    <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {detail.error}</p>
                    <button type="button" className="ad-btn ghost" style={{ marginTop: 12 }} onClick={back}>Back to my orders</button>
                </section>
            );
        }
        return (
            <OrderDetail data={detail.data} busy={busy} err={actErr} onBack={back}
                onApprove={() => act(() => extApprove(token, selected), "Thank you. We will now check and set up your campaign.")}
                onChanges={(note) => act(() => extRequestChanges(token, selected, note), "We got your changes.")}
                onCancel={async (reason) => { const ok = await act(() => extCancelOrder(token, selected, reason), "Order cancelled."); if (ok) refreshWallet?.(); return ok; }}
                onMessage={(text) => act(() => extMessage(token, selected, text), "Message sent.")}
                onRenew={() => onRenew?.(detail.data.order)} />
        );
    }

    /* ---------------- list ---------------- */
    return (
        <section aria-live="polite">
            {list.loading && <div className="ad-plgrid"><span className="ad-sk tall" /><span className="ad-sk tall" /></div>}
            {list.error && <p className="ad-err" role="alert">{list.error} <button type="button" className="ad-link" onClick={loadList}>Try again</button></p>}
            {!list.loading && !list.error && !list.orders.length && (
                <div className="ad-card ex-empty">
                    <p className="ad-mute">You have not bought any ads outside BBM yet.</p>
                    <button type="button" className="ad-btn primary sm" onClick={onGoGrow}>See the services</button>
                </div>
            )}
            <ul className="ex-orders">
                {list.orders.map((o) => (
                    <li key={o.id}>
                        <button type="button" className={`ad-card ex-order${o.status === "awaiting_approval" ? " attn" : ""}`} onClick={() => setSelected(o.id)}>
                            <span className="ex-order-main">
                                <b>{o.service_name}</b>
                                <small>{o.option_name}{o.qty_label === "day" ? ` · ${qtyText(o.qty, "day")}` : ""} · {o.order_no}</small>
                                <small>{o.go_live_at ? `Runs ${fmtDate(o.go_live_at)}${o.ends_at ? ` to ${fmtDate(o.ends_at)}` : ""}` : `Ordered ${fmtDate(o.created_at)}`} · {money(o.amount)}</small>
                                {o.status === "awaiting_approval" && <small className="ex-attn">Please check and approve your ad</small>}
                            </span>
                            <Pill status={o.status} />
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/* ====================================================================================== */

function OrderDetail({ data, busy, err, onBack, onApprove, onChanges, onCancel, onMessage, onRenew }) {
    const { order: o, events, reports } = data;
    const [changesOpen, setChangesOpen] = useState(false);
    const [changeText, setChangeText] = useState("");
    const [cancelOpen, setCancelOpen] = useState(false);
    const [cancelText, setCancelText] = useState("");
    const [msg, setMsg] = useState("");

    const b = o.brief || {};
    const creatives = Array.isArray(o.creatives) ? o.creatives : [];
    const latest = creatives.reduce((m, c) => Math.max(m, Number(c.version) || 0), 0);
    const finalReport = [...reports].reverse().find((r) => r.kind === "final");
    const interim = [...reports].reverse().find((r) => r.kind === "interim");
    const thread = events.filter((e) => THREAD_KINDS.includes(e.kind));
    const showTimeline = o.status !== "cancelled";

    const send = async () => { const t = msg.trim(); if (!t) return; if (await onMessage(t)) setMsg(""); };

    return (
        <div className="ex-detail">
            <div className="ad-top">
                <button type="button" className="ad-ib" aria-label="Back to my orders" onClick={onBack}><ChevronLeft size={20} /></button>
                <div><h1>{o.service_name}</h1><p className="ad-mute">{o.option_name} · {o.order_no}</p></div>
                <Pill status={o.status} />
            </div>

            {err && <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {err}</p>}

            {/* what to do now */}
            {o.status === "awaiting_approval" && (
                <section className="ad-card ex-approve">
                    <h3>Please check and approve your ad</h3>
                    <p className="ad-mute">Nothing goes live until you approve. Please decide within 48 hours. You have {o.revisionsLeft} free {o.revisionsLeft === 1 ? "change" : "changes"} left.</p>
                    <CreativeList creatives={creatives.filter((c) => Number(c.version) === latest)} />
                    {creatives.some((c) => Number(c.version) !== latest) && (
                        <details className="ps-exp" style={{ marginTop: 10 }}>
                            <summary><span>Earlier versions</span></summary>
                            <div className="ps-exp-body"><CreativeList creatives={creatives.filter((c) => Number(c.version) !== latest)} /></div>
                        </details>
                    )}
                    {!changesOpen ? (
                        <div className="ad-actions" style={{ justifyContent: "flex-start" }}>
                            <button type="button" className="ad-btn primary" disabled={busy} onClick={onApprove}>
                                {busy ? <Loader2 size={16} className="ad-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Approve my ad
                            </button>
                            <button type="button" className="ad-btn ghost" disabled={busy} onClick={() => setChangesOpen(true)}>Ask for changes</button>
                        </div>
                    ) : (
                        <div className="ex-inline">
                            <label className="ad-field"><span>What should we change?</span>
                                <textarea rows={3} maxLength={500} value={changeText} onChange={(e) => setChangeText(e.target.value)} /></label>
                            <div className="ad-actions" style={{ justifyContent: "flex-start" }}>
                                <button type="button" className="ad-btn primary" disabled={busy || changeText.trim().length < 5}
                                    onClick={async () => { if (await onChanges(changeText.trim())) { setChangesOpen(false); setChangeText(""); } }}>Send changes</button>
                                <button type="button" className="ad-btn ghost" onClick={() => setChangesOpen(false)}>Cancel</button>
                            </div>
                        </div>
                    )}
                </section>
            )}
            {o.status === "on_hold" && (
                <div className="ex-banner warn" role="status"><AlertTriangle size={16} aria-hidden="true" /><span><b>Your order is on hold.</b> {o.hold_reason ? `Reason: ${o.hold_reason}. ` : ""}Please send us a message below so we can continue.</span></div>
            )}
            {o.status === "live" && <div className="ex-banner good" role="status"><Check size={16} aria-hidden="true" /><span><b>Your campaign is live.</b>{o.ends_at ? ` It runs until ${fmtDateTime(o.ends_at)}.` : ""}</span></div>}
            {o.status === "cancelled" && (
                <div className="ex-banner bad" role="status"><AlertTriangle size={16} aria-hidden="true" />
                    <span><b>This order was cancelled.</b> {o.cancel_reason ? `${o.cancel_reason}. ` : ""}{Number(o.refund_amount) > 0 ? `${money(o.refund_amount)} was returned to your credits.` : "No money was returned."}</span></div>
            )}

            {/* progress */}
            {showTimeline && (
                <section className="ad-card">
                    <h3>Where is my order?</h3>
                    <ol className="ex-tl">
                        {STEPS.map((s, i) => {
                            const st = stepState(o, i);
                            const at = stepTime(events, s);
                            return (
                                <li key={s.key} className={st}>
                                    <span className="ex-tl-dot">{st === "done" ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
                                    <div><b>{s.label}</b>{at ? <small>{fmtDateTime(at)}</small> : null}</div>
                                </li>
                            );
                        })}
                    </ol>
                </section>
            )}

            {/* results */}
            {interim && !finalReport && <ReportCard report={interim} title="Progress update" />}
            {finalReport && (
                <>
                    <ReportCard report={finalReport} title="Your results report" />
                    {o.canRenew && (
                        <section className="ad-card ex-renew">
                            <div><b>Want to run it again?</b><small className="ad-mute">One click, same daily rate, same brief.</small></div>
                            <button type="button" className="ad-btn primary" onClick={onRenew}><RotateCcw size={16} aria-hidden="true" /> Renew</button>
                        </section>
                    )}
                </>
            )}
            {!finalReport && o.canRenew && o.status === "live" && (
                <section className="ad-card ex-renew">
                    <div><b>Want to extend?</b><small className="ad-mute">Order another round at the same daily rate. It starts after this one.</small></div>
                    <button type="button" className="ad-btn ghost" onClick={onRenew}><RotateCcw size={16} aria-hidden="true" /> Extend</button>
                </section>
            )}

            {/* summary */}
            <section className="ad-card">
                <h3>Order summary</h3>
                <dl className="ps-kv">
                    <div><dt>You paid</dt><dd>{money(o.amount)}</dd></div>
                    {Number(o.refund_amount) > 0 && <div><dt>Returned</dt><dd>{money(o.refund_amount)}</dd></div>}
                    {o.qty_label === "day" && <div><dt>Length</dt><dd>{qtyText(o.qty, "day")}</dd></div>}
                    {o.go_live_at && <div><dt>Went live</dt><dd>{fmtDateTime(o.go_live_at)}</dd></div>}
                    {o.spent_amount != null && <div><dt>Ad spend</dt><dd>{money(o.spent_amount)}</dd></div>}
                </dl>
                <ul className="ex-brief-sum">
                    {b.promote_name && <li><b>Promoted:</b> {b.target === "product" ? b.promote_name : "Your BBM shop"}</li>}
                    {b.offer && <li><b>Offer:</b> {b.offer}</li>}
                    {b.targeting?.location_text && <li><b>Where:</b> {b.targeting.location_text}</li>}
                    {b.contact && <li><b>Our team calls:</b> {b.contact}</li>}
                    {b.notes && <li><b>Notes:</b> {b.notes}</li>}
                </ul>
                {o.estimates && <p className="ps-hint">Estimates at purchase: reach {nf(o.estimates.reach?.[0])} to {nf(o.estimates.reach?.[1])}, clicks {nf(o.estimates.clicks?.[0])} to {nf(o.estimates.clicks?.[1])}. Estimates only, not promises.</p>}
            </section>

            {/* messages */}
            <section className="ad-card">
                <h3>Updates and messages</h3>
                <ul className="ex-thread" data-lenis-prevent>
                    {thread.map((e) => (
                        e.kind === "message" ? (
                            <li key={e.id} className={`msg ${e.actor_type === "seller" ? "me" : "them"}`}>
                                <span>{e.actor_type === "seller" ? "You" : "BBM team"} · {fmtDateTime(e.at)}</span>
                                <p>{e.note}</p>
                            </li>
                        ) : (
                            <li key={e.id} className="evt"><span>{fmtDateTime(e.at)}</span><p>{eventLine(e)}</p></li>
                        )
                    ))}
                </ul>
                {o.status !== "closed" && o.status !== "cancelled" && (
                    <div className="ex-compose">
                        <textarea rows={2} maxLength={1000} value={msg} placeholder="Write to our team" aria-label="Message to our team"
                            onChange={(e) => setMsg(e.target.value)} />
                        <button type="button" className="ad-btn primary sm" disabled={busy || !msg.trim()} onClick={send}><Send size={14} aria-hidden="true" /> Send</button>
                    </div>
                )}
            </section>

            {/* cancel */}
            {o.canCancel && (
                <section className="ad-card">
                    {!cancelOpen ? (
                        <button type="button" className="ad-link" onClick={() => setCancelOpen(true)}>Cancel this order</button>
                    ) : (
                        <div className="ex-inline">
                            <p className="ad-mute">We have not started your creative yet, so you get a full refund to your credits.</p>
                            <label className="ad-field"><span>Why are you cancelling? <small>(optional)</small></span>
                                <input type="text" maxLength={300} value={cancelText} onChange={(e) => setCancelText(e.target.value)} /></label>
                            <div className="ad-actions" style={{ justifyContent: "flex-start" }}>
                                <button type="button" className="ad-btn primary" disabled={busy} onClick={() => onCancel(cancelText.trim())}>Yes, cancel and refund</button>
                                <button type="button" className="ad-btn ghost" onClick={() => setCancelOpen(false)}>Keep my order</button>
                            </div>
                        </div>
                    )}
                </section>
            )}
            {!o.canCancel && !["cancelled", "closed", "completed", "report_sent"].includes(o.status) && (
                <p className="ad-mute ex-foot">Work has started on this order. To cancel it, please message our team above.</p>
            )}
        </div>
    );
}

function CreativeList({ creatives }) {
    return (
        <ul className="ex-creatives">
            {creatives.map((c, i) => (
                <li key={`${c.url}-${i}`}>
                    {c.kind === "image" ? (
                        <a href={c.url} target="_blank" rel="noreferrer" className="ex-cr"><img src={c.url} alt="" loading="lazy" /></a>
                    ) : (
                        <a href={c.url} target="_blank" rel="noreferrer" className="ex-cr link">
                            {c.kind === "video" ? <Video size={18} aria-hidden="true" /> : <ExternalLink size={18} aria-hidden="true" />}
                            {c.kind === "video" ? "Watch the video" : "Open the creative"}
                        </a>
                    )}
                    {c.note ? <small>{c.note}</small> : null}
                </li>
            ))}
        </ul>
    );
}

function ReportCard({ report, title }) {
    const d = report.data || {};
    const tiles = [
        ["People reached", d.reach], ["Clicks", d.clicks], ["WhatsApp chats", d.chats], ["Shop or product visits", d.visits],
        [d.result_label && d.result_label !== "results" ? d.result_label : "Results", d.results],
    ].filter(([, v]) => Number(v) > 0);
    return (
        <section className="ad-card ex-report">
            <h3><BarChart3 size={16} aria-hidden="true" /> {title}</h3>
            <p className="ad-mute">As of {fmtDateTime(report.created_at)}</p>
            {tiles.length > 0 && (
                <ul className="ex-metrics">{tiles.map(([l, v]) => <li key={l}><b>{nf(v)}</b><span>{l}</span></li>)}</ul>
            )}
            <dl className="ps-kv">
                {Number(d.spend) > 0 && <div><dt>Ad spend</dt><dd>{money(d.spend)}</dd></div>}
                {d.cost_per_result != null && <div><dt>Cost per result</dt><dd>{money(d.cost_per_result)}</dd></div>}
            </dl>
            {d.summary && <><h4 className="ex-h4">What happened</h4><p>{d.summary}</p></>}
            {d.recommendation && <><h4 className="ex-h4">What we suggest next</h4><p>{d.recommendation}</p></>}
        </section>
    );
}