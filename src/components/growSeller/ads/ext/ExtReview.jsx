// ExtReview.jsx — step 3: check and pay. Simple first: ONE total. Details open only when the seller asks.
import { AlertTriangle, CheckCircle2, Eye, Loader2, Receipt, ShieldCheck, Wallet } from "lucide-react";
import { money, fmtDate, qtyText, rangeText, labelOf, effectiveTarget, EXT_REASON } from "./extHelpers.js";
import { isChannel, channelRows } from "./channelHelpers.js";
import { Expander, PriceBar, QtyChips } from "./ExtParts.jsx";

const REFUND_ROWS = [
    ["Before we start your creative", "100% back."],
    ["While we make your creative or set up the campaign", "Ad budget back in full. Service fee back minus the work already done."],
    ["While your ad is live", "Unspent ad budget only (the days not yet run). No service fee refund."],
    ["After the campaign ends", "No refund, unless BBM made a mistake."],
];

export default function ExtReview({ service, option, flow, quote, catalog, consent, onConsent, busy, error, onPay, onTopUp, onEditBrief, onQty, renew }) {
    if (quote.loading && !quote.data) return <section className="ad-card"><span className="ad-sk" /><span className="ad-sk" /></section>;
    if (quote.error || !quote.data) {
        return (
            <section className="ad-card">
                <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {quote.error?.message || "Could not work out the price."}</p>
                {!renew && <button type="button" className="ad-btn ghost" style={{ marginTop: 12 }} onClick={onEditBrief}>Go back</button>}
            </section>
        );
    }

    const q = quote.data;
    const w = q.wallet;
    const short = w ? Number(w.shortfall) || 0 : 0;
    const bookable = q.bookable !== false;
    const canPay = bookable && short === 0 && consent && !busy && !quote.loading;
    const b = flow.brief;
    const t = b.targeting;
    const tl = catalog.targeting;
    const target = effectiveTarget(service, b);
    const hours = Number(q.qty) || flow.qty;
    const chan = isChannel(service);
    const wa = service.key === "whatsapp_broadcast";
    const showLength = option.unitBudget > 0 && (option.qtyLabel === "day" || wa);

    return (
        <div className="ps-review ex-review">
            {renew && option.qtyChoices.length > 1 && (
                <section className="ad-card">
                    <h3>{option.qtyLabel === "day" ? "How long should it run?" : "How many?"}</h3>
                    <QtyChips choices={option.qtyChoices} value={flow.qty} label={option.qtyLabel} onChange={onQty} />
                </section>
            )}

            {/* 1. what you are buying */}
            <section className="ad-card">
                <h3>{service.name} · {option.name}</h3>
                <dl className="ps-kv">
                    <div><dt>Package</dt><dd>{option.name}</dd></div>
                    {showLength && <div><dt>{wa ? "Messages" : "Length"}</dt><dd>{qtyText(hours, option.qtyLabel)}</dd></div>}
                    {!renew && target && <div><dt>We promote</dt><dd>{target === "shop" ? "Your BBM shop" : b.productName || "Your product"}</dd></div>}
                    {renew && <div><dt>Brief</dt><dd>Same as your last campaign</dd></div>}
                </dl>
                {!renew && !chan && service.needs !== "none" && <p className="ex-quote">“{b.offer}”</p>}
                {!renew && chan && (
                    <ul className="ex-brief-sum">
                        {channelRows(service, b).filter(([, v]) => v).map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}
                    </ul>
                )}
                {!renew && service.hasTargeting && (
                    <Expander icon={Eye} title="Who will see it">
                        <ul>
                            <li><b>Where:</b> {labelOf(tl.locations, t.location)}{t.location === "selected_states" ? `: ${t.states.join(", ")}` : ""}</li>
                            <li><b>Buyers:</b> {t.buyerTypes.map((k) => labelOf(tl.buyerTypes, k)).join(", ")}</li>
                            <li><b>Business size:</b> {labelOf(tl.sizes, t.businessSize)}</li>
                            <li><b>Language:</b> {t.languages.map((k) => labelOf(tl.languages, k)).join(", ")}</li>
                            <li><b>Age and gender:</b> {t.ageMin} to {t.ageMax}, {labelOf(tl.genders, t.gender).toLowerCase()}</li>
                            {t.categories.length > 0 && <li><b>Interested in:</b> {t.categories.join(", ")}</li>}
                        </ul>
                    </Expander>
                )}
                {!renew && <button type="button" className="ad-link" style={{ marginTop: 10 }} onClick={onEditBrief}>Change my brief</button>}
                {!bookable && (
                    <div className="ad-note bad" role="alert" style={{ marginTop: 12 }}>
                        <AlertTriangle size={16} aria-hidden="true" />
                        <span>{EXT_REASON[q.reason] || "This can't be ordered right now."}{(q.next_available || catalog.nextAvailable) ? ` Next available start date: ${fmtDate(q.next_available || catalog.nextAvailable)}.` : ""}</span>
                    </div>
                )}
            </section>

            {/* 2. price: one big total, details on request */}
            <section className="ad-card">
                <div className="ps-total">
                    <div><small>You pay</small><b>{money(q.total)}</b></div>
                </div>
                <p className="ps-subline">{money(q.subtotal)} + {money(q.gst_amount)} GST ({Number(q.gst_percent)}%)</p>
                {q.ad_budget > 0 && !wa && <PriceBar feeShare={q.fee_share_percent} />}
                {q.estimates && (
                    <p className="ex-est">
                        Estimated reach: <b>{rangeText(q.estimates.reach)} people</b> · Estimated clicks: <b>{rangeText(q.estimates.clicks)}</b>.
                        {" "}Estimates only. They depend on your category and audience. No result is promised.
                    </p>
                )}
                {chan && <p className="ex-est">Reach depends on how many people opted in. No result is promised. {service.key === "web_push" ? "Every notification is also shown in the BBM Console." : ""}</p>}
                <Expander icon={Receipt} title="Price details">
                    <dl className="ad-sum">
                        {q.ad_budget > 0 && <div><dt>{wa ? "WhatsApp message cost" : "Ad budget (paid to Meta or Google)"}</dt><dd>{money(q.ad_budget)}</dd></div>}
                        <div><dt>BBM service fee</dt><dd>{money(q.service_fee)}</dd></div>
                        <div><dt>Price before GST</dt><dd>{money(q.subtotal)}</dd></div>
                        <div><dt>GST ({Number(q.gst_percent)}%)</dt><dd>{money(q.gst_amount)}</dd></div>
                        <div className="tot"><dt>Total</dt><dd>{money(q.total)}</dd></div>
                    </dl>
                    <p className="ps-hint">Your money is held as “service in progress” until the work is done. {wa ? "Any messages we do not send are returned to your credits." : "Any unspent ad budget is returned to your credits."}</p>
                </Expander>
            </section>

            {/* 3. credits */}
            {w && (
                <section className="ad-card">
                    <div className="ps-wallet"><span><Wallet size={16} aria-hidden="true" /> Your credits</span><b>{money(w.balance)}</b></div>
                    {short > 0 && (
                        <div className="ad-note warn" role="alert">
                            <AlertTriangle size={16} aria-hidden="true" />
                            <span>You need {money(short)} more credits for this order. After you add money, you come straight back here. We keep {money(w.reserve)} in your wallet so your listings stay visible.</span>
                        </div>
                    )}
                </section>
            )}

            {/* 4. terms */}
            <section className="ad-card">
                <h3><ShieldCheck size={16} aria-hidden="true" /> Terms</h3>
                <ul className="ex-terms">{catalog.terms.items.map((x) => <li key={x}>{x}</li>)}</ul>
                <Expander title="Refund rules">
                    <ul className="ex-refunds">{REFUND_ROWS.map(([a, r]) => <li key={a}><b>{a}</b><span>{r}</span></li>)}</ul>
                </Expander>
            </section>

            {error && <p className="ad-err" role="alert" style={{ marginTop: 0 }}><AlertTriangle size={16} aria-hidden="true" /> {error}</p>}

            {/* 5. agree and pay */}
            {short > 0 ? (
                <div className="ad-sticky ps-paybar">
                    <div><b>Add {money(short)} to continue</b><small>Then you come back here</small></div>
                    <button type="button" className="ad-btn primary" onClick={() => onTopUp(short)}>Add credits</button>
                </div>
            ) : (
                <>
                    <label className="ad-consent">
                        <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} disabled={!bookable || busy} />
                        <span>I agree to pay <b>{money(q.total)}</b> (with GST) from my credits now, and I accept the terms above. I understand that no result is guaranteed{chan ? " and that the text I wrote is final unless our team reaches out about it" : ""}.</span>
                    </label>
                    <div className="ad-sticky ps-paybar">
                        <div><small>You pay</small><span className="ps-paytot">{money(q.total)}</span></div>
                        <button type="button" className="ad-btn primary" disabled={!canPay} onClick={onPay}>
                            {busy ? <><Loader2 size={16} className="ad-spin" aria-hidden="true" /> Placing order…</> : <><CheckCircle2 size={16} aria-hidden="true" /> Pay {money(q.total)}</>}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}