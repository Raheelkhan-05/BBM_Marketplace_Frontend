// ExtGrow.jsx — "Grow beyond BBM": services home -> Package -> Brief -> Pay -> done.
// Money safety (same rules as the Home spots):
//   * nothing is charged until the seller ticks the consent box and presses Pay;
//   * the exact total the seller saw is sent with the order; if the price moved the server refuses (409);
//   * a retry of the same request re-uses one idempotency key, so a flaky network can never double-charge;
//   * short credits -> /sell/wallet?amount=<shortfall>&returnTo=/sell/ads?resume=ext, and the selection comes back.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    AlertTriangle, Bell, CheckCircle2, ChevronLeft, Clock, Mail, MapPin, Megaphone, MessageCircle, Newspaper,
    Package, Palette, Repeat, Search, Send, Sparkles, Trash2, TrendingUp, Video,
} from "lucide-react";
import { useAuth } from "../../../../context/AuthContext.jsx";
import { useGrowSeller } from "../../../../context/GrowSellerContext.js";
import { fetchExtCatalog, fetchExtQuote, postExtOrder } from "../../../../utils/extApi.js";
import { newIdemKey } from "../adsHelpers.js";
import {
    money, fmtDate, qtyText, qtyTitle, rangeText, EXT_GROUPS, EXT_REASON, firstOption, fromTotal,
    readExtDraft, writeExtDraft, clearExtDraft, extTopUpPath, emptyBrief,
} from "./extHelpers.js";
import { isChannel, emptyBriefFor, briefIssueFor, toBriefInputFor } from "./channelHelpers.js";
import { SecHead, Expander, StickyBar, PriceBar, QtyChips } from "./ExtParts.jsx";
import ExtBrief from "./ExtBrief.jsx";
import ExtChannelBrief from "./ExtChannelBrief.jsx";
import ExtReview from "./ExtReview.jsx";
import "./grow-ads-ext.css";

const ICONS = {
    store_boost: Megaphone, product_spotlight: Package, whatsapp_click: MessageCircle, google_search: Search, retargeting: Repeat,
    buyer_newsletter: Newspaper, web_push: Bell, whatsapp_broadcast: Send, email_campaign: Mail, product_seo: TrendingUp,
    google_business: MapPin, ad_creative_pack: Palette, product_reel: Video,
};
const toTop = () => { try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* ignore */ } };
const STEP_LIST = [["package", "Package"], ["brief", "Brief"], ["pay", "Pay"]];

export default function ExtGrow({ resume, onResumeDone, renew, onRenewHandled, onOpenOrder, onFlowChange }) {
    const nav = useNavigate();
    const { token, profile } = useAuth();
    const { say, refreshWallet } = useGrowSeller();
    const prefillPhone = profile?.phone || profile?.whatsapp_number || "";

    const [cat, setCat] = useState({ loading: true, data: null, error: null });
    const [flow, setFlow] = useState(null); // { serviceKey, optionId, qty, step, brief, renewOf }
    const [quote, setQuote] = useState({ loading: false, data: null, error: null });
    const [quoteTick, setQuoteTick] = useState(0);
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const [done, setDone] = useState(null);
    const [saved, setSaved] = useState(() => readExtDraft());

    const service = useMemo(() => cat.data?.services.find((s) => s.key === flow?.serviceKey) || null, [cat.data, flow?.serviceKey]);
    const option = useMemo(() => service?.options.find((o) => o.id === flow?.optionId) || null, [service, flow?.optionId]);

    /* ---------------- catalog ---------------- */
    const loadCatalog = useCallback(async (signal) => {
        const res = await fetchExtCatalog(token, signal);
        if (res.aborted) return;
        if (res.success) setCat({ loading: false, data: res, error: null });
        else setCat({ loading: false, data: null, error: res.message || "Could not load the services. Please try again." });
    }, [token]);
    useEffect(() => {
        if (!token) return undefined;
        const ac = new AbortController();
        loadCatalog(ac.signal);
        return () => ac.abort();
    }, [token, loadCatalog]);

    /* ---------------- tell the page when a flow is open (it hides its tabs) ---------------- */
    useEffect(() => { onFlowChange?.(!!flow || !!done); }, [flow, done]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => onFlowChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

    /* ---------------- resume after the wallet top-up ---------------- */
    useEffect(() => {
        if (!resume || cat.loading) return;
        onResumeDone?.();
        const d = readExtDraft();
        if (!d || !cat.data?.services.some((s) => s.key === d.serviceKey && s.sellable)) return;
        setFlow({ ...d, step: d.step || "pay" });
        setSaved(null);
        say?.("Welcome back. Your order is ready to confirm.");
    }, [resume, cat.loading]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ---------------- renew from My ads: same package, same brief, straight to Pay ---------------- */
    useEffect(() => {
        if (!renew || cat.loading) return;
        onRenewHandled?.();
        const s = cat.data?.services.find((x) => x.key === renew.service_key);
        const o = s?.options.find((x) => x.name === renew.option_name);
        if (!s || !s.sellable || !o) { setErr("This package isn't sold any more. Please choose a new one."); return; }
        setDone(null); setErr(null); setConsent(false);
        setFlow({ serviceKey: s.key, optionId: o.id, qty: o.qtyChoices.includes(renew.qty) ? renew.qty : o.defaultQty, step: "pay", brief: emptyBrief(), renewOf: renew.id });
        toTop();
    }, [renew, cat.loading]); // eslint-disable-line react-hooks/exhaustive-deps

    // Keep the draft fresh so a wallet round trip never loses the selection (only once past the first step).
    useEffect(() => { if (flow && flow.step !== "package") writeExtDraft(flow); }, [flow]);

    /* ---------------- live quote ---------------- */
    const qKey = flow?.optionId ? `${flow.optionId}|${flow.qty}` : "";
    useEffect(() => {
        if (!qKey || !token) { setQuote({ loading: false, data: null, error: null }); return undefined; }
        const ac = new AbortController();
        setQuote((q) => ({ ...q, loading: true, error: null }));
        const t = setTimeout(async () => {
            const res = await fetchExtQuote(token, flow.optionId, flow.qty, ac.signal);
            if (res.aborted) return;
            if (res.success) setQuote({ loading: false, data: res.quote, error: null });
            else setQuote({ loading: false, data: null, error: res });
        }, 250);
        return () => { clearTimeout(t); ac.abort(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, qKey, quoteTick]);

    /* ---------------- idempotency: one key per distinct request ---------------- */
    const idemRef = useRef(newIdemKey());
    const sig = flow ? `${flow.optionId}|${flow.qty}|${flow.renewOf || ""}|${JSON.stringify(flow.brief)}` : "";
    useEffect(() => { idemRef.current = newIdemKey(); setConsent(false); }, [sig]);

    /* ---------------- actions ---------------- */
    const patch = (p) => setFlow((f) => (f ? { ...f, ...p } : f));
    const goStep = (step) => { setErr(null); patch({ step }); toTop(); };
    const startFlow = (s) => {
        const o = firstOption(s);
        setDone(null); setErr(null); setConsent(false);
        setFlow({ serviceKey: s.key, optionId: o.id, qty: o.defaultQty, step: "package", brief: emptyBriefFor(s, prefillPhone), renewOf: null });
        setSaved(null); clearExtDraft(); toTop();
    };
    const chooseOption = (o) => patch({ optionId: o.id, qty: o.defaultQty });
    const switchService = (key) => {
        const s = cat.data?.services.find((x) => x.key === key && x.sellable);
        if (s) startFlow(s);
    };
    const resumeSaved = () => {
        const d = saved;
        if (!d || !cat.data?.services.some((s) => s.key === d.serviceKey && s.sellable)) { setSaved(null); clearExtDraft(); return; }
        setFlow({ ...d }); setSaved(null); toTop();
    };
    const discardSaved = () => { clearExtDraft(); setSaved(null); };
    const leaveFlow = () => { setFlow(null); setQuote({ loading: false, data: null, error: null }); setErr(null); setSaved(readExtDraft()); toTop(); };
    const goTopUp = (shortfall) => { if (flow) writeExtDraft({ ...flow, step: "pay" }); nav(extTopUpPath(shortfall)); };

    const pay = async () => {
        if (busy || !consent || !flow || !service || !quote.data) return;
        setBusy(true); setErr(null);
        const res = await postExtOrder(token, {
            optionId: flow.optionId, qty: flow.qty, expectedTotal: quote.data.total,
            termsVersion: cat.data.terms.version, idempotencyKey: idemRef.current,
            ...(flow.renewOf ? { reuseBriefFrom: flow.renewOf } : { brief: toBriefInputFor(service, flow.brief) }),
        });
        setBusy(false);

        if (res.success) {
            clearExtDraft(); refreshWallet?.();
            setDone(res.order); setFlow(null); setSaved(null); toTop();
            return;
        }
        switch (res.code) {
            case "INSUFFICIENT_CREDITS":
                setQuoteTick((n) => n + 1); // refresh balance and shortfall; the Pay step then offers the top-up
                setErr(res.message || "You do not have enough credits for this order.");
                break;
            case "PRICE_CHANGED": {
                const fresh = res.details?.quote;
                if (fresh) setQuote({ loading: false, data: fresh, error: null }); else setQuoteTick((n) => n + 1);
                setConsent(false);
                setErr(`The price has changed to ${money(res.details?.currentTotal ?? fresh?.total)}. Please check it and confirm again. No money was taken.`);
                break;
            }
            case "TERMS_CHANGED":
                loadCatalog(); setConsent(false);
                setErr("The terms were updated. Please read them and accept again. No money was taken.");
                break;
            case "CAPACITY_FULL":
                loadCatalog(); setQuoteTick((n) => n + 1);
                setErr(res.message);
                break;
            case "LIST_INVALID": case "LIST_TOO_BIG": case "CONSENT_REQUIRED":
                setFlow((f) => (f ? { ...f, step: "brief", brief: { ...f.brief, channel: { ...f.brief.channel, stagingId: "", listInfo: null } } } : f));
                toTop();
                setErr(`${res.message} No money was taken.`);
                break;
            case "INVALID_BRIEF": case "RESTRICTED_BLOCKED": case "PRODUCT_NOT_ELIGIBLE": case "ISSUE_CLOSED": case "ISSUE_FULL":
                patch({ step: "brief" }); toTop();
                setErr(`${res.message} No money was taken.`);
                break;
            default:
                setErr(res.message || "Something went wrong. No money was taken. Please try again.");
        }
    };

    /* ---------------- done ---------------- */
    if (done) {
        return (
            <section className="ad-card ad-done ex-done" role="status">
                <CheckCircle2 size={44} aria-hidden="true" />
                <h1>Your order is placed</h1>
                <p>{done.service ? `${done.service} · ${done.option}. ` : ""}Order number <b>{done.order_no}</b>.</p>
                <p>{money(done.amount)} was taken from your credits{done.balance_after != null ? `. Balance now: ${money(done.balance_after)}` : ""}.</p>
                <ol className="ex-next">
                    <li>Our team calls or messages you within 4 business hours to confirm your brief.</li>
                    <li>We check your content and schedule it. Ads and designs need your approval before they go live.</li>
                    <li>You follow every step in My ads and get a results report at the end.</li>
                </ol>
                <div className="ad-actions">
                    <button type="button" className="ad-btn primary" onClick={() => { const id = done.order_id; setDone(null); onOpenOrder?.(id); }}>Track my order</button>
                    <button type="button" className="ad-btn ghost" onClick={() => setDone(null)}>Buy another</button>
                </div>
            </section>
        );
    }

    /* ---------------- flow ---------------- */
    if (flow && service && option) {
        const idx = STEP_LIST.findIndex(([k]) => k === flow.step);
        const group = EXT_GROUPS.find((g) => g.key === service.group);
        const renewing = !!flow.renewOf;
        const issue = renewing ? null : briefIssueFor(service, flow.brief, flow.qty);
        return (
            <div className="ex-flow">
                <div className="ad-top">
                    <button type="button" className="ad-ib" aria-label="Go back to all services" onClick={leaveFlow}><ChevronLeft size={20} /></button>
                    <div><h1>{service.name}</h1><p className="ad-mute">Grow beyond BBM · {group?.title}{renewing ? " · Renew" : ""}</p></div>
                </div>

                <ol className="ad-steps" aria-label="Order steps">
                    {STEP_LIST.map(([key, label], i) => (
                        <li key={key} className={i === idx ? "on" : i < idx ? "done" : ""}>
                            <button type="button" disabled={i > idx || renewing} onClick={() => goStep(key)} aria-current={i === idx ? "step" : undefined}>{label}</button>
                        </li>
                    ))}
                </ol>

                {err && flow.step !== "pay" && <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {err}</p>}

                {flow.step === "package" && (
                    <PackageStep service={service} option={option} flow={flow} quote={quote} cat={cat.data}
                        onOption={chooseOption} onQty={(qty) => patch({ qty })} onNext={() => goStep("brief")} />
                )}

                {flow.step === "brief" && (
                    <>
                        {isChannel(service) ? (
                            <ExtChannelBrief token={token} service={service} option={option} brief={flow.brief} onChange={(brief) => patch({ brief })} />
                        ) : (
                            <ExtBrief token={token} service={service} brief={flow.brief} targeting={cat.data.targeting}
                                onChange={(brief) => patch({ brief })}
                                onSwitchService={cat.data.services.some((s) => s.key === "store_boost" && s.sellable) ? () => switchService("store_boost") : null} />
                        )}
                        <StickyBar summary={issue || "Looks good. Go to the next step."} disabled={!!issue} label="Next: check and pay" onClick={() => goStep("pay")} />
                    </>
                )}

                {flow.step === "pay" && (
                    <ExtReview service={service} option={option} flow={flow} quote={quote} catalog={cat.data} renew={renewing}
                        consent={consent} onConsent={setConsent} busy={busy} error={err}
                        onPay={pay} onTopUp={goTopUp} onEditBrief={() => goStep("brief")} onQty={(qty) => patch({ qty })} />
                )}
            </div>
        );
    }

    /* ---------------- home ---------------- */
    const c = cat.data;
    const groups = c ? EXT_GROUPS.map((g) => ({ ...g, items: c.services.filter((s) => s.group === g.key) })).filter((g) => g.items.length) : [];
    return (
        <>
            {saved && c?.services.some((s) => s.key === saved.serviceKey && s.sellable) && (
                <section className="ad-card ad-resume" role="status">
                    <Sparkles size={18} aria-hidden="true" />
                    <div><b>You did not finish your last order</b><small>Continue from where you stopped.</small></div>
                    <button type="button" className="ad-btn primary sm" onClick={resumeSaved}>Continue</button>
                    <button type="button" className="ad-ib" aria-label="Delete the unfinished order" onClick={discardSaved}><Trash2 size={16} /></button>
                </section>
            )}

            <section className="ps-how ex-how" aria-label="How it works">
                <ol>
                    <li><span className="ps-num">1</span><span><b>Choose a package</b><span>Pick a service, how long, and who should see it.</span></span></li>
                    <li><span className="ps-num">2</span><span><b>Tell us about it</b><span>A short brief: what to promote and one line about your offer.</span></span></li>
                    <li><span className="ps-num">3</span><span><b>Pay from credits</b><span>You see the full price first. Money is taken only when you press Pay.</span></span></li>
                    <li><span className="ps-num">4</span><span><b>Approve and track</b><span>We make the ad. Nothing goes live until you approve it.</span></span></li>
                </ol>
                <Expander title="How is the price decided?">
                    <ul>
                        <li>For ads: daily ad budget × number of days + a BBM service fee.</li>
                        <li>About 60% goes to Meta or Google to show your ad. About 40% pays our team for design, setup, targeting, the report and support.</li>
                        <li>Other services have one fixed fee, or a small cost per message.</li>
                        <li>You see the full price, with GST{c ? ` (${c.gstPercent}%)` : ""}, before you pay.</li>
                        <li>Every service ends with a results report, so you can see what you got.</li>
                    </ul>
                </Expander>
            </section>

            {err && <p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {err}</p>}
            {c && !c.accepting && (
                <div className="ex-banner warn" role="status">
                    <Clock size={16} aria-hidden="true" />
                    <span>Our team is fully booked right now, so new orders are paused.{c.nextAvailable ? ` Next available start date: ${fmtDate(c.nextAvailable)}.` : " Please check again soon."}</span>
                </div>
            )}

            {cat.loading && <div className="ps-grid"><span className="ad-sk tall" /><span className="ad-sk tall" /><span className="ad-sk tall" /></div>}
            {cat.error && <p className="ad-err" role="alert">{cat.error} <button type="button" className="ad-link" onClick={() => { setCat({ loading: true, data: null, error: null }); loadCatalog(); }}>Try again</button></p>}
            {c && !groups.length && <p className="ad-mute">No services are open right now. Please check again later.</p>}

            {groups.map((g) => (
                <section key={g.key} className="ps-group" aria-labelledby={`ex-g-${g.key}`}>
                    <div className="ps-group-h"><h2 id={`ex-g-${g.key}`}>{g.title}</h2><p>{g.help}</p></div>
                    <div className="ps-grid">
                        {g.items.map((s) => <ServiceCard key={s.id} s={s} accepting={c.accepting} onChoose={startFlow} />)}
                    </div>
                </section>
            ))}
        </>
    );
}

/* One service. Same layout for every card. */
function ServiceCard({ s, accepting, onChoose }) {
    const Icon = ICONS[s.key] || Megaphone;
    const from = s.options.length ? Math.min(...s.options.map(fromTotal)) : null;
    const live = s.sellable && s.options.length > 0;
    return (
        <article className={`ps-card ex-svc${live ? "" : " ex-soon"}`}>
            <div className="ps-card-main">
                <span className="ex-ico" aria-hidden="true"><Icon size={22} /></span>
                <div>
                    <div className="ps-card-top"><h3>{s.name}</h3>{!live && <span className="ps-badge">Coming soon</span>}</div>
                    <p className="ps-tag">{s.tagline}</p>
                </div>
            </div>
            <ul className="ps-chips" aria-label="Details">
                {live && <li>{s.options.length} package{s.options.length > 1 ? "s" : ""}</li>}
                {s.group === "paid" && <li>Ad design included</li>}
                <li>Results report included</li>
            </ul>
            <div className="ps-card-foot">
                {live && from != null
                    ? <p className="ps-price">Packages from<b>{money(from)}</b>+ GST</p>
                    : <p className="ps-price">We are getting this ready<b>Soon</b></p>}
                <button type="button" className="ad-btn primary" disabled={!live || !accepting} onClick={() => onChoose(s)}>{live ? "Choose" : "Coming soon"}</button>
            </div>
        </article>
    );
}

function PackageStep({ service, option, flow, quote, cat, onOption, onQty, onNext }) {
    const q = quote.data;
    const full = !cat.accepting || q?.reason === "CAPACITY_FULL";
    const canNext = !!q?.bookable && !quote.loading && !full;
    const multiQty = option.qtyChoices.length > 1;
    const msg = option.qtyLabel === "message";
    return (
        <>
            <section className="ad-card">
                <SecHead n="1" title="Choose a package" hint={service.tagline} />
                <div className="ex-opts" role="radiogroup" aria-label="Packages">
                    {service.options.map((o) => (
                        <button key={o.id} type="button" role="radio" aria-checked={o.id === option.id} className={`ex-opt${o.id === option.id ? " on" : ""}`} onClick={() => onOption(o)}>
                            <span className="ex-opt-h"><b>{o.name}</b>{o.badge ? <span className="ps-badge">{o.badge}</span> : null}</span>
                            <span className="ex-opt-p">{money(fromTotal(o))}<small> + GST{o.unitBudget > 0 && o.qtyChoices.length > 1 || o.qtyLabel === "day" ? ` · ${qtyText(o.defaultQty, o.qtyLabel)}` : ""}</small></span>
                            {o.description ? <span className="ad-mute">{o.description}</span> : null}
                            <ul className="ex-list">{(o.deliverables || []).map((d) => <li key={d}>{d}</li>)}</ul>
                        </button>
                    ))}
                </div>
            </section>

            {multiQty && (
                <section className="ad-card">
                    <SecHead n="2" title={qtyTitle(option.qtyLabel)}
                        hint={option.unitBudget > 0 && option.qtyLabel === "day"
                            ? `The price is worked out as daily budget × days + service fee. The smallest daily budget is ${money(option.minUnitBudget)}, because below that ads barely reach anyone.`
                            : msg ? "You pay for the messages you choose. Messages we do not send are returned to your credits." : undefined} />
                    <QtyChips choices={option.qtyChoices} value={flow.qty} label={option.qtyLabel} onChange={onQty} />
                </section>
            )}

            <PricePanel quote={quote} option={option} service={service} flow={flow} cat={cat} />

            <Expander title="How is the price decided?">
                <ul>
                    {option.unitBudget > 0
                        ? <li>{msg ? `Price = message cost (₹${option.unitBudget} per message × ${flow.qty}) + BBM service fee.` : `Price = ad budget (₹${option.unitBudget} per ${option.qtyLabel} × ${flow.qty}) + BBM service fee.`}</li>
                        : <li>One fixed fee for this service.</li>}
                    <li>The service fee pays for setup, checking, the results report and support.</li>
                    <li>You see the full price, with GST, before you pay. Nothing is taken until you press Pay.</li>
                </ul>
            </Expander>

            <StickyBar
                summary={quote.loading ? "Checking the price…" : q?.bookable ? `${money(q.total)} with GST${multiQty || option.qtyLabel === "day" ? ` · ${qtyText(flow.qty, option.qtyLabel)}` : ""}` : EXT_REASON[q?.reason] || quote.error?.message || "Choose a package"}
                disabled={!canNext} label="Next: your brief" onClick={onNext} />
        </>
    );
}

function PricePanel({ quote, option, service, flow, cat }) {
    const { loading, data: q, error } = quote;
    if (loading && !q) return <section className="ad-card"><span className="ad-sk" /><span className="ad-sk" /></section>;
    if (error || !q) return <section className="ad-card"><p className="ad-err" role="alert"><AlertTriangle size={16} aria-hidden="true" /> {error?.message || "Could not work out the price."}</p></section>;
    const wa = service.key === "whatsapp_broadcast";
    const perDay = option.qtyLabel === "day" && flow.qty > 0 ? q.ad_budget / flow.qty : null;
    const showQty = option.qtyChoices.length > 1 || option.qtyLabel === "day";
    return (
        <section className="ad-card ex-price" aria-live="polite">
            <div className="ps-total">
                <div><small>You pay</small><b>{money(q.total)}</b></div>
                {showQty && <span className="ps-chip d-mid">{qtyText(flow.qty, option.qtyLabel)}</span>}
            </div>
            <p className="ps-subline">{money(q.subtotal)} + {money(q.gst_amount)} GST</p>
            {q.ad_budget > 0 && (
                <>
                    {!wa && <PriceBar feeShare={q.fee_share_percent} />}
                    <dl className="ad-sum">
                        <div><dt>{wa ? "WhatsApp message cost (passed through)" : "Ad budget (paid to Meta or Google)"}</dt><dd>{money(q.ad_budget)}</dd></div>
                        <div><dt>{wa ? "BBM service fee (setup, checking, report)" : "BBM service fee (design, setup, report)"}</dt><dd>{money(q.service_fee)}</dd></div>
                    </dl>
                </>
            )}
            {perDay ? <p className="ad-mute">That is {money(perDay)} of ad budget per day.</p> : null}
            {q.estimates && (
                <p className="ex-est">
                    Estimated reach: <b>{rangeText(q.estimates.reach)} people</b> · Estimated clicks: <b>{rangeText(q.estimates.clicks)}</b>.
                    {" "}These are estimates only. They depend on your category and audience. No result is promised.
                </p>
            )}
            {!q.bookable && (
                <div className="ad-note bad" role="alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span>{EXT_REASON[q.reason] || "This can't be ordered right now."}{(q.next_available || cat.nextAvailable) ? ` Next available start date: ${fmtDate(q.next_available || cat.nextAvailable)}.` : ""}</span>
                </div>
            )}
        </section>
    );
}