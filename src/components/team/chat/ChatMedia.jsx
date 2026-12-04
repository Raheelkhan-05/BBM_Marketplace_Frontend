// src/components/team/chat/ChatMedia.jsx
// Attachments inside a chat bubble: WhatsApp-style photo previews (single / grid), voice notes and file cards.
// Photos open in the in-app viewer (ImageViewer) through onOpenImage(path, element), never in a new tab.
import { memo, useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, FileText, Image as ImageIcon, ImageOff, Loader2 } from "lucide-react";
import { fileSize } from "../../sales/salesThreadFmt.js";
import { VoicePlayer } from "./VoiceNote.jsx";
import "../../sales/chat-media.css";

export const isImage = (a) =>
    /^image\//i.test(a?.type || "") || (!a?.type && /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(a?.name || ""));

// Reads a photo's pixel size before upload so the bubble can reserve the right shape (no layout jump).
export function readImageSize(file) {
    return new Promise((resolve) => {
        try {
            const url = URL.createObjectURL(file);
            const im = new Image();
            im.onload = () => {
                URL.revokeObjectURL(url);
                resolve(im.naturalWidth > 0 && im.naturalHeight > 0 ? { width: im.naturalWidth, height: im.naturalHeight } : null);
            };
            im.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
            im.src = url;
        } catch { resolve(null); }
    });
}

const ratioOf = (a) => {
    const r = a.width > 0 && a.height > 0 ? a.width / a.height : 4 / 3;
    return Math.min(1.6, Math.max(0.8, r));
};

function Thumb({ a, onOpen, sending, more = 0 }) {
    const [src, setSrc] = useState(a.url || null);
    const [ok, setOk] = useState(false);
    const [bad, setBad] = useState(false);
    const imgRef = useRef(null);

    // When the link changes (local preview -> saved copy) keep showing the old picture until the new one is ready: no flicker.
    useEffect(() => {
        if ((a.url || null) === src) return undefined;
        if (!src || !a.url) { setSrc(a.url || null); setBad(false); return undefined; }
        let live = true;
        const im = new Image();
        im.onload = im.onerror = () => { if (live) { setSrc(a.url); setBad(false); } };
        im.src = a.url;
        return () => { live = false; };
    }, [a.url, src]);

    useEffect(() => {
        const im = imgRef.current;
        if (im?.complete && im.naturalWidth) setOk(true);
    }, [src]);

    const state = !src ? "none" : bad ? "bad" : ok ? "ok" : "load";

    return (
        <button type="button" className={`cm-th ${state}`} disabled={!src}
            aria-label={`Open photo${a.name ? ` ${a.name}` : ""}`}
            onClick={(e) => onOpen?.(a.path, e.currentTarget)}>
            {src && !bad && (
                <img ref={imgRef} src={src} alt="" loading="lazy" decoding="async" draggable={false}
                    className={ok ? "in" : ""} onLoad={() => setOk(true)} onError={() => setBad(true)} />
            )}
            {state !== "ok" && (
                <span className="cm-ph" aria-hidden="true">
                    {state === "bad" ? <ImageOff size={22} /> : state === "none" ? <ImageIcon size={22} /> : null}
                </span>
            )}
            {sending && <span className="cm-up" aria-label="Sending"><Loader2 size={20} className="cm-rot" /></span>}
            {more > 0 && <span className="cm-more">+{more}</span>}
        </button>
    );
}

function FileCard({ a }) {
    const sheet = /\.(xlsx?|csv)$/i.test(a.name || "");
    return (
        <a className="st-file" href={a.url || undefined} target="_blank" rel="noreferrer" aria-disabled={!a.url}>
            {sheet ? <FileSpreadsheet size={18} /> : <FileText size={18} />}
            <span><b>{a.name}</b><small>{fileSize(a.size)}</small></span>
            <Download size={14} aria-hidden="true" />
        </a>
    );
}

export const AttachmentList = memo(function AttachmentList({ attachments, onOpenImage, sending = false }) {
    const list = attachments || [];
    if (!list.length) return null;
    const images = list.filter(isImage);
    const rest = list.filter((a) => !isImage(a));
    const n = images.length;
    const shown = images.slice(0, 4);

    return (
        <div className="st-atts">
            {n === 1 && (
                <div className="cm-imgs cm-single" style={{ "--cm-r": ratioOf(images[0]) }}>
                    <Thumb a={images[0]} onOpen={onOpenImage} sending={sending} />
                </div>
            )}
            {n > 1 && (
                <div className={`cm-imgs cm-grid n${shown.length}`}>
                    {shown.map((a, i) => (
                        <Thumb key={a.path} a={a} onOpen={onOpenImage} sending={sending} more={i === 3 && n > 4 ? n - 4 : 0} />
                    ))}
                </div>
            )}
            {rest.map((a) => ((a.type || "").startsWith("audio/")
                ? <VoicePlayer key={a.path} src={a.url} duration={a.duration} />
                : <FileCard key={a.path} a={a} />))}
        </div>
    );
});