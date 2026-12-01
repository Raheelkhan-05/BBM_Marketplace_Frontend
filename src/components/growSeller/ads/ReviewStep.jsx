// ReviewStep.jsx — step 3: check and pay. Nothing is charged until the seller ticks the box AND presses Pay.
// Simple first: dates + ONE total. Details (preview, hour-by-hour price) open only when the seller asks.
import { AlertTriangle, CheckCircle2, ChevronDown, Eye, Loader2, Receipt, Wallet } from "lucide-react";
import { money, fmtDateTime, endIso, groupLines, demandLabel, REASON_TEXT } from "./adsHelpers.js";
import { plainCopy, durText } from "./placementCopy.js";

const DEMAND_TEXT = { high: "Busy time · higher price", mid: "Normal demand", low: "Quiet time · good price" };
const iso = (ms) => new Date(ms).toISOString();

export default function ReviewStep({ placement, quote, creativePreview, consent, onConsent, busy, error, onPay, onTopUp, onChangeTime }) {
    if (quote.loading && !quote.data) return <section className="ad-card"><span className="ad-sk" /><span className="ad-sk" /></section>;
    if (quote.error || !quote.data) {
        return (
            <section className="ad-card">
                <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {quote.error?.message || "Could not work out the price."}</p>
                <button type="button" className="ad-btn ghost" style={{ marginTop: 12 }} onClick={onChangeTime}>Change time</button>
            </section>
        );
    }

    const q = quote.data;
    const w = q.wallet;
    const c = plainCopy(placement);
    const rows = groupLines(q.lines);
    const demand = demandLabel(q.lines);
    const bookable = q.bookable !== false;
    const short = w ? Number(w.shortfall) || 0 : 0;
    const canPay = bookable && short === 0 && consent && !busy && !quote.loading;
    const hours = Number(q.hours) || 0;
    const avg = hours ? Number(q.subtotal) / hours : 0;

    return (
        <div className="ps-review">
            {/* 1. when */}
            <section className="ad-card">
                <h3>{c.name}</h3>
                <dl className="ps-kv">
                    <div><dt>Starts</dt><dd>{fmtDateTime(q.start)}</dd></div>
                    <div><dt>Ends</dt><dd>{fmtDateTime(q.end || endIso(q.start, q.hours))}</dd></div>
                    <div><dt>Length</dt><dd>{durText(hours)}</dd></div>
                </dl>
                <p className="ad-mute" style={{ marginBottom: 12 }}>All times are India time.</p>
                {!bookable && (
                    <div className="ad-note bad" role="alert" style={{ marginTop: 0, marginBottom: 12 }}>
                        <AlertTriangle size={16} aria-hidden="true" />
                        <span>{REASON_TEXT[q.reason] || "This time cannot be booked."} <button type="button" className="ad-link" onClick={onChangeTime}>Pick another time</button></span>
                    </div>
                )}
                {creativePreview && (
                    <details className="ps-exp">
                        <summary><span><Eye size={16} aria-hidden="true" /> See how your ad will look</span><ChevronDown size={18} className="ps-chev" aria-hidden="true" /></summary>
                        <div className="ps-exp-body">{creativePreview}</div>
                    </details>
                )}
            </section>

            {/* 2. price: one big total, details on request */}
            <section className="ad-card">
                <div className="ps-total">
                    <div>
                        <small>You pay</small>
                        <b>{money(q.total)}</b>
                    </div>
                    {!placement.unlimited && <span className={`ps-chip d-${demand.key}`}>{DEMAND_TEXT[demand.key]}</span>}
                </div>
                <p className="ps-subline">
                    {money(q.subtotal)} + {money(q.gst_amount)} GST · about {money(avg)} per hour
                </p>

                <details className="ps-exp">
                    <summary><span><Receipt size={16} aria-hidden="true" /> Price for each hour</span><ChevronDown size={18} className="ps-chev" aria-hidden="true" /></summary>
                    <div className="ps-exp-body">
                        <ul className="ps-rows">
                            {rows.map((r) => (
                                <li key={r.startMs}>
                                    <span>
                                        {fmtDateTime(iso(r.startMs))} to {fmtDateTime(iso(r.endMs))}
                                        <small>{durText(r.hours)} × {money(r.rate)} per hour{r.override ? ` · Note: ${r.override}` : ""}</small>
                                    </span>
                                    <b>{money(r.sum)}</b>
                                </li>
                            ))}
                        </ul>
                        <dl className="ad-sum">
                            <div><dt>Price before GST</dt><dd>{money(q.subtotal)}</dd></div>
                            <div><dt>GST ({Number(q.gst_percent)}%)</dt><dd>{money(q.gst_amount)}</dd></div>
                            <div className="tot"><dt>Total</dt><dd>{money(q.total)}</dd></div>
                        </dl>
                    </div>
                </details>
            </section>

            {/* 3. credits */}
            {w && (
                <section className="ad-card">
                    <div className="ps-wallet">
                        <span><Wallet size={16} aria-hidden="true" /> Your credits</span>
                        <b>{money(w.balance)}</b>
                    </div>
                    {short > 0 ? (
                        <div className="ad-note warn" role="alert">
                            <AlertTriangle size={16} aria-hidden="true" />
                            <span>You need {money(short)} more credits for this booking. After you add money, you will come straight back here. We keep {money(w.reserve)} in your wallet so your listings stay visible.</span>
                        </div>
                    ) : null}
                </section>
            )}

            {error && <p className="ad-err" role="alert" style={{ marginTop: 0 }}><AlertTriangle size={16} aria-hidden="true" /> {error}</p>}

            {/* 4. agree and pay */}
            {short > 0 ? (
                <div className="ad-sticky ps-paybar">
                    <div><b>Add {money(short)} to continue</b><small>Then you come back here</small></div>
                    <button type="button" className="ad-btn primary" onClick={() => onTopUp(short)}>Add credits</button>
                </div>
            ) : (
                <>
                    <label className="ad-consent">
                        <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} disabled={!bookable || busy} />
                        <span>I agree to pay <b>{money(q.total)}</b> (with GST) from my credits now. A booked ad cannot be cancelled.</span>
                    </label>
                    <div className="ad-sticky ps-paybar">
                        <div><small>You pay</small><span className="ps-paytot">{money(q.total)}</span></div>
                        <button type="button" className="ad-btn primary" disabled={!canPay} onClick={onPay}>
                            {busy ? <><Loader2 size={16} className="ad-spin" aria-hidden="true" /> Booking…</> : <><CheckCircle2 size={16} aria-hidden="true" /> Pay {money(q.total)}</>}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}