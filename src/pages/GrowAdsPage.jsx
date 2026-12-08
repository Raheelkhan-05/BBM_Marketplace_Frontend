// src/pages/GrowAdsPage.jsx — route: /sell/ads  (seller "Promote" screen in the GROW shell)
//
// Tabs:  Book a spot (Home page placements)  |  Grow beyond BBM (external marketing services)  |  My ads
//   My ads has two lists: "On BBM Home" (slot bookings) and "Outside BBM" (external campaigns).
//
// Home spots flow: pick a spot (grouped: Product promotion / Digital marketing banners) -> Date and time -> Picture or Product -> Pay.
// Money safety (unchanged):
//   * nothing is charged until the seller ticks the consent box and presses Pay;
//   * the exact total the seller saw is sent with the booking; if the price moved the server refuses (409)
//     and we show the new price for a fresh confirmation;
//   * a retry of the same request re-uses one idempotency key, so a flaky network can never double-charge;
//   * short credits -> /sell/wallet?amount=<shortfall>&returnTo=/sell/ads?resume=1, and after a verified
//     top-up PaymentReturnPage sends the seller back here with the selection restored.
//     (External services use ?resume=ext the same way.)
// Deep links (notifications): /sell/ads?tab=external&order=<id> opens that external order, /sell/ads?tab=grow opens the services.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, Clock, ImageIcon, Info, MapPin, Megaphone, Package,
    Sparkles, TrendingUp, Trash2, Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useGrowSeller } from "../context/GrowSellerContext.js";
import { fetchPlacements, fetchQuote, postBooking, fetchMyBookings } from "../utils/adsApi.js";
import { fetchExtOrders } from "../utils/extApi.js";
import SlotPicker from "../components/growSeller/ads/SlotPicker.jsx";
import CreativeStep from "../components/growSeller/ads/CreativeStep.jsx";
import ReviewStep from "../components/growSeller/ads/ReviewStep.jsx";
import AdPlacementPreview, { PlacementMap } from "../components/growSeller/ads/AdPlacementPreview.jsx";
import { GROUPS, groupOf, orderOf, plainCopy, placementLabel, durText, pictureSize } from "../components/growSeller/ads/placementCopy.js";
import {
    money, fmtDateTime, endIso, newIdemKey, readDraft, writeDraft, clearDraft, emptyCreative,
    creativeReady, toCreativeInput, topUpPath, bookingState, REASON_TEXT,
} from "../components/growSeller/ads/adsHelpers.js";
import "../components/growSeller/ads/grow-ads.css";
import "../components/growSeller/ads/grow-ads-promote.css";
import "../components/growSeller/ads/ext/grow-ads-ext.css";
import ExtGrow from "../components/growSeller/ads/ext/ExtGrow.jsx";
import ExtOrders from "../components/growSeller/ads/ext/ExtOrders.jsx";

const stepsFor = (p) => [
    ["slot", "Date and time", CalendarDays],
    ["creative", p?.kind === "product" ? "Product" : "Picture", ImageIcon],
    ["review", "Pay", CheckCircle2],
];
const toTop = () => { try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* ignore */ } };

export default function GrowAdsPage() {
    const nav = useNavigate();
    const [sp, setSp] = useSearchParams();
    const { token, profile } = useAuth();
    const { say, refreshWallet } = useGrowSeller();
    // Shown on the ad itself ("Ad · <shop>"). Falls back to a neutral label if the profile has neither field.
    const shopName = profile?.shop_name || profile?.display_name || "Your shop";

    const [tab, setTab] = useState("book"); // book | grow | mine
    const [mineSub, setMineSub] = useState("home"); // home | ext
    const [pl, setPl] = useState({ loading: true, list: [], gstPercent: 18, error: null });
    const [flow, setFlow] = useState(null);  // { placementKey, start, hours, bid, creative, step }
    const [saved, setSaved] = useState(() => readDraft());
    const [done, setDone] = useState(null);  // { booking, placement }
    const [picked, setPicked] = useState(null); // product being promoted: { id, name, image, brandName, price, masterPackSize }
    const [quote, setQuote] = useState({ loading: false, data: null, error: null });
    const [quoteTick, setQuoteTick] = useState(0);
    const [availKey, setAvailKey] = useState(0);
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [bookErr, setBookErr] = useState(null);
    const [mine, setMine] = useState({ loading: false, list: [], error: null });

    // external services
    const [extResume, setExtResume] = useState(false);
    const [extFlowing, setExtFlowing] = useState(false);
    const [pendingRenew, setPendingRenew] = useState(null);
    const [openOrder, setOpenOrder] = useState(null);
    const [extAttn, setExtAttn] = useState(0); // external orders waiting for the seller's approval

    const placement = useMemo(() => pl.list.find((p) => p.key === flow?.placementKey) || null, [pl.list, flow?.placementKey]);

    /* ---------------- placements ---------------- */
    useEffect(() => {
        if (!token) return undefined;
        const ac = new AbortController();
        fetchPlacements(token, ac.signal).then((res) => {
            if (res.aborted) return;
            if (res.success) setPl({ loading: false, list: res.placements || [], gstPercent: Number(res.gstPercent) || 18, error: null });
            else setPl({ loading: false, list: [], gstPercent: 18, error: res.message || "Could not load the spots. Please try again." });
        });
        return () => ac.abort();
    }, [token]);

    /* ---------------- resume after the wallet top-up (Home spots) ---------------- */
    useEffect(() => {
        if (pl.loading || sp.get("resume") !== "1") return;
        const d = readDraft();
        setSp({}, { replace: true });
        if (!d || !pl.list.some((p) => p.key === d.placementKey)) return;
        const stillFuture = d.start && new Date(d.start).getTime() > Date.now();
        setFlow({
            placementKey: d.placementKey, start: stillFuture ? d.start : null, hours: d.hours, bid: Number(d.bid) || 0,
            creative: d.creative || emptyCreative(), step: stillFuture ? "review" : "slot",
        });
        setTab("book");
        say?.(stillFuture ? "Welcome back. Your booking is ready to confirm." : "That start time has passed. Please pick a new time.");
    }, [pl.loading, pl.list, sp, setSp, say]);

    /* ---------------- resume after the wallet top-up (external services) + deep links ---------------- */
    useEffect(() => {
        if (sp.get("resume") === "ext") {
            setTab("grow"); setExtResume(true); setSp({}, { replace: true });
            return;
        }
        const t = sp.get("tab"), o = sp.get("order");
        if (t || o) {
            if (t === "grow") setTab("grow");
            else if (t === "external" || o) { setTab("mine"); setMineSub("ext"); if (o) setOpenOrder(o); }
            setSp({}, { replace: true });
        }
    }, [sp, setSp]);

    // How many external orders wait for the seller's approval (red dot on the tab).
    useEffect(() => {
        if (!token) return undefined;
        const ac = new AbortController();
        fetchExtOrders(token, ac.signal).then((res) => {
            if (!res.aborted && res.success) setExtAttn((res.orders || []).filter((o) => o.status === "awaiting_approval").length);
        });
        return () => ac.abort();
    }, [token]);

    // Keep the draft fresh so a wallet round trip (or an accidental reload) never loses the selection.
    useEffect(() => { if (flow) writeDraft(flow); }, [flow]);

    /* ---------------- live quote ---------------- */
    const qKey = flow ? `${flow.placementKey}|${flow.start}|${flow.hours}|${flow.bid || 0}` : "";
    useEffect(() => {
        if (!flow?.start || !flow?.hours || !token) { setQuote({ loading: false, data: null, error: null }); return undefined; }
        const ac = new AbortController();
        setQuote((q) => ({ ...q, loading: true, error: null }));
        const t = setTimeout(async () => {
            const res = await fetchQuote(token, flow.placementKey, flow.start, flow.hours, ac.signal, flow.bid || 0);
            if (res.aborted) return;
            if (res.success) setQuote({ loading: false, data: res.quote, error: null });
            else setQuote({ loading: false, data: null, error: res });
        }, 250);
        return () => { clearTimeout(t); ac.abort(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, qKey, quoteTick]);

    /* ---------------- idempotency: one key per distinct request ---------------- */
    const idemRef = useRef(newIdemKey());
    const sig = flow ? `${qKey}|${JSON.stringify(flow.creative)}` : "";
    useEffect(() => { idemRef.current = newIdemKey(); setConsent(false); }, [sig]);
    // A new start time means the "slot taken" style message is no longer relevant.
    useEffect(() => { if (flow?.start) setBookErr(null); }, [flow?.start]);

    /* ---------------- my ads (Home spots) ---------------- */
    const loadMine = useCallback(async () => {
        setMine((m) => ({ ...m, loading: true, error: null }));
        const res = await fetchMyBookings(token);
        if (res.success) setMine({ loading: false, list: res.bookings || [], error: null });
        else setMine({ loading: false, list: [], error: res.message || "Could not load your ads." });
    }, [token]);
    useEffect(() => { if (tab === "mine" && token) loadMine(); }, [tab, token, loadMine]);

    /* ---------------- grouped placements for the home screen ---------------- */
    const groups = useMemo(
        () => GROUPS
            .map((g) => ({ ...g, items: pl.list.filter((p) => groupOf(p) === g.key).sort((a, b) => orderOf(a) - orderOf(b)) }))
            .filter((g) => g.items.length),
        [pl.list],
    );

    /* ---------------- actions ---------------- */
    const patch = (p) => setFlow((f) => (f ? { ...f, ...p } : f));
    const startFlow = (p) => {
        setDone(null); setBookErr(null); setPicked(null);
        setFlow({ placementKey: p.key, start: null, hours: p.minHours, bid: 0, creative: emptyCreative(), step: "slot" });
        setSaved(null); clearDraft(); toTop();
    };
    const resumeSaved = () => {
        const d = saved; if (!d) return;
        const ok = d.start && new Date(d.start).getTime() > Date.now();
        setFlow({ placementKey: d.placementKey, start: ok ? d.start : null, hours: d.hours, bid: Number(d.bid) || 0, creative: d.creative || emptyCreative(), step: ok ? d.step || "slot" : "slot" });
        setSaved(null); toTop();
    };
    const discardSaved = () => { clearDraft(); setSaved(null); };
    const leaveFlow = () => { setFlow(null); setQuote({ loading: false, data: null, error: null }); toTop(); };
    const goStep = (step) => { setBookErr(null); patch({ step }); toTop(); };
    const goTopUp = (shortfall) => { if (flow) writeDraft({ ...flow, step: "review" }); nav(topUpPath(shortfall)); };

    const openExtOrder = useCallback((id) => { setMineSub("ext"); setOpenOrder(id); setTab("mine"); toTop(); }, []);
    const renewExt = useCallback((order) => { setPendingRenew(order); setTab("grow"); toTop(); }, []);

    const slotOk = !!flow?.start && quote.data?.bookable === true;
    const creativeOk = creativeReady(placement, flow?.creative);

    const pay = async () => {
        if (busy || !consent || !flow || !placement || !quote.data) return;
        setBusy(true); setBookErr(null);
        const res = await postBooking(token, {
            placementKey: flow.placementKey, start: flow.start, hours: flow.hours,
            expectedTotal: quote.data.total, idempotencyKey: idemRef.current,
            ...(placement.biddable ? { bidPerHour: Math.max(0, Math.floor(Number(flow.bid) || 0)) } : {}),
            creative: toCreativeInput(placement, flow.creative),
        });
        setBusy(false);

        if (res.success) {
            clearDraft(); refreshWallet?.();
            setDone({ booking: res.booking, placement });
            setFlow(null); setAvailKey((k) => k + 1); toTop();
            return;
        }
        switch (res.code) {
            case "INSUFFICIENT_CREDITS":
                setQuoteTick((n) => n + 1); // refresh balance and shortfall; the review step then offers the top-up
                setBookErr(res.message || "You do not have enough credits for this booking.");
                break;
            case "PRICE_CHANGED": {
                const fresh = res.details?.quote;
                if (fresh) setQuote({ loading: false, data: fresh, error: null }); else setQuoteTick((n) => n + 1);
                setConsent(false);
                setBookErr(`The price has changed to ${money(res.details?.currentTotal ?? fresh?.total)}. Please check it and confirm again. No money was taken.`);
                break;
            }
            case "SLOT_TAKEN": case "BLACKED_OUT": case "OUT_OF_WINDOW": case "INVALID_START": case "PLACEMENT_UNAVAILABLE":
                setAvailKey((k) => k + 1); patch({ start: null, step: "slot" });
                setBookErr(REASON_TEXT[res.code] || res.message);
                say?.(REASON_TEXT[res.code] || res.message);
                break;
            default:
                setBookErr(res.message || "Something went wrong. No money was taken. Please try again.");
        }
    };

    /* ---------------- views ---------------- */
    const rank = quote.data?.bid?.rank ?? null;
    const creativePreview = placement && flow
        ? (
            <>
                {placement.biddable && Number(flow.bid) > 0 && (
                    <p className="ad-bid-sum"><TrendingUp size={14} aria-hidden="true" /> Extra money: <b>{money(flow.bid)}</b> per hour × {flow.hours} hours = <b>{money(Number(flow.bid) * Number(flow.hours))}</b> before GST{rank ? ` · you are #${rank}` : ""}</p>
                )}
                <AdPlacementPreview placement={placement} creative={flow.creative} shopName={shopName} picked={picked} rank={rank} />
            </>
        )
        : null;

    if (done) {
        const b = done.booking;
        const lab = placementLabel(done.placement);
        return (
            <div className="v ad-page">
                <section className="ad-card ad-done" role="status">
                    <CheckCircle2 size={44} aria-hidden="true" />
                    <h1>Your ad is booked</h1>
                    <p>{lab.name}: from <b>{fmtDateTime(b.start)}</b> to <b>{fmtDateTime(b.end)}</b> (India time).</p>
                    <p>{money(b.amount)} was taken from your credits{b.balance_after != null ? `. Balance now: ${money(b.balance_after)}` : ""}.</p>
                    <div className="ad-actions">
                        <button type="button" className="ad-btn primary" onClick={() => { setDone(null); setMineSub("home"); setTab("mine"); }}>See my ads</button>
                        <button type="button" className="ad-btn ghost" onClick={() => setDone(null)}>Book another</button>
                    </div>
                </section>
            </div>
        );
    }

    if (flow && placement) {
        const STEPS = stepsFor(placement);
        const idx = STEPS.findIndex((s) => s[0] === flow.step);
        const c = plainCopy(placement);
        return (
            <div className="v ad-page">
                <div className="ad-top">
                    <button type="button" className="ad-ib" aria-label="Go back to all spots" onClick={leaveFlow}><ChevronLeft size={20} /></button>
                    <div><h1>{c.name}</h1><p className="ad-mute">{c.kind === "Product" ? "Product promotion" : "Digital marketing: banner"} · {c.shareShort}</p></div>
                </div>

                <ol className="ad-steps" aria-label="Booking steps">
                    {STEPS.map(([key, label, Icon], i) => (
                        <li key={key} className={i === idx ? "on" : i < idx ? "done" : ""}>
                            <button type="button" disabled={i > idx} onClick={() => goStep(key)} aria-current={i === idx ? "step" : undefined}>
                                <Icon size={16} aria-hidden="true" /> {label}
                            </button>
                        </li>
                    ))}
                </ol>

                {bookErr && flow.step !== "review" && <p className="ad-err" role="alert">{bookErr}</p>}

                {flow.step === "slot" && (
                    <>
                        <section className="ad-card pv-where" aria-label="Where your ad shows">
                            <PlacementMap placement={placement} small />
                            <div>
                                <b>Where your ad shows</b>
                                <p className="pv-pos"><MapPin size={14} aria-hidden="true" /> {c.title}</p>
                                <p>{c.where}</p>
                                <span className={`pv-share${c.exclusive ? "" : " on"}`}>{c.shareShort}</span>
                            </div>
                        </section>
                        <PriceInfo placement={placement} />
                        <SlotPicker token={token} placement={placement} start={flow.start} hours={flow.hours} refreshKey={availKey}
                            onChange={({ start, hours }) => patch({ start, hours })} />
                        {placement.biddable && flow.start && (
                            <BidBox placement={placement} value={flow.bid || 0} hours={flow.hours} quote={quote} onChange={(bid) => patch({ bid })} />
                        )}
                        <StickyBar
                            summary={flow.start ? (
                                quote.loading ? "Checking the price…"
                                    : quote.data?.bookable ? `${money(quote.data.total)} with GST · ${durText(flow.hours)}`
                                        : REASON_TEXT[quote.data?.reason] || quote.error?.message || "Pick a start time"
                            ) : "Pick a date and a start time"}
                            sub={flow.start ? `${fmtDateTime(flow.start)} to ${fmtDateTime(endIso(flow.start, flow.hours))}` : null}
                            disabled={!slotOk || quote.loading}
                            label={placement.kind === "product" ? "Next: choose product" : "Next: add picture"}
                            onClick={() => goStep("creative")} />
                    </>
                )}

                {flow.step === "creative" && (
                    <>
                        <CreativeStep token={token} placement={placement} value={flow.creative}
                            onChange={(creative) => patch({ creative })} onPickProduct={setPicked}
                            shopName={shopName} picked={picked} />
                        <StickyBar summary={creativeOk ? "All done. Go to the next step." : "Please fill in what is still missing"} disabled={!creativeOk}
                            label="Next: check and pay" onClick={() => goStep("review")} />
                    </>
                )}

                {flow.step === "review" && (
                    <ReviewStep placement={placement} quote={quote} creativePreview={creativePreview}
                        consent={consent} onConsent={setConsent} busy={busy} error={bookErr}
                        onPay={pay} onTopUp={goTopUp} onChangeTime={() => goStep("slot")} />
                )}
            </div>
        );
    }

    /* ---------------- home: tabs ---------------- */
    const hideChrome = tab === "grow" && extFlowing; // an external order flow takes over the screen
    return (
        <div className="v ad-page">
            {!hideChrome && (
                <>
                    <div className="hh"><h1>Promote</h1><div className="live"><i />Get your shop and products in front of more buyers, on BBM and beyond</div></div>

                    <div className="ad-tabs" role="tablist" aria-label="Promote sections">
                        <button type="button" role="tab" aria-selected={tab === "book"} className={tab === "book" ? "on" : ""} onClick={() => setTab("book")}>Book a spot</button>
                        <button type="button" role="tab" aria-selected={tab === "grow"} className={tab === "grow" ? "on" : ""} onClick={() => setTab("grow")}>Grow beyond BBM</button>
                        <button type="button" role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")}>
                            My ads{extAttn > 0 && <i className="ex-dot" aria-label={`${extAttn} waiting for your approval`} />}
                        </button>
                    </div>
                </>
            )}

            {tab === "book" && (
                <>
                    {saved && (
                        <section className="ad-card ad-resume" role="status">
                            <Sparkles size={18} aria-hidden="true" />
                            <div><b>You did not finish your last booking</b><small>Continue from where you stopped.</small></div>
                            <button type="button" className="ad-btn primary sm" onClick={resumeSaved}>Continue</button>
                            <button type="button" className="ad-ib" aria-label="Delete the unfinished booking" onClick={discardSaved}><Trash2 size={16} /></button>
                        </section>
                    )}

                    <section className="ps-how" aria-label="How it works">
                        <ol>
                            <li><span className="ps-num">1</span><span><b>Choose a spot</b><span>Pick where your ad shows on the Home page.</span></span></li>
                            <li><span className="ps-num">2</span><span><b>Pick date and time</b><span>Choose the hours. You see the price first.</span></span></li>
                            <li><span className="ps-num">3</span><span><b>Add picture or product, then pay</b><span>Money is taken only when you press Pay.</span></span></li>
                        </ol>
                        <details className="ps-exp">
                            <summary><span><Info size={16} aria-hidden="true" /> How is the price decided?</span><ChevronDown size={18} className="ps-chev" aria-hidden="true" /></summary>
                            <div className="ps-exp-body">
                                <ul>
                                    <li>You pay for each hour your ad is shown.</li>
                                    <li>When many sellers want the same hour, that hour costs more. A quiet hour costs less.</li>
                                    <li>You see the full price before you pay. Nothing is taken until you press Pay.</li>
                                    <li>Money is taken from your BBM credits. GST {pl.gstPercent}% is added.</li>
                                </ul>
                            </div>
                        </details>
                    </section>

                    {pl.loading && <div className="ps-grid"><span className="ad-sk tall" /><span className="ad-sk tall" /><span className="ad-sk tall" /></div>}
                    {pl.error && <p className="ad-err" role="alert">{pl.error}</p>}
                    {!pl.loading && !pl.error && !pl.list.length && <p className="ad-mute">No spots are open for booking right now. Please check again later.</p>}

                    {groups.map((g) => (
                        <section key={g.key} className="ps-group" aria-labelledby={`ps-g-${g.key}`}>
                            <div className="ps-group-h">
                                <h2 id={`ps-g-${g.key}`}>{g.title}</h2>
                                <p>{g.help}</p>
                            </div>
                            <div className="ps-grid">
                                {g.items.map((p) => <PlacementCard key={p.key} p={p} onChoose={startFlow} />)}
                            </div>
                        </section>
                    ))}
                </>
            )}

            {tab === "grow" && (
                <ExtGrow
                    resume={extResume} onResumeDone={() => setExtResume(false)}
                    renew={pendingRenew} onRenewHandled={() => setPendingRenew(null)}
                    onOpenOrder={openExtOrder} onFlowChange={setExtFlowing} />
            )}

            {tab === "mine" && (
                <>
                    <div className="ex-seg" role="tablist" aria-label="Which ads">
                        <button type="button" role="tab" aria-selected={mineSub === "home"} onClick={() => setMineSub("home")}>On BBM Home</button>
                        <button type="button" role="tab" aria-selected={mineSub === "ext"} onClick={() => setMineSub("ext")}>
                            Outside BBM{extAttn > 0 && <i className="ex-dot" aria-label={`${extAttn} waiting for your approval`} />}
                        </button>
                    </div>

                    {mineSub === "ext" && (
                        <ExtOrders openId={openOrder} onOpenHandled={() => setOpenOrder(null)}
                            onRenew={renewExt} onGoGrow={() => setTab("grow")} onCount={setExtAttn} />
                    )}

                    {mineSub === "home" && (
                        <section aria-live="polite">
                            {mine.loading && <div className="ad-plgrid"><span className="ad-sk tall" /><span className="ad-sk tall" /></div>}
                            {mine.error && <p className="ad-err" role="alert">{mine.error} <button type="button" className="ad-link" onClick={loadMine}>Try again</button></p>}
                            {!mine.loading && !mine.error && !mine.list.length && <p className="ad-mute">You have not booked any ads yet.</p>}
                            <ul className="ad-mine">
                                {mine.list.map((b) => {
                                    const st = bookingState(b);
                                    const img = b.creative?.images?.wide || Object.values(b.creative?.images || {})[0];
                                    return (
                                        <li key={b.id} className="ad-card">
                                            {img ? <img src={img} alt="" loading="lazy" /> : <span className="ad-ph"><Package size={20} aria-hidden="true" /></span>}
                                            <div>
                                                <b>{b.placement?.name || "Ad"}</b>
                                                <small>{fmtDateTime(b.starts_at)} to {fmtDateTime(b.ends_at)} (India time)</small>
                                                <small>{money(b.amount)} with GST</small>
                                                {b.status === "removed" && (
                                                    <small className="ad-bad">Reason: {b.removed_reason}. {Number(b.refund_amount) > 0 ? `${money(b.refund_amount)} was returned to your credits.` : "No money was returned."}</small>
                                                )}
                                            </div>
                                            <span className={`ad-pill s-${st.key}`}>{st.label}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    )}
                </>
            )}
        </div>
    );
}

/* One spot. Same layout for every card: small page drawing + name, short tags, price + button. */
function PlacementCard({ p, onChoose }) {
    const c = plainCopy(p);
    const size = p.kind === "banner" ? pictureSize(p) : "";
    return (
        <article className="ps-card">
            <div className="ps-card-main">
                <PlacementMap placement={p} small />
                <div>
                    <div className="ps-card-top">
                        <h3>{c.name}</h3>
                        {c.badge ? <span className="ps-badge">{c.badge}</span> : null}
                    </div>
                    <p className="ps-tag">{c.tagline}</p>
                </div>
            </div>
            <ul className="ps-chips" aria-label="Details">
                <li><Users size={13} aria-hidden="true" /> {c.shareShort}</li>
                <li><Clock size={13} aria-hidden="true" /> At least {durText(p.minHours)}</li>
                {size ? <li><ImageIcon size={13} aria-hidden="true" /> {size}</li> : null}
            </ul>
            <div className="ps-card-foot">
                <p className="ps-price">From<b>{money(p.fromRate)}</b>per hour + GST</p>
                <button type="button" className="ad-btn primary" onClick={() => onChoose(p)}>Choose</button>
            </div>
        </article>
    );
}

/* Closed by default, so the date and time screen stays clean. */
function PriceInfo({ placement }) {
    const open = !!placement.unlimited;
    return (
        <details className="ps-exp">
            <summary><span><Info size={16} aria-hidden="true" /> How is the price decided?</span><ChevronDown size={18} className="ps-chev" aria-hidden="true" /></summary>
            <div className="ps-exp-body">
                <ul>
                    <li>Each hour has its own price. You see it inside the hour box.</li>
                    {open
                        ? <li>You can add extra money per hour to be shown first (optional).</li>
                        : <li>When more sellers book the same hour, its price goes up. A quiet hour costs less.</li>}
                    <li>You see the full price, with GST, before you pay.</li>
                </ul>
            </div>
        </details>
    );
}

function StickyBar({ summary, sub, label, disabled, onClick }) {
    return (
        <div className="ad-sticky">
            <div><b>{summary}</b>{sub && <small>{sub}</small>}</div>
            <button type="button" className="ad-btn primary" disabled={disabled} onClick={onClick}>{label}</button>
        </div>
    );
}

// Optional extra money per hour on top of the slot price. Highest amount is listed first in the shelf.
// Only shown when the server marks the placement `biddable`, so nothing here appears until the backend supports it.
function BidBox({ placement, value, hours, quote, onChange }) {
    const step = Number(placement.bidStep) || 5;
    const max = Number(placement.bidMax) || 1000;
    const b = quote.data?.bid || null; // { per_hour, top_bid, rank, listed }
    const set = (v) => onChange(Math.min(max, Math.max(0, Math.floor(Number(v) || 0))));
    return (
        <section className="ad-card ad-bid" aria-label="Be shown first">
            <h3><TrendingUp size={16} aria-hidden="true" /> Want to be shown first? <small>(optional)</small></h3>
            <p className="ad-mute">Sponsored products are shown in order of who pays more. Add extra money for each hour to come before other sellers. Even with ₹0, your product is shown, but after the sellers who paid extra.</p>
            <div className="ad-bid-row">
                <label className="ad-field">
                    <span>Extra money per hour (₹)</span>
                    <input type="number" inputMode="numeric" min={0} max={max} step={step} value={value} onChange={(e) => set(e.target.value)} />
                </label>
                <div className="ad-bid-chips" role="group" aria-label="Quick choices">
                    {[0, 10, 25, 50, 100].map((v) => (
                        <button key={v} type="button" className={`ad-chip${Number(value) === v ? " on" : ""}`} onClick={() => set(v)}>{v === 0 ? "No extra" : `+₹${v}`}</button>
                    ))}
                </div>
            </div>
            <p className="ad-mute">
                {value > 0 ? <>Extra cost: {money(value * hours)} for {durText(hours)}, plus GST. </> : null}
                {b?.top_bid != null ? <>Highest extra money for this time: <b>{money(b.top_bid)}</b> per hour. </> : null}
                {b?.rank ? <>With this amount you will be <b>#{b.rank}</b>{b.listed ? ` of ${b.listed}` : ""}. </> : null}
                Your position can change if another seller adds more money before your time starts.
            </p>
        </section>
    );
}