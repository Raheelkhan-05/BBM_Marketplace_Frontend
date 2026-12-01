// CreativeStep.jsx — step 2: what gets shown.
//   banner placements : add one picture per required shape (exact ratio), optional caption, where a tap goes
//   product placements: choose which of your products to promote
// A live preview of the Home page (with the seller's own creative) sits beside the form (below it on phones).
import { useRef, useState } from "react";
import { Check, ImagePlus, Loader2, RefreshCw, Store, Package, AlertTriangle } from "lucide-react";
import { uploadCreative } from "../../../utils/adsApi.js";
import { SHAPE_BY_KEY } from "../../home/bannerShapes.js";
import ProductPicker from "./ProductPicker.jsx";
import AdPlacementPreview from "./AdPlacementPreview.jsx";

const MAX_BYTES = 2 * 1024 * 1024; // matches bannerImages.service.js
const TYPES = ["image/jpeg", "image/png", "image/webp"];

// What the seller sees for each picture size (plain words + an example in pixels).
const SHAPE_INFO = {
    wide: { name: "Wide picture", example: "1600 × 900" },
    landscape: { name: "Picture", example: "1200 × 900" },
    square: { name: "Square picture", example: "1080 × 1080" },
    portrait: { name: "Tall picture", example: "900 × 1200" },
};

const TIP = {
    home_hero: "Shown fully on every phone (about 360 px wide), so use big, bold text.",
    home_duo: "Each banner is about 300 px wide on a phone. Keep the text big.",
    home_strip: "Each tile is about 200 px wide on a phone. Use a logo and a few big words.",
};

function readDims(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const im = new Image();
        im.onload = () => { resolve({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(url); };
        im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
        im.src = url;
    });
}

function SecHead({ n, title, hint }) {
    return (
        <div className="ps-sec-h">
            <span className="ps-n" aria-hidden="true">{n}</span>
            <div><h3>{title}</h3>{hint ? <p>{hint}</p> : null}</div>
        </div>
    );
}

function UploadTile({ shape, url, busy, tip, error, onPick }) {
    const meta = SHAPE_BY_KEY[shape] || { label: shape, ratio: 1 };
    const info = SHAPE_INFO[shape] || { name: "Picture", example: "" };
    const inputRef = useRef(null);
    return (
        <div className="ad-up">
            <div className="ad-up-h"><b>{info.name} ({meta.label})</b>{url && !busy ? <span className="ps-added"><Check size={12} aria-hidden="true" /> Added</span> : null}</div>
            <button
                type="button" className={`ad-up-box${url ? " has" : ""}`} style={{ aspectRatio: String(meta.ratio) }}
                onClick={() => inputRef.current?.click()} disabled={busy}
                aria-label={url ? `Change the ${meta.label} picture` : `Add the ${meta.label} picture`}
            >
                {url && <img src={url} alt="" />}
                {!url && !busy && <span><ImagePlus size={22} aria-hidden="true" /> Add picture</span>}
                {busy && <span className="ad-up-busy"><Loader2 size={22} className="ad-spin" aria-hidden="true" /> Uploading…</span>}
                {url && !busy && <em><RefreshCw size={13} aria-hidden="true" /> Change</em>}
            </button>
            <input ref={inputRef} type="file" accept={TYPES.join(",")} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(shape, f); }} />
            {error && <p className="ad-err" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {error}</p>}
            <p className="ps-hint">
                <b>Size must be exactly {meta.label}</b>{info.example ? ` (for example ${info.example} pixels)` : ""}. JPG, PNG or WebP, up to 2 MB.
                {tip ? ` ${tip}` : ""}
            </p>
        </div>
    );
}

// onPickProduct({ id, name, image, brandName, price, masterPackSize }) lets the page show the product in the preview.
export default function CreativeStep({ token, placement, value, onChange, onPickProduct, shopName, picked }) {
    const [busy, setBusy] = useState({});
    const [errors, setErrors] = useState({});
    const set = (patch) => onChange({ ...value, ...patch });

    const pick = async (shape, file) => {
        const meta = SHAPE_BY_KEY[shape];
        const fail = (m) => setErrors((e) => ({ ...e, [shape]: m }));
        setErrors((e) => ({ ...e, [shape]: null }));
        if (!TYPES.includes(file.type)) return fail("Please use a JPG, PNG or WebP picture.");
        if (file.size > MAX_BYTES) return fail("This file is bigger than 2 MB. Please use a smaller one.");
        try {
            const { w, h } = await readDims(file);
            if (meta && Math.abs(w / h - meta.ratio) / meta.ratio > 0.01) {
                return fail(`This picture is ${w}×${h}. It must be exactly ${meta.label}.`);
            }
        } catch { return fail("We could not read this picture. Please try another."); }

        setBusy((b) => ({ ...b, [shape]: true }));
        const res = await uploadCreative(token, shape, file);
        setBusy((b) => ({ ...b, [shape]: false }));
        const url = res?.images?.[shape];
        if (!res?.success || !url) return fail(res?.message || "Upload failed. Please try again.");
        onChange({ ...value, images: { ...value.images, [shape]: url } });
    };

    const preview = <AdPlacementPreview placement={placement} creative={value} shopName={shopName} picked={picked} />;

    /* ---------- product placement ---------- */
    if (placement.kind === "product") {
        return (
            <div className="pv-split">
                <div className="pv-main">
                    <section className="ad-card">
                        <SecHead n="1" title="Choose the product to promote" hint="Pick one of your live products. Buyers will see it in this spot." />
                        <ProductPicker
                            token={token} selected={value.submissionId}
                            onSelect={(id, p) => {
                                set({ submissionId: id });
                                onPickProduct?.({
                                    id, name: p?.name, image: p?.image, brandName: p?.brandName,
                                    price: p?.price, masterPackSize: p?.masterPackSize,
                                });
                            }}
                        />
                    </section>
                </div>
                <aside className="pv-aside">{preview}</aside>
            </div>
        );
    }

    /* ---------- banner placement ---------- */
    const many = placement.aspectKeys.length > 1;
    return (
        <div className="pv-split">
            <div className="pv-main">
                <section className="ad-card">
                    <SecHead
                        n="1" title={many ? "Add your banner pictures" : "Add your banner picture"}
                        hint={many ? "Add one picture for each size, so your banner looks right on every screen." : "This picture is your banner. It is shown in full, nothing is cut."}
                    />
                    <div className="ad-up-grid">
                        {placement.aspectKeys.map((shape) => (
                            <UploadTile key={shape} shape={shape} url={value.images?.[shape]} tip={TIP[placement.key]} busy={!!busy[shape]} error={errors[shape]} onPick={pick} />
                        ))}
                    </div>
                    <label className="ad-field">
                        <span>Short text about your banner <small>(optional)</small></span>
                        <input type="text" maxLength={140} value={value.alt} onChange={(e) => set({ alt: e.target.value })} placeholder="Example: Factory prices on all fasteners" />
                    </label>
                </section>

                <section className="ad-card">
                    <SecHead n="2" title="Where should buyers go when they tap your banner?" />
                    <div className="ad-radio" role="radiogroup" aria-label="Where the banner opens">
                        <button type="button" role="radio" aria-checked={value.linkType === "shop"} className={value.linkType === "shop" ? "on" : ""} onClick={() => set({ linkType: "shop" })}>
                            <Store size={18} aria-hidden="true" /><span><b>My shop</b><small>Buyers see all your products.</small></span>
                        </button>
                        <button type="button" role="radio" aria-checked={value.linkType === "product"} className={value.linkType === "product" ? "on" : ""} onClick={() => set({ linkType: "product" })}>
                            <Package size={18} aria-hidden="true" /><span><b>One of my products</b><small>Buyers open that product.</small></span>
                        </button>
                    </div>
                    {value.linkType === "product" && (
                        <div style={{ marginTop: 12 }}>
                            <ProductPicker token={token} selected={value.linkSubmissionId} onSelect={(id) => set({ linkSubmissionId: id })} />
                        </div>
                    )}
                </section>
            </div>
            <aside className="pv-aside">{preview}</aside>
        </div>
    );
}