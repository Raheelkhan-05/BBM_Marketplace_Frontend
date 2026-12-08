// ExtChannelBrief.jsx — step 2 for Web Push, Buyer Newsletter, Email Campaign and WhatsApp Broadcast.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Bell, ImagePlus, Loader2, Package, Store, Upload, X } from "lucide-react";
import { uploadExtImages } from "../../../../utils/extApi.js";
import { fetchAudience, fetchIssues, fetchReach, uploadContactList } from "../../../../utils/extChannelsApi.js";
import ProductPicker from "../ProductPicker.jsx";
import { fmtDay } from "../adsHelpers.js";
import { nf, effectiveTarget } from "./extHelpers.js";
import { SecHead, Chip } from "./ExtParts.jsx";
import { TIMING, LIMITS, CONSENT_TEXT, emptyChannel, withOffer } from "./channelHelpers.js";
import "./grow-ads-ext-channels.css";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const toggle = (arr, v, max = 10) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.length >= max ? arr : [...arr, v]);
const Counter = ({ v, max }) => <small className="ex-count">{String(v || "").length}/{max}</small>;

/* ---------------- contact list: paste or upload, tick consent, check ---------------- */
function ListUpload({ token, channel, c, setC }) {
    const [text, setText] = useState("");
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const fileRef = useRef(null);
    const info = c.listInfo;

    const edit = (v) => { setText(v); setErr(null); if (c.stagingId) setC({ stagingId: "", listInfo: null }); };
    const readFile = async (e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        if (f.size > 1024 * 1024) return setErr("The file is bigger than 1 MB.");
        try { edit(await f.text()); } catch { setErr("We could not read this file. Please paste the list instead."); }
    };
    const check = async () => {
        setBusy(true); setErr(null);
        const res = await uploadContactList(token, { channel, text, consent });
        setBusy(false);
        if (!res.success) return setErr(res.message || "Could not check the list. Please try again.");
        setC({ stagingId: res.list.id, listInfo: res.list });
    };

    return (
        <>
            {info ? (
                <>
                    <ul className="ex-listinfo" aria-label="Result of the list check">
                        <li className="good"><b>{nf(info.valid)}</b><span>{channel === "email" ? "good emails" : "good numbers"}</span></li>
                        {info.dup > 0 && <li><b>{nf(info.dup)}</b><span>repeated, removed</span></li>}
                        {info.invalid > 0 && <li><b>{nf(info.invalid)}</b><span>not valid, removed</span></li>}
                        {info.suppressed > 0 && <li><b>{nf(info.suppressed)}</b><span>opted out, removed</span></li>}
                    </ul>
                    {info.sample?.length > 0 && <p className="ps-hint">For example: {info.sample.join(", ")}</p>}
                    <button type="button" className="ad-link" style={{ marginTop: 8 }} onClick={() => { setText(""); setConsent(false); setC({ stagingId: "", listInfo: null }); }}>Use a different list</button>
                </>
            ) : (
                <>
                    <label className="ad-field" style={{ marginTop: 0 }}>
                        <span>Paste your list, one contact per line</span>
                        <textarea rows={6} value={text} onChange={(e) => edit(e.target.value)}
                            placeholder={channel === "email" ? "Ravi Patel, ravi@shop.com\nmeena@trader.in" : "Ravi Patel, 98765 43210\n9123456780"} />
                    </label>
                    <div className="ex-tagrow" style={{ marginTop: 8 }}>
                        <button type="button" className="ad-btn ghost sm" onClick={() => fileRef.current?.click()}><Upload size={14} aria-hidden="true" /> Upload a .csv or .txt file</button>
                        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={readFile} />
                    </div>
                    <label className="ad-consent" style={{ marginTop: 12 }}>
                        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                        <span>{CONSENT_TEXT}</span>
                    </label>
                    <button type="button" className="ad-btn primary sm" style={{ marginTop: 12 }} disabled={busy || !consent || text.trim().length < 8} onClick={check}>
                        {busy ? <><Loader2 size={14} className="ad-spin" aria-hidden="true" /> Checking…</> : "Check my list"}
                    </button>
                </>
            )}
            {err && <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {err}</p>}
        </>
    );
}

/* ---------------- the brief ---------------- */
export default function ExtChannelBrief({ token, service, option, brief, onChange }) {
    const c = brief.channel || emptyChannel();
    const set = (p) => onChange(withOffer(service, { ...brief, ...p }));
    const setC = (p) => set({ channel: { ...c, ...p } });
    const target = effectiveTarget(service, brief);
    const key = service.key;
    const maxAud = option?.estimates?.max_audience;
    let n = 0;

    const [aud, setAud] = useState({ loading: false, cities: [], categories: [] });
    const [reach, setReach] = useState({ loading: false, data: null, error: null });
    const [issues, setIssues] = useState({ loading: false, list: [], error: null });
    const [up, setUp] = useState({ busy: false, error: null });
    const fileRef = useRef(null);

    useEffect(() => {
        if (key !== "web_push") return undefined;
        const ac = new AbortController();
        setAud((a) => ({ ...a, loading: true }));
        fetchAudience(token, ac.signal).then((r) => { if (!r.aborted) setAud({ loading: false, cities: r.success ? r.cities || [] : [], categories: r.success ? r.categories || [] : [] }); });
        return () => ac.abort();
    }, [token, key]);

    const cityKey = c.cities.join("|"), catKey = c.categories.join("|");
    useEffect(() => {
        if (key !== "web_push") return undefined;
        const ac = new AbortController();
        setReach((r) => ({ ...r, loading: true }));
        const t = setTimeout(async () => {
            const res = await fetchReach(token, c.cities, c.categories, ac.signal);
            if (res.aborted) return;
            setReach(res.success ? { loading: false, data: res.reach, error: null } : { loading: false, data: null, error: res.message || "Could not count the buyers." });
        }, 400);
        return () => { clearTimeout(t); ac.abort(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, key, cityKey, catKey]);

    useEffect(() => {
        if (key !== "buyer_newsletter") return undefined;
        const ac = new AbortController();
        setIssues({ loading: true, list: [], error: null });
        fetchIssues(token, ac.signal).then((r) => { if (!r.aborted) setIssues(r.success ? { loading: false, list: r.issues || [], error: null } : { loading: false, list: [], error: r.message || "Could not load the issues." }); });
        return () => ac.abort();
    }, [token, key]);

    const pickPicture = async (e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        if (!TYPES.includes(f.type)) return setUp({ busy: false, error: "Please use a JPG, PNG or WebP picture." });
        if (f.size > MAX_BYTES) return setUp({ busy: false, error: "This picture is bigger than 2 MB." });
        setUp({ busy: true, error: null });
        const res = await uploadExtImages(token, [f]);
        if (!res.success || !res.urls?.[0]) return setUp({ busy: false, error: res.message || "Upload failed. Please try again." });
        setUp({ busy: false, error: null });
        set({ images: [res.urls[0]] });
    };

    const r = reach.data;
    return (
        <div className="ps-slot ex-brief">
            {/* what to promote */}
            {service.needs !== "none" && (
                <section className="ad-card">
                    <SecHead n={++n} title={key === "buyer_newsletter" ? "What do you want to show?" : "Where should buyers go when they tap?"} />
                    <div className="ad-radio" role="radiogroup" aria-label="What to promote">
                        <button type="button" role="radio" aria-checked={brief.target === "shop"} className={brief.target === "shop" ? "on" : ""} onClick={() => set({ target: "shop" })}>
                            <Store size={18} aria-hidden="true" /><span><b>My shop</b><small>Buyers see all your products.</small></span>
                        </button>
                        <button type="button" role="radio" aria-checked={brief.target === "product"} className={brief.target === "product" ? "on" : ""} onClick={() => set({ target: "product" })}>
                            <Package size={18} aria-hidden="true" /><span><b>One of my products</b><small>Buyers open that product.</small></span>
                        </button>
                    </div>
                    {target === "product" && (
                        <div style={{ marginTop: 12 }}>
                            <ProductPicker token={token} selected={brief.submissionId}
                                onSelect={(id, p) => set({ submissionId: id, productName: p?.name || "", productImageOk: !!p?.image })} />
                            {brief.submissionId && !brief.productImageOk && (
                                <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> This product has no picture. Choose another product.</p>
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* ---------- web push ---------- */}
            {key === "web_push" && (
                <>
                    <section className="ad-card">
                        <SecHead n={++n} title="Which buyers should get it?" hint="Buyers are matched by their delivery city and the categories they browse. Leave a list empty to include everyone." />
                        <p className="ex-q">City</p>
                        {aud.loading ? <span className="ad-sk" /> : aud.cities.length === 0 ? <p className="ad-mute">No city data yet. Your notification will go to buyers in all cities.</p> : (
                            <div className="ex-chipset" role="group" aria-label="Cities">
                                {aud.cities.slice(0, 30).map((x) => <Chip key={x.name} on={c.cities.includes(x.name)} onClick={() => setC({ cities: toggle(c.cities, x.name) })}><span className="ex-cap">{x.name}</span></Chip>)}
                            </div>
                        )}
                        <p className="ex-q">Interested in <small>(optional)</small></p>
                        {aud.categories.length === 0 ? <p className="ad-mute">No category data yet.</p> : (
                            <div className="ex-chipset" role="group" aria-label="Categories">
                                {aud.categories.slice(0, 30).map((x) => <Chip key={x.name} on={c.categories.includes(x.name)} onClick={() => setC({ categories: toggle(c.categories, x.name) })}><span className="ex-cap">{x.name}</span></Chip>)}
                            </div>
                        )}
                        {reach.error ? <p className="ad-err" role="alert">{reach.error}</p> : r ? (
                            <>
                                <ul className="ex-reach" aria-live="polite">
                                    <li><b>{nf(r.matched)}</b><span>buyers match</span></li>
                                    <li><b>{nf(r.push)}</b><span>can get a browser or phone alert</span></li>
                                    <li><b>{nf(r.inapp)}</b><span>will also see it in the BBM Console</span></li>
                                </ul>
                                {Number(r.matched) === 0 && <div className="ad-note bad" role="alert"><AlertTriangle size={16} aria-hidden="true" /><span>No buyers match yet. Choose a wider audience.</span></div>}
                                <p className="ps-hint">
                                    Only buyers who allowed notifications get a browser alert. On iPhone, alerts reach only buyers who added BBM to their Home Screen{Number(r.ios) > 0 ? ` (${nf(r.ios)} matching buyers are iPhone-only)` : ""}. Everyone logged in can still see it in the Console.
                                    {maxAud ? ` Your package covers up to ${nf(maxAud)} buyers. If more match, we pick a fair random group.` : ""}
                                </p>
                            </>
                        ) : <p className="ad-mute" style={{ marginTop: 10 }}>Counting buyers…</p>}
                    </section>

                    <section className="ad-card">
                        <SecHead n={++n} title="Your notification" hint="Short and neutral works best. Our team checks every notification before it goes out." />
                        <label className="ad-field" style={{ marginTop: 0 }}><span>Title</span>
                            <input type="text" maxLength={LIMITS.pushTitle} value={c.title} onChange={(e) => setC({ title: e.target.value })} placeholder="Example: Pet bottles at factory price" />
                            <Counter v={c.title} max={LIMITS.pushTitle} /></label>
                        <label className="ad-field"><span>Message</span>
                            <input type="text" maxLength={LIMITS.pushBody} value={c.body} onChange={(e) => setC({ body: e.target.value })} placeholder="Example: Bulk orders from 500 pieces. Tap to see rates." />
                            <Counter v={c.body} max={LIMITS.pushBody} /></label>
                        <div className="ex-notif" aria-label="Preview">
                            <span className="ex-notif-ico" aria-hidden="true"><Bell size={16} /></span>
                            <div><b>{c.title || "Your title"}</b><p>{c.body || "Your message appears here."}</p><small>BBM · now</small></div>
                        </div>
                        <p className="ex-q" style={{ marginTop: 16 }}>Best time to send</p>
                        <div className="ex-chipset" role="radiogroup" aria-label="Best time">
                            {TIMING.map(([k, l]) => <Chip key={k} on={c.timing === k} onClick={() => setC({ timing: k })}>{l}</Chip>)}
                        </div>
                        <p className="ps-hint">Buyers get at most 1 promotional alert a day and 3 a week, and none between 9 pm and 9 am. We try your time and tell you when it is scheduled.</p>
                    </section>
                </>
            )}

            {/* ---------- newsletter ---------- */}
            {key === "buyer_newsletter" && (
                <>
                    <section className="ad-card">
                        <SecHead n={++n} title="Choose the issue" hint="Each issue has a few slots, so your offer is not lost among many. Book at least 3 days ahead." />
                        {issues.loading && <span className="ad-sk" />}
                        {issues.error && <p className="ad-err" role="alert">{issues.error}</p>}
                        {!issues.loading && !issues.error && !issues.list.length && <p className="ad-mute">No issue is open for booking right now. Please check again soon.</p>}
                        <ul className="ex-issues" role="radiogroup" aria-label="Newsletter issues">
                            {issues.list.map((i) => (
                                <li key={i.id}>
                                    <button type="button" role="radio" aria-checked={c.issueId === i.id} disabled={i.free < 1}
                                        onClick={() => setC({ issueId: i.id, issueLabel: fmtDay(i.date) })}>
                                        <b>{fmtDay(i.date)}</b><small>{i.free < 1 ? "All slots taken" : `${i.free} of ${i.slots} slots free`}</small>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                    <section className="ad-card">
                        <SecHead n={++n} title="Your slot" hint="This is what buyers see in the email." />
                        <label className="ad-field" style={{ marginTop: 0 }}><span>Headline</span>
                            <input type="text" maxLength={LIMITS.headline} value={c.headline} onChange={(e) => setC({ headline: e.target.value })} placeholder="Example: Factory prices on pet bottles" />
                            <Counter v={c.headline} max={LIMITS.headline} /></label>
                        <label className="ad-field"><span>Short text</span>
                            <textarea rows={3} maxLength={LIMITS.blurb} value={c.blurb} onChange={(e) => setC({ blurb: e.target.value })} />
                            <Counter v={c.blurb} max={LIMITS.blurb} /></label>
                        <p className="ex-q" style={{ marginTop: 14 }}>Picture <small>(optional)</small></p>
                        {brief.images[0] && (
                            <ul className="ex-thumbs"><li><img src={brief.images[0]} alt="" /><button type="button" aria-label="Remove this picture" onClick={() => set({ images: [] })}><X size={12} aria-hidden="true" /></button></li></ul>
                        )}
                        <button type="button" className="ad-btn ghost sm" disabled={up.busy} onClick={() => fileRef.current?.click()}>
                            {up.busy ? <><Loader2 size={14} className="ad-spin" aria-hidden="true" /> Uploading…</> : <><ImagePlus size={14} aria-hidden="true" /> {brief.images[0] ? "Change picture" : "Add picture"}</>}
                        </button>
                        <input ref={fileRef} type="file" accept={TYPES.join(",")} hidden onChange={pickPicture} />
                        {up.error && <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {up.error}</p>}
                        <p className="ps-hint">Wide pictures look best. JPG, PNG or WebP, up to 2 MB.</p>
                    </section>
                </>
            )}

            {/* ---------- email campaign ---------- */}
            {key === "email_campaign" && (
                <>
                    <section className="ad-card">
                        <SecHead n={++n} title="Your contact list" hint={`Only people who agreed to hear from you. Up to ${nf(maxAud || 5000)} contacts in this package.`} />
                        <ListUpload token={token} channel="email" c={c} setC={setC} />
                    </section>
                    <section className="ad-card">
                        <SecHead n={++n} title="Your email" hint="We design it with the BBM look and add an unsubscribe link. Keep it short and clear." />
                        <label className="ad-field" style={{ marginTop: 0 }}><span>Subject</span>
                            <input type="text" maxLength={LIMITS.subject} value={c.subject} onChange={(e) => setC({ subject: e.target.value })} placeholder="Example: New stock of pet bottles, bulk rates inside" />
                            <Counter v={c.subject} max={LIMITS.subject} /></label>
                        <label className="ad-field"><span>Preview line <small>(optional)</small></span>
                            <input type="text" maxLength={LIMITS.preheader} value={c.preheader} onChange={(e) => setC({ preheader: e.target.value })} />
                            <Counter v={c.preheader} max={LIMITS.preheader} /></label>
                        <label className="ad-field"><span>Message</span>
                            <textarea rows={7} maxLength={LIMITS.emailBody} value={c.emailBody} onChange={(e) => setC({ emailBody: e.target.value })} />
                            <Counter v={c.emailBody} max={LIMITS.emailBody} /></label>
                        <label className="ad-field"><span>Button text</span>
                            <input type="text" maxLength={LIMITS.cta} value={c.ctaLabel} onChange={(e) => setC({ ctaLabel: e.target.value })} /></label>
                    </section>
                </>
            )}

            {/* ---------- whatsapp broadcast ---------- */}
            {key === "whatsapp_broadcast" && (
                <>
                    <section className="ad-card">
                        <SecHead n={++n} title="Your customer list" hint="Indian mobile numbers of customers who agreed to get your messages. The number of messages you chose in the package must cover the whole list." />
                        <ListUpload token={token} channel="whatsapp" c={c} setC={setC} />
                    </section>
                    <section className="ad-card">
                        <SecHead n={++n} title="Your offer in one line" hint="We send it as an approved WhatsApp message. Approval of a new message can take 1 to 2 days." />
                        <label className="ad-field" style={{ marginTop: 0 }}><span>Offer or new stock</span>
                            <input type="text" maxLength={LIMITS.waOffer} value={c.waOffer} onChange={(e) => setC({ waOffer: e.target.value })} placeholder="Example: New stock of 1 litre pet bottles. Special rate till Sunday." />
                            <Counter v={c.waOffer} max={LIMITS.waOffer} /></label>
                    </section>
                </>
            )}

            {/* contact + notes */}
            <section className="ad-card">
                <SecHead n={++n} title="How can we reach you?" hint="Our team calls or messages you on WhatsApp to confirm everything." />
                <label className="ad-field" style={{ marginTop: 0 }}><span>Phone or WhatsApp number</span>
                    <input type="tel" inputMode="tel" maxLength={20} value={brief.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="98765 43210" /></label>
                <label className="ad-field"><span>Anything else we should know? <small>(optional)</small></span>
                    <textarea rows={3} maxLength={500} value={brief.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
            </section>
        </div>
    );
}