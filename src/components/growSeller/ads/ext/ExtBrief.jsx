// ExtBrief.jsx — step 2: a short brief in plain words. Sellers never see raw Meta targeting.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ImagePlus, Loader2, Package, Store, X } from "lucide-react";
import { fetchMyAdProducts } from "../../../../utils/adsApi.js";
import { uploadExtImages } from "../../../../utils/extApi.js";
import ProductPicker from "../ProductPicker.jsx";
import { STATES, clean, effectiveTarget } from "./extHelpers.js";
import { SecHead, Chip } from "./ExtParts.jsx";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const toggle = (arr, v, max = 99) => (arr.includes(v) ? arr.filter((x) => x !== v) : arr.length >= max ? arr : [...arr, v]);

export default function ExtBrief({ token, service, brief, targeting: lists, onChange, onSwitchService }) {
    const set = (p) => onChange({ ...brief, ...p });
    const setT = (p) => onChange({ ...brief, targeting: { ...brief.targeting, ...p } });
    const t = brief.targeting;
    const target = effectiveTarget(service, brief);

    const [tag, setTag] = useState("");
    const [up, setUp] = useState({ busy: false, error: null });
    const fileRef = useRef(null);

    // A product can only be promoted if the seller has a live product (the server checks the picture too).
    const [pc, setPc] = useState({ loading: false, total: null });
    useEffect(() => {
        if (target !== "product" || !token) return undefined;
        const ac = new AbortController();
        setPc({ loading: true, total: null });
        fetchMyAdProducts(token, { limit: 1 }, ac.signal).then((res) => {
            if (res.aborted) return;
            setPc({ loading: false, total: res.success ? res.totalAll ?? 0 : null });
        });
        return () => ac.abort();
    }, [token, target]);

    let i = 0;
    const num = { what: service.needs !== "none" ? ++i : 0, offer: ++i, aud: service.hasTargeting ? ++i : 0, contact: ++i };

    const addTag = () => {
        const v = clean(tag).slice(0, 60);
        if (v && !t.categories.some((c) => c.toLowerCase() === v.toLowerCase()) && t.categories.length < 10) setT({ categories: [...t.categories, v] });
        setTag("");
    };

    const pickFiles = async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        if (!files.length) return;
        const room = 5 - brief.images.length;
        if (files.length > room) return setUp({ busy: false, error: `You can add up to 5 pictures. ${room > 0 ? `Choose ${room} or fewer.` : "Remove one first."}` });
        for (const f of files) {
            if (!TYPES.includes(f.type)) return setUp({ busy: false, error: "Please use JPG, PNG or WebP pictures." });
            if (f.size > MAX_BYTES) return setUp({ busy: false, error: "A picture is bigger than 2 MB. Please use a smaller one." });
        }
        setUp({ busy: true, error: null });
        const res = await uploadExtImages(token, files);
        if (!res.success || !res.urls?.length) return setUp({ busy: false, error: res.message || "Upload failed. Please try again." });
        setUp({ busy: false, error: null });
        set({ images: [...brief.images, ...res.urls].slice(0, 5) });
    };

    return (
        <div className="ps-slot ex-brief">
            {/* what to promote */}
            {service.needs !== "none" && (
                <section className="ad-card">
                    <SecHead n={num.what} title="What do you want to promote?" />
                    {service.needs === "shop_or_product" && (
                        <div className="ad-radio" role="radiogroup" aria-label="What to promote">
                            <button type="button" role="radio" aria-checked={brief.target === "shop"} className={brief.target === "shop" ? "on" : ""} onClick={() => set({ target: "shop" })}>
                                <Store size={18} aria-hidden="true" /><span><b>My shop</b><small>Buyers see all your products.</small></span>
                            </button>
                            <button type="button" role="radio" aria-checked={brief.target === "product"} className={brief.target === "product" ? "on" : ""} onClick={() => set({ target: "product" })}>
                                <Package size={18} aria-hidden="true" /><span><b>One of my products</b><small>Buyers open that product.</small></span>
                            </button>
                        </div>
                    )}
                    {target === "shop" && service.needs === "shop" && <p className="ad-mute">Your BBM shop page. Buyers who tap the ad see all your products.</p>}
                    {target === "product" && (
                        pc.total === 0 ? (
                            <div className="ad-note warn" role="alert">
                                <AlertTriangle size={16} aria-hidden="true" />
                                <span>
                                    You need at least one live product with a good picture to promote a product. Add and publish a product first.
                                    {onSwitchService && <> Or <button type="button" className="ad-link" onClick={onSwitchService}>choose Store Boost instead</button>.</>}
                                </span>
                            </div>
                        ) : (
                            <div style={{ marginTop: service.needs === "shop_or_product" ? 12 : 0 }}>
                                <ProductPicker token={token} selected={brief.submissionId}
                                    onSelect={(id, p) => set({ submissionId: id, productName: p?.name || "", productImageOk: !!p?.image })} />
                                {brief.submissionId && !brief.productImageOk && (
                                    <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> This product has no picture. Ads need a good picture. Choose another product.</p>
                                )}
                            </div>
                        )
                    )}
                </section>
            )}

            {/* the offer */}
            <section className="ad-card">
                {service.needs !== "none" ? (
                    <>
                        <SecHead n={num.offer} title="Your offer in one line" hint="This is the main line of your ad. Keep it simple and true." />
                        <label className="ad-field" style={{ marginTop: 0 }}>
                            <span>Offer or special point</span>
                            <input type="text" maxLength={200} value={brief.offer} onChange={(e) => set({ offer: e.target.value })} placeholder="Example: Factory prices on pet bottles, bulk orders only" />
                        </label>
                        <p className="ps-hint">Avoid claims like “No.1 in India” or “100% cure”. We rewrite risky claims in neutral words.</p>
                    </>
                ) : (
                    <>
                        <SecHead n={num.offer} title="What do you need?" hint="Tell us in a few words. Our team will call you to confirm the details." />
                        <label className="ad-field" style={{ marginTop: 0 }}>
                            <span>Your request</span>
                            <textarea rows={4} maxLength={500} value={brief.notes} onChange={(e) => set({ notes: e.target.value })} />
                        </label>
                    </>
                )}
            </section>

            {/* who should see it */}
            {service.hasTargeting && (
                <section className="ad-card">
                    <SecHead n={num.aud} title="Who should see your ad?" hint="Choose in simple words. Our team sets it up on Meta or Google for you." />

                    <p className="ex-q">Where are your buyers?</p>
                    <div className="ex-chipset" role="radiogroup" aria-label="Location">
                        {lists.locations.map(([k, l]) => <Chip key={k} on={t.location === k} onClick={() => setT({ location: k })}>{l}</Chip>)}
                    </div>
                    {t.location === "selected_states" && (
                        <div className="ex-states" data-lenis-prevent role="group" aria-label="States (up to 10)">
                            {STATES.map((s) => (
                                <label key={s} className="ex-check">
                                    <input type="checkbox" checked={t.states.includes(s)} disabled={!t.states.includes(s) && t.states.length >= 10}
                                        onChange={() => setT({ states: toggle(t.states, s, 10) })} /> {s}
                                </label>
                            ))}
                        </div>
                    )}

                    <p className="ex-q">What type of buyers?</p>
                    <div className="ex-chipset" role="group" aria-label="Buyer types">
                        {lists.buyerTypes.map(([k, l]) => <Chip key={k} on={t.buyerTypes.includes(k)} onClick={() => setT({ buyerTypes: toggle(t.buyerTypes, k) })}>{l}</Chip>)}
                    </div>

                    <p className="ex-q">Which product categories are they interested in? <small>(optional)</small></p>
                    <div className="ex-tagrow">
                        <input type="text" maxLength={60} value={tag} placeholder="Example: Plastic bottles" aria-label="Add a category"
                            onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }} />
                        <button type="button" className="ad-btn ghost sm" onClick={addTag} disabled={!clean(tag) || t.categories.length >= 10}>Add</button>
                    </div>
                    {t.categories.length > 0 && (
                        <ul className="ex-tags" aria-label="Chosen categories">
                            {t.categories.map((c) => (
                                <li key={c}>{c}<button type="button" aria-label={`Remove ${c}`} onClick={() => setT({ categories: t.categories.filter((x) => x !== c) })}><X size={12} aria-hidden="true" /></button></li>
                            ))}
                        </ul>
                    )}

                    <p className="ex-q">Size of the buyer's business</p>
                    <div className="ex-chipset" role="radiogroup" aria-label="Business size">
                        {lists.sizes.map(([k, l]) => <Chip key={k} on={t.businessSize === k} onClick={() => setT({ businessSize: k })}>{l}</Chip>)}
                    </div>

                    <p className="ex-q">Language of the ad</p>
                    <div className="ex-chipset" role="group" aria-label="Languages">
                        {lists.languages.map(([k, l]) => <Chip key={k} on={t.languages.includes(k)} onClick={() => setT({ languages: toggle(t.languages, k) })}>{l}</Chip>)}
                    </div>

                    <details className="ps-exp" style={{ marginTop: 16 }}>
                        <summary><span>Advanced: age and gender</span></summary>
                        <div className="ps-exp-body">
                            <p className="ad-mute">The usual choice is age 25 to 55, all genders. Change this only if you are sure.</p>
                            <div className="ex-age">
                                <label className="ad-field"><span>Youngest age</span>
                                    <input type="number" inputMode="numeric" min={18} max={65} value={t.ageMin} onChange={(e) => setT({ ageMin: Number(e.target.value) || 18 })} /></label>
                                <label className="ad-field"><span>Oldest age</span>
                                    <input type="number" inputMode="numeric" min={18} max={65} value={t.ageMax} onChange={(e) => setT({ ageMax: Number(e.target.value) || 65 })} /></label>
                            </div>
                            <div className="ex-chipset" role="radiogroup" aria-label="Gender" style={{ marginTop: 10 }}>
                                {lists.genders.map(([k, l]) => <Chip key={k} on={t.gender === k} onClick={() => setT({ gender: k })}>{l}</Chip>)}
                            </div>
                        </div>
                    </details>
                </section>
            )}

            {/* contact + extras */}
            <section className="ad-card">
                <SecHead n={num.contact} title="How can we reach you?" hint="Our team calls or messages you on WhatsApp to confirm everything." />
                <label className="ad-field" style={{ marginTop: 0 }}>
                    <span>Phone or WhatsApp number</span>
                    <input type="tel" inputMode="tel" maxLength={20} value={brief.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="98765 43210" />
                </label>
                {service.needs !== "none" && (
                    <label className="ad-field">
                        <span>Anything else we should know? <small>(optional)</small></span>
                        <textarea rows={3} maxLength={500} value={brief.notes} onChange={(e) => set({ notes: e.target.value })} />
                    </label>
                )}

                <p className="ex-q" style={{ marginTop: 16 }}>Your logo or product pictures <small>(optional, up to 5)</small></p>
                {brief.images.length > 0 && (
                    <ul className="ex-thumbs">
                        {brief.images.map((u) => (
                            <li key={u}><img src={u} alt="" loading="lazy" />
                                <button type="button" aria-label="Remove this picture" onClick={() => set({ images: brief.images.filter((x) => x !== u) })}><X size={12} aria-hidden="true" /></button></li>
                        ))}
                    </ul>
                )}
                <button type="button" className="ad-btn ghost sm" disabled={up.busy || brief.images.length >= 5} onClick={() => fileRef.current?.click()}>
                    {up.busy ? <><Loader2 size={14} className="ad-spin" aria-hidden="true" /> Uploading…</> : <><ImagePlus size={14} aria-hidden="true" /> Add pictures</>}
                </button>
                <input ref={fileRef} type="file" accept={TYPES.join(",")} multiple hidden onChange={pickFiles} />
                {up.error && <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {up.error}</p>}
                <p className="ps-hint">JPG, PNG or WebP, up to 2 MB each. Only use pictures and brand names you have the right to use.</p>
            </section>
        </div>
    );
}