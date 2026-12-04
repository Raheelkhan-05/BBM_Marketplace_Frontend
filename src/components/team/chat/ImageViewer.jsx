// src/components/team/chat/ImageViewer.jsx
// Full-screen photo viewer (WhatsApp style): gallery of every photo in the thread, swipe / arrows to move,
// pinch / wheel / double-tap zoom, drag to pan, swipe up or down to close, Back button closes it,
// download + share, caption, sender and time. Gestures write straight to the DOM (no re-render per move).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, ImageOff, Loader2, Share2, ZoomIn, ZoomOut } from "lucide-react";
import { useSheetBehavior } from "../../../hooks/useSalesSheet.js";
import { dateTime, fileSize } from "../../sales/salesThreadFmt.js";
import "../../sales/chat-media.css";

const MAX_S = 6;
const DOUBLE_S = 2.5;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CAN_SHARE = typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";

async function fetchBlob(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("fetch failed");
    return r.blob();
}

// items: [{ path, url, name, size, type, sender, createdAt, body }]
export default function ImageViewer({ items, start = 0, origin = null, onClose, say }) {
    const [index, setIndex] = useState(start);
    const [anim, setAnim] = useState("open");
    const [chrome, setChrome] = useState(true);
    const [zoomed, setZoomed] = useState(false);
    const [status, setStatus] = useState({});          // path -> "ok" | "bad"
    const [busy, setBusy] = useState("");

    const rootRef = useRef(null);
    const stageRef = useRef(null);
    const slideRef = useRef(null);
    const panRef = useRef(null);
    const footRef = useRef(null);
    const stripRef = useRef(null);
    const view = useRef({ s: 1, x: 0, y: 0 });
    const ptrs = useRef(new Map());
    const g = useRef({});
    const idxRef = useRef(start); idxRef.current = index;
    const lastTap = useRef(null);
    const tapTimer = useRef(0);
    const closeFn = useRef(onClose); closeFn.current = onClose;
    const maxFoot = useRef(0);

    const item = items[index];
    const st = status[item?.path];

    useSheetBehavior(() => requestClose());   // scroll lock (native + Lenis) and Esc

    // ---- closing: the Back button / swipe-back closes the viewer, not the page ----
    const requestClose = useCallback(() => {
        if (window.history.state?.ivOpen) window.history.back();
        else closeFn.current();
    }, []);

    useEffect(() => {
        if (!window.history.state?.ivOpen) window.history.pushState({ ...(window.history.state || {}), ivOpen: true }, "");
        const pop = () => closeFn.current();
        window.addEventListener("popstate", pop);
        return () => window.removeEventListener("popstate", pop);
    }, []);

    useEffect(() => {
        const prev = document.activeElement;
        rootRef.current?.focus({ preventScroll: true });
        return () => { clearTimeout(tapTimer.current); try { prev?.focus?.({ preventScroll: true }); } catch { /* ignore */ } };
    }, []);

    // ---- view transform ----
    const apply = useCallback((smooth) => {
        const el = panRef.current;
        if (!el) return;
        const { s, x, y } = view.current;
        el.style.transition = smooth ? "transform .22s cubic-bezier(.2,.8,.2,1)" : "none";
        el.style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
    }, []);

    const bounds = useCallback((s) => {
        const sl = slideRef.current, im = panRef.current?.firstElementChild;
        if (!sl || !im) return { mx: 0, my: 0 };
        return {
            mx: Math.max(0, (im.clientWidth * s - sl.clientWidth) / 2),
            my: Math.max(0, (im.clientHeight * s - sl.clientHeight) / 2),
        };
    }, []);

    const setView = useCallback((s, x, y, smooth = false) => {
        const ns = clamp(s, 1, MAX_S);
        const { mx, my } = bounds(ns);
        view.current = { s: ns, x: ns === 1 ? 0 : clamp(x, -mx, mx), y: ns === 1 ? 0 : clamp(y, -my, my) };
        apply(smooth);
        const z = ns > 1.01;
        setZoomed((p) => (p === z ? p : z));
    }, [apply, bounds]);

    // cx, cy are relative to the centre of the picture area
    const zoomAt = useCallback((target, cx, cy, smooth) => {
        const { s, x, y } = view.current;
        const ns = clamp(target, 1, MAX_S);
        const k = ns / s;
        setView(ns, cx - (cx - x) * k, cy - (cy - y) * k, smooth);
    }, [setView]);

    const relXY = useCallback((cx, cy) => {
        const r = slideRef.current?.getBoundingClientRect();
        return r ? { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 } : { x: 0, y: 0 };
    }, []);

    // ---- navigation ----
    const go = useCallback((d) => {
        const n = idxRef.current + d;
        if (n < 0 || n >= items.length) return;
        idxRef.current = n;
        setAnim(d > 0 ? "next" : "prev");
        setIndex(n);
    }, [items.length]);

    const jumpTo = (i) => {
        if (i === idxRef.current) return;
        setAnim(i > idxRef.current ? "next" : "prev");
        idxRef.current = i;
        setIndex(i);
    };

    // a new picture always starts un-zoomed
    useLayoutEffect(() => {
        view.current = { s: 1, x: 0, y: 0 };
        setZoomed(false);
        const r = rootRef.current;
        if (r) { r.style.setProperty("--iv-a", "1"); r.classList.remove("dragging"); }
    }, [index]);

    // opening animation grows from the tapped thumbnail
    useLayoutEffect(() => {
        const sl = slideRef.current;
        if (!sl || !origin) return;
        const r = sl.getBoundingClientRect();
        sl.style.transformOrigin = `${origin.x - r.left}px ${origin.y - r.top}px`;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // keep the footer height at its largest so the picture never changes size between photos
    useLayoutEffect(() => {
        const el = footRef.current, root = rootRef.current;
        if (!el || !root) return undefined;
        const set = () => {
            maxFoot.current = Math.max(maxFoot.current, el.offsetHeight);
            root.style.setProperty("--iv-fh", `${maxFoot.current}px`);
        };
        set();
        if (typeof ResizeObserver === "undefined") return undefined;
        const ro = new ResizeObserver(set);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        [-1, 1].forEach((d) => {
            const n = items[index + d];
            if (n?.url) { const im = new Image(); im.src = n.url; }
        });
        stripRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }, [index, items]);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
            else if (e.key === "+" || e.key === "=") zoomAt(view.current.s * 1.5, 0, 0, true);
            else if (e.key === "-") zoomAt(view.current.s / 1.5, 0, 0, true);
            else if (e.key === "0") setView(1, 0, 0, true);
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [go, zoomAt, setView]);

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return undefined;
        const onWheel = (e) => {
            e.preventDefault();
            const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
            const p = relXY(e.clientX, e.clientY);
            zoomAt(view.current.s * f, p.x, p.y, false);
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [relXY, zoomAt]);

    // ---- gestures ----
    const toggleZoom = (p) => (view.current.s > 1.05 ? setView(1, 0, 0, true) : zoomAt(DOUBLE_S, p.x, p.y, true));

    const onDown = (e) => {
        if (e.target.closest?.("button, a")) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const gs = g.current;
        if (ptrs.current.size === 1) {
            Object.assign(gs, {
                mode: "", sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false,
                bx: view.current.x, by: view.current.y, dx: 0, dy: 0, type: e.pointerType,
                onImg: !!e.target.closest?.(".iv-img"), pan: view.current.s > 1.01,
            });
        } else if (ptrs.current.size === 2) {
            const [a, b] = [...ptrs.current.values()];
            Object.assign(gs, {
                mode: "pinch", moved: true, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: view.current.s,
                bx: view.current.x, by: view.current.y, m0: relXY((a.x + b.x) / 2, (a.y + b.y) / 2),
            });
            rootRef.current?.classList.remove("dragging");
            rootRef.current?.style.setProperty("--iv-a", "1");
        }
    };

    const onMove = (e) => {
        const p = ptrs.current.get(e.pointerId);
        if (!p) return;
        p.x = e.clientX; p.y = e.clientY;
        const gs = g.current;

        if (gs.mode === "pinch" && ptrs.current.size >= 2) {
            const [a, b] = [...ptrs.current.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const m = relXY((a.x + b.x) / 2, (a.y + b.y) / 2);
            const ns = clamp(gs.s0 * d / gs.d0, 1, MAX_S);
            const k = ns / gs.s0;
            setView(ns, m.x - (gs.m0.x - gs.bx) * k, m.y - (gs.m0.y - gs.by) * k);
            return;
        }
        if (ptrs.current.size !== 1) return;

        const dx = e.clientX - gs.sx, dy = e.clientY - gs.sy;
        if (!gs.moved && Math.hypot(dx, dy) > 8) gs.moved = true;
        if (!gs.moved) return;

        if (gs.pan) { gs.mode = "pan"; setView(view.current.s, gs.bx + dx, gs.by + dy); return; }

        if (!gs.mode) gs.mode = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
        const el = panRef.current;
        if (!el) return;
        el.style.transition = "none";

        if (gs.mode === "h") {
            gs.dx = dx;
            const nb = items[idxRef.current + (dx < 0 ? 1 : -1)];
            el.style.transform = `translate3d(${nb ? dx : dx * 0.25}px,0,0)`;
        } else {
            gs.dy = dy;
            const root = rootRef.current;
            root?.classList.add("dragging");
            root?.style.setProperty("--iv-a", String(1 - Math.min(Math.abs(dy) / 420, 0.75)));
            el.style.transform = `translate3d(0,${dy}px,0) scale(${1 - Math.min(Math.abs(dy) / 1200, 0.2)})`;
        }
    };

    const onTap = (e, gs) => {
        const now = performance.now();
        const last = lastTap.current;
        if (last && now - last.t < 300 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 32) {
            clearTimeout(tapTimer.current);
            lastTap.current = null;
            toggleZoom(relXY(e.clientX, e.clientY));
            return;
        }
        if (gs.type === "mouse" && !gs.onImg) { requestClose(); return; }
        lastTap.current = { t: now, x: e.clientX, y: e.clientY };
        clearTimeout(tapTimer.current);
        const touch = gs.type !== "mouse";
        tapTimer.current = setTimeout(() => {
            lastTap.current = null;
            if (touch) setChrome((c) => !c);
        }, 280);
    };

    const onUp = (e) => {
        if (!ptrs.current.has(e.pointerId)) return;
        ptrs.current.delete(e.pointerId);
        const gs = g.current;

        if (gs.mode === "pinch") {
            if (view.current.s < 1.05) setView(1, 0, 0, true);
            if (ptrs.current.size === 1) {
                const [r] = [...ptrs.current.values()];
                Object.assign(gs, {
                    mode: "", pan: view.current.s > 1.05, sx: r.x, sy: r.y,
                    bx: view.current.x, by: view.current.y, moved: true, t0: performance.now(), dx: 0, dy: 0,
                });
            }
            return;
        }
        if (ptrs.current.size) return;

        const dt = Math.max(performance.now() - gs.t0, 1);
        if (gs.mode === "h") {
            const dir = gs.dx < 0 ? 1 : -1;
            const fast = Math.abs(gs.dx) / dt > 0.5;
            if (e.type === "pointerup" && (Math.abs(gs.dx) > window.innerWidth * 0.2 || fast) && Math.abs(gs.dx) > 30 && items[idxRef.current + dir]) go(dir);
            else apply(true);
        } else if (gs.mode === "v") {
            const fast = Math.abs(gs.dy) / dt > 0.6 && Math.abs(gs.dy) > 40;
            if (e.type === "pointerup" && (Math.abs(gs.dy) > 110 || fast)) requestClose();
            else {
                apply(true);
                rootRef.current?.style.setProperty("--iv-a", "1");
                rootRef.current?.classList.remove("dragging");
            }
        } else if (!gs.moved && e.type === "pointerup") {
            onTap(e, gs);
        }
        gs.mode = "";
    };

    // ---- actions ----
    const download = async () => {
        if (busy || !item?.url) return;
        setBusy("dl");
        try {
            const blob = await fetchBlob(item.url);
            const href = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = href; a.download = item.name || "photo";
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(href), 5000);
        } catch {
            window.open(item.url, "_blank", "noopener");
            say?.("Couldn't save it directly, so it was opened in a new tab.");
        } finally { setBusy(""); }
    };

    const share = async () => {
        if (busy || !item?.url) return;
        setBusy("sh");
        try {
            const blob = await fetchBlob(item.url);
            const file = new File([blob], item.name || "photo", { type: blob.type || item.type || "image/jpeg" });
            if (!navigator.canShare({ files: [file] })) throw new Error("unsupported");
            await navigator.share({ files: [file], title: item.name || "Photo" });
        } catch (e) {
            if (e?.name !== "AbortError") say?.("Sharing isn't available for this photo.");
        } finally { setBusy(""); }
    };

    if (!item) return null;
    const multi = items.length > 1;
    const meta = [item.name, item.size ? fileSize(item.size) : ""].filter(Boolean).join(" · ");

    return createPortal(
        <div ref={rootRef} className={`iv${chrome ? "" : " hide"}`} role="dialog" aria-modal="true" aria-label="Photo viewer" tabIndex={-1} data-lenis-prevent>
            <div ref={stageRef} className={`iv-stage${zoomed ? " zoomed" : ""}`}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
                <div key={item.path} ref={slideRef} className={`iv-slide ${anim}`}>
                    <div ref={panRef} className="iv-pan">
                        {item.url && st !== "bad" && (
                            <img className={`iv-img${st === "ok" ? " in" : ""}`} src={item.url} alt={item.name || "Photo"} draggable={false}
                                onLoad={() => setStatus((s) => ({ ...s, [item.path]: "ok" }))}
                                onError={() => setStatus((s) => ({ ...s, [item.path]: "bad" }))} />
                        )}
                    </div>
                    {!st && item.url && <Loader2 size={30} className="iv-rot iv-spin" aria-label="Loading" />}
                    {(st === "bad" || !item.url) && (
                        <div className="iv-err" role="alert">
                            <ImageOff size={34} />
                            <p>This photo can't be previewed here.</p>
                            {item.url && (
                                <div>
                                    <button type="button" className="iv-pill" onClick={download}>Download</button>
                                    <a className="iv-pill" href={item.url} target="_blank" rel="noreferrer">Open in new tab</a>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <div className="iv-bar iv-top">
                <button type="button" className="iv-btn" aria-label="Close photo viewer" onClick={requestClose}><ArrowLeft size={22} /></button>
                <div className="iv-t">
                    <b>{item.sender || "Photo"}</b>
                    <small>{item.createdAt ? dateTime(item.createdAt) : ""}{multi ? `${item.createdAt ? " · " : ""}${index + 1} of ${items.length}` : ""}</small>
                </div>
                <div className="iv-acts">
                    <button type="button" className="iv-btn iv-zoom" aria-label="Zoom out" onClick={() => zoomAt(view.current.s / 1.5, 0, 0, true)}><ZoomOut size={20} /></button>
                    <button type="button" className="iv-btn iv-zoom" aria-label="Zoom in" onClick={() => zoomAt(view.current.s * 1.5, 0, 0, true)}><ZoomIn size={20} /></button>
                    {CAN_SHARE && (
                        <button type="button" className="iv-btn" aria-label="Share photo" disabled={!!busy || !item.url} onClick={share}>
                            {busy === "sh" ? <Loader2 size={20} className="iv-rot" /> : <Share2 size={20} />}
                        </button>
                    )}
                    <button type="button" className="iv-btn" aria-label="Download photo" disabled={!!busy || !item.url} onClick={download}>
                        {busy === "dl" ? <Loader2 size={20} className="iv-rot" /> : <Download size={20} />}
                    </button>
                </div>
            </div>

            {multi && index > 0 && (
                <button type="button" className="iv-btn iv-nav l" aria-label="Previous photo" onClick={() => go(-1)}><ChevronLeft size={26} /></button>
            )}
            {multi && index < items.length - 1 && (
                <button type="button" className="iv-btn iv-nav r" aria-label="Next photo" onClick={() => go(1)}><ChevronRight size={26} /></button>
            )}

            <div ref={footRef} className="iv-bar iv-bot">
                {item.body && <p className="iv-cap">{item.body}</p>}
                {meta && <small className="iv-meta">{meta}</small>}
                {multi && (
                    <div className="iv-strip" ref={stripRef} role="tablist" aria-label="All photos">
                        {items.map((it, i) => (
                            <button key={it.path} type="button" className="iv-th" role="tab" aria-selected={i === index}
                                aria-current={i === index} aria-label={`Photo ${i + 1}`} onClick={() => jumpTo(i)}>
                                <img src={it.url} alt="" loading="lazy" draggable={false} />
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}