// src/components/sales/CustomerNotesSheet.jsx
// The running notebook of ONE customer: free text, files, photos and voice notes, newest at the bottom.
// It belongs to the customer, so whoever the customer is assigned to (and the team admin) sees the full history.
//   scope "sales"  = salesperson page      scope "seller" = admin Grow > Customers page
// Live: socket "customerNotes:changed" + a light poll while the sheet is visible.
// Sending is optimistic (the note shows instantly and is saved in the background, in order).
// Look: my notes on the right, teammates on the left (coloured name), consecutive notes from one person are grouped.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Paperclip, AlertCircle, FileText, FileSpreadsheet, Trash2, StickyNote, Clock, Mic, Image as ImageIcon, MessageSquareText, Send } from "lucide-react";
import { useSocket } from "../../context/SocketContext.jsx";
import { useSheetBehavior } from "../../hooks/useSalesSheet.js";
import useTouchDevice, { isSendKey, sendHint } from "../../hooks/useEnterToSend.js";
import { fetchNotes, createNote, deleteNote, uploadNoteFile } from "../../utils/customerNotesApi.js";
import { VoiceRecordingBar, SendOrMic, useVoiceRecorder } from "../team/chat/VoiceNote.jsx";
import { colorFor } from "../team/chat/ChatBits.jsx";
import { AttachmentList, isImage, readImageSize } from "../team/chat/ChatMedia.jsx";
import ImageViewer from "../team/chat/ImageViewer.jsx";
import { ALLOWED_FILES, FILE_ACCEPT, MAX_FILE_BYTES, MAX_FILES, clock, dayLabel } from "./salesThreadFmt.js";
import "./sales-threads.css";
import "./sales-threads.polish.css";
import "./sales-chat.css";
import "./customer-notes.css";

const FIRST = 20;
const OLDER = 25;
const POLL = 20000;
const COMPOSER_MAX = 136;
const GROUP_MS = 5 * 60 * 1000;
const QUICK = ["Prefers WhatsApp over calls", "Payment follow-up needed", "Visited the shop", "Price negotiation going on", "Decision maker: "];

const cmp = (a, b) => (Number(!!a.local) - Number(!!b.local))
    || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);
const sigOf = (e) => `${e.id}|${e.body}|${e.canDelete ? 1 : 0}|${(e.attachments || []).map((a) => a.path).join(",")}`;
const sameList = (a, b) => a.length === b.length && a.every((e, i) => sigOf(e) === sigOf(b[i]));
const uid = () => `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function FileIcon({ name }) {
    return /\.(xlsx?|csv)$/i.test(name || "") ? <FileSpreadsheet size={15} /> : <FileText size={15} />;
}

const Entry = memo(function Entry({ e, first, onOpenImage, onDelete, onResend, onDiscard }) {
    const mine = !!e.mine;
    const tint = colorFor(e.authorId || e.authorName);
    return (
        <article className={`cn-row${mine ? " mine" : ""}${first ? " first" : ""}${e.local && !e.failed ? " sending" : ""}${e.failed ? " failed" : ""}`}>
            <div className="cn-bub">
                {!mine && first && <b className="cn-name" style={{ color: tint }}>{e.authorName || "Teammate"}</b>}
                {e.body && <p className="cn-body">{e.body}</p>}
                {e.attachments?.length > 0 && (
                    <div className="cn-att"><AttachmentList attachments={e.attachments} onOpenImage={onOpenImage} sending={!!e.local && !e.failed} /></div>
                )}
                <footer>
                    {e.canDelete && !e.local && (
                        <button type="button" className="cn-del" aria-label="Delete this note" title="Delete" onClick={() => onDelete(e)}><Trash2 size={13} /></button>
                    )}
                    {e.local && !e.failed ? <Clock size={11} aria-label="Saving" /> : null}
                    <time dateTime={e.createdAt}>{clock(e.createdAt)}</time>
                </footer>
                {e.failed && (
                    <div className="cn-fail" role="alert">
                        <AlertCircle size={13} /><span>Not saved</span>
                        <button type="button" onClick={() => onResend(e.id)}>Retry</button>
                        <button type="button" onClick={() => onDiscard(e.id)}>Delete</button>
                    </div>
                )}
            </div>
        </article>
    );
});

const Timeline = memo(function Timeline({ entries, ...rest }) {
    const rows = useMemo(() => {
        let lastDay = "";
        return entries.map((e, i) => {
            const d = dayLabel(e.createdAt);
            const head = d !== lastDay; lastDay = d;
            const p = entries[i - 1];
            const grouped = !head && p && !!p.mine === !!e.mine && (p.authorId || p.authorName) === (e.authorId || e.authorName)
                && Math.abs(new Date(e.createdAt) - new Date(p.createdAt)) < GROUP_MS;
            return { e, d, head, first: !grouped };
        });
    }, [entries]);
    return rows.map(({ e, d, head, first }) => (
        <div key={e.clientKey || e.id} className="cn-g">
            {head && <div className="cn-day"><span>{d}</span></div>}
            <Entry e={e} first={first} {...rest} />
        </div>
    ));
});

// Owns its own state so typing never re-renders the log.
function Composer({ scope, token, customerId, say, onSend, onVoice, seed }) {
    const [text, setText] = useState("");
    const [files, setFiles] = useState([]);
    const taRef = useRef(null);
    const fileRef = useRef(null);
    const rec = useVoiceRecorder({ onDone: onVoice, onError: say });
    const touch = useTouchDevice();

    useEffect(() => {
        if (!seed?.n) return;
        setText(seed.t);
        requestAnimationFrame(() => { const t = taRef.current; if (t) { t.focus(); t.setSelectionRange(seed.t.length, seed.t.length); } });
    }, [seed?.n]); // eslint-disable-line react-hooks/exhaustive-deps

    useLayoutEffect(() => {
        const t = taRef.current; if (!t) return;
        t.style.height = "auto";
        const want = t.scrollHeight;
        t.style.height = `${Math.min(want, COMPOSER_MAX)}px`;
        t.style.overflowY = want > COMPOSER_MAX ? "auto" : "hidden";
    }, [text, rec.state]);

    const addFiles = (list) => {
        const picked = Array.from(list || []);
        if (!picked.length) return;
        const room = MAX_FILES - files.length;
        if (picked.length > room) say(`You can attach up to ${MAX_FILES} files.`);
        picked.slice(0, Math.max(room, 0)).forEach((file) => {
            if (!ALLOWED_FILES.test(file.name)) return say(`${file.name}: this file type isn't supported.`);
            if (file.size > MAX_FILE_BYTES) return say(`${file.name} is larger than 15 MB.`);
            const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const preview = /^image\/(jpe?g|png|webp|gif)$/i.test(file.type) ? URL.createObjectURL(file) : null;
            const dimsP = isImage(file) ? readImageSize(file) : Promise.resolve(null);
            setFiles((p) => [...p, { id, name: file.name, size: file.size, status: "uploading", preview }]);
            uploadNoteFile(scope, token, customerId, file).then(async (r) => {
                const dims = r.success ? await dimsP : null;
                setFiles((p) => p.map((f) => (f.id !== id ? f
                    : r.success ? { ...f, status: "done", attachment: dims ? { ...r.attachment, ...dims } : r.attachment } : { ...f, status: "error", error: r.message })));
            });
        });
    };

    const uploading = files.some((f) => f.status === "uploading");
    const ready = files.filter((f) => f.status === "done");
    const hasContent = text.trim().length > 0 || ready.length > 0;
    const canSend = !uploading && hasContent;

    const send = () => {
        if (uploading && hasContent) return say("Wait for the file to finish uploading.");
        if (!canSend) return;
        const previews = {};
        ready.forEach((f) => { if (f.preview) previews[f.attachment.path] = f.preview; });
        onSend({ body: text.trim(), attachments: ready.map((f) => f.attachment), previews });
        setText(""); setFiles([]);
        taRef.current?.focus();
    };
    const onKey = (e) => { if (!isSendKey(e, touch)) return; e.preventDefault(); send(); };

    return (
        <div className="st-compose">
            {files.length > 0 && (
                <div className="st-pend">
                    {files.map((f) => (
                        <span key={f.id} className={`st-chip ${f.status}`} title={f.error || ""}>
                            {f.preview
                                ? <img src={f.preview} alt="" className="cn-thumb" />
                                : f.status === "uploading" ? <Loader2 size={14} className="st-spin" /> : f.status === "error" ? <AlertCircle size={14} /> : <FileIcon name={f.name} />}
                            <span className="n">{f.name}</span>
                            {f.preview && f.status === "uploading" && <Loader2 size={13} className="st-spin" />}
                            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}><X size={13} /></button>
                        </span>
                    ))}
                </div>
            )}
            <input ref={fileRef} type="file" multiple hidden accept={FILE_ACCEPT} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            {rec.state === "recording" ? (
                <VoiceRecordingBar secs={rec.secs} onCancel={rec.cancel} onSend={rec.stop} />
            ) : (
                <div className="st-bar">
                    <button type="button" className="st-plus" aria-label="Attach files or photos" title="Attach files or photos" onClick={() => fileRef.current?.click()}><Paperclip size={19} /></button>
                    <textarea ref={taRef} className="st-ta" rows={1} value={text} maxLength={8000} aria-label="Write a note"
                        placeholder="Write a note about this customer…" enterKeyHint={touch ? "enter" : "send"}
                        onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
                        onPaste={(e) => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files); }} />
                    {hasContent ? (
                        <button type="button" className="cn-send" disabled={!canSend} onClick={send}
                            aria-label={uploading ? "Uploading file" : "Save note"} title={uploading ? "Uploading…" : "Save note"}>
                            {uploading ? <Loader2 size={18} className="st-spin" /> : <Send size={18} />}
                        </button>
                    ) : (
                        <SendOrMic canSend={false} hasContent={false} rec={rec} onSend={send} label="Save note" />
                    )}
                </div>
            )}
            <small className="st-bar-h">{sendHint(touch)}</small>
        </div>
    );
}

export default function CustomerNotesSheet({ scope = "sales", token, customer, say, onClose, onCount }) {
    const id = customer.id;
    const { socket } = useSocket() || {};
    const [entries, setEntries] = useState([]);
    const [hasOlder, setHasOlder] = useState(false);
    const [state, setState] = useState("loading");     // loading | ready | error
    const [msg, setMsg] = useState("");
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [viewer, setViewer] = useState(null);
    const [total, setTotal] = useState(customer.notesCount ?? null);
    const [seed, setSeed] = useState({ t: "", n: 0 });

    const entriesRef = useRef(entries); entriesRef.current = entries;
    const viewerRef = useRef(viewer); viewerRef.current = viewer;
    const countRef = useRef(onCount); countRef.current = onCount;
    const logRef = useRef(null);
    const topRef = useRef(null);
    const stickRef = useRef(true);
    const anchorRef = useRef(null);
    const olderBusy = useRef(false);
    const alive = useRef(true);
    const queueRef = useRef(Promise.resolve());
    const voiceRef = useRef(new Map());

    // ---- smooth close: play the exit animation, then unmount ----
    const [closing, setClosing] = useState(false);
    const ovRef = useRef(null);
    const sheetRef = useRef(null);
    const closingRef = useRef(false);
    const closeTimer = useRef(0);
    const dragRef = useRef(null);
    const onCloseRef = useRef(onClose); onCloseRef.current = onClose;
    const requestClose = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        const el = sheetRef.current, ov = ovRef.current;
        if (el) { el.style.transform = ""; el.style.transition = ""; }
        if (ov) ov.style.backgroundColor = "";
        setClosing(true);
        closeTimer.current = setTimeout(() => onCloseRef.current?.(), 300);
    }, []);
    useEffect(() => () => clearTimeout(closeTimer.current), []);
    useSheetBehavior(() => { if (!viewerRef.current) requestClose(); });

    // swipe the header down (phones) to close; the sheet follows the finger and springs back if released early
    const onTS = (e) => {
        if (window.innerWidth >= 720 || closingRef.current) return;
        dragRef.current = { y: e.touches[0].clientY, t: Date.now(), dy: 0 };
        if (sheetRef.current) sheetRef.current.style.transition = "none";
    };
    const onTM = (e) => {
        const d = dragRef.current; if (!d) return;
        d.dy = Math.max(0, e.touches[0].clientY - d.y);
        if (sheetRef.current) sheetRef.current.style.transform = `translate3d(0,${d.dy}px,0)`;
        if (ovRef.current) ovRef.current.style.backgroundColor = `rgba(8,32,40,${0.5 * (1 - Math.min(d.dy / 420, 1))})`;
    };
    const onTE = () => {
        const d = dragRef.current; dragRef.current = null;
        if (!d) return;
        const speed = d.dy / Math.max(Date.now() - d.t, 1);
        if (d.dy > 110 || speed > 0.6) { requestClose(); return; }
        const el = sheetRef.current;
        if (el) { el.style.transition = "transform .3s cubic-bezier(.32,.72,0,1)"; el.style.transform = ""; }
        if (ovRef.current) ovRef.current.style.backgroundColor = "";
    };
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const setCount = useCallback((n) => { setTotal(n); countRef.current?.(id, n); }, [id]);
    const nearBottom = () => { const el = logRef.current; return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 200; };

    // Newest page. Replaces the newest window (so deletions by others disappear) and keeps older pages and unsent notes.
    const loadNewest = useCallback(async (initial) => {
        if (!initial && entriesRef.current.some((e) => e.local && !e.failed)) return;
        const res = await fetchNotes(scope, token, id, { limit: FIRST });
        if (!alive.current) return;
        if (!res.success) {
            if (initial) { setMsg(res.message || "Couldn't load the notes."); setState("error"); }
            return;
        }
        const page = res.entries || [];
        const first = page[0];
        const wasNear = nearBottom();
        const hadOlder = !initial && !!first && entriesRef.current.some((e) => !e.local && (e.createdAt < first.createdAt || (e.createdAt === first.createdAt && e.id < first.id)));
        setEntries((prev) => {
            const locals = prev.filter((e) => e.local);
            const kept = initial ? [] : prev.filter((e) => !e.local && first && (e.createdAt < first.createdAt || (e.createdAt === first.createdAt && e.id < first.id)));
            const next = [...kept, ...page, ...locals];
            if (sameList(prev, next)) return prev;
            if (initial || wasNear) stickRef.current = true;
            return next;
        });
        if (!hadOlder) setHasOlder(!!res.hasOlder);
        if (typeof res.total === "number") setCount(res.total);
        setState("ready");
    }, [scope, token, id, setCount]);
    const loadRef = useRef(loadNewest); loadRef.current = loadNewest;

    useEffect(() => { if (token) loadNewest(true); }, [token, loadNewest]);

    // live updates: socket + light poll + tab focus
    useEffect(() => {
        if (state !== "ready") return undefined;
        let t;
        const fire = () => { clearTimeout(t); t = setTimeout(() => loadRef.current(false), 300); };
        const onEvt = (p) => { if (!p?.customerId || p.customerId === id) fire(); };
        const onVis = () => { if (document.visibilityState === "visible") fire(); };
        const poll = setInterval(() => { if (document.visibilityState === "visible") fire(); }, POLL);
        socket?.on("customerNotes:changed", onEvt);
        document.addEventListener("visibilitychange", onVis);
        return () => {
            clearTimeout(t); clearInterval(poll);
            socket?.off("customerNotes:changed", onEvt);
            document.removeEventListener("visibilitychange", onVis);
        };
    }, [state, socket, id]);

    // scrolling: keep position when older notes are prepended, else stick to the bottom when asked
    useLayoutEffect(() => {
        const el = logRef.current; if (!el) return;
        const a = anchorRef.current;
        if (a) { anchorRef.current = null; el.scrollTop = a.top + (el.scrollHeight - a.h); return; }
        if (stickRef.current) { stickRef.current = false; el.scrollTop = el.scrollHeight; }
    }, [entries, state]);

    // photos/fonts settle after the first paint: stay pinned to the bottom until the person scrolls
    useEffect(() => {
        const el = logRef.current;
        if (state !== "ready" || !el || typeof ResizeObserver === "undefined") return undefined;
        let pinned = true;
        const release = () => { pinned = false; };
        el.addEventListener("wheel", release, { passive: true });
        el.addEventListener("touchmove", release, { passive: true });
        const ro = new ResizeObserver(() => { if (pinned) el.scrollTop = el.scrollHeight; });
        if (el.firstElementChild) ro.observe(el.firstElementChild);
        const t = setTimeout(release, 1500);
        return () => { clearTimeout(t); ro.disconnect(); el.removeEventListener("wheel", release); el.removeEventListener("touchmove", release); };
    }, [state]);

    const loadOlder = useCallback(async () => {
        const first = entriesRef.current.find((e) => !e.local);
        const el = logRef.current;
        if (olderBusy.current || !first || !el) return;
        olderBusy.current = true; setLoadingOlder(true);
        const res = await fetchNotes(scope, token, id, { limit: OLDER, before: first.createdAt, beforeId: first.id });
        olderBusy.current = false;
        if (!alive.current) return;
        setLoadingOlder(false);
        if (!res.success) return say(res.message || "Couldn't load earlier notes.");
        anchorRef.current = { h: el.scrollHeight, top: el.scrollTop };
        setEntries((prev) => {
            const have = new Set(prev.map((e) => e.id));
            return [...(res.entries || []).filter((e) => !have.has(e.id)), ...prev];
        });
        setHasOlder(!!res.hasOlder);
    }, [scope, token, id, say]);
    const olderRef = useRef(loadOlder); olderRef.current = loadOlder;

    useEffect(() => {
        const el = topRef.current;
        if (!el || !hasOlder || state !== "ready" || typeof IntersectionObserver === "undefined") return undefined;
        const io = new IntersectionObserver(([hit]) => { if (hit.isIntersecting) olderRef.current(); }, { root: logRef.current, rootMargin: "300px 0px 0px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [hasOlder, state, entries.length]);

    // ---- saving (optimistic, queued so quick sends keep their order) ----
    const settle = useCallback((tmpId, res) => {
        if (!alive.current) return;
        setEntries((prev) => {
            const rest = prev.filter((e) => e.id !== tmpId);
            if (rest.some((e) => e.id === res.entry.id)) return rest;
            return [...rest, { ...res.entry, clientKey: tmpId }].sort(cmp);
        });
        if (typeof res.notesCount === "number") setCount(res.notesCount);
    }, [setCount]);
    const markFailed = useCallback((tmpId, message) => {
        if (alive.current) setEntries((prev) => prev.map((e) => (e.id === tmpId ? { ...e, failed: true, error: message } : e)));
    }, []);

    const post = useCallback((tmpId, payload) => {
        queueRef.current = queueRef.current.then(async () => {
            const res = await createNote(scope, token, id, payload);
            if (!res.success) return markFailed(tmpId, res.message);
            settle(tmpId, res);
        }).catch(() => { /* never break the queue */ });
    }, [scope, token, id, settle, markFailed]);

    const postVoice = useCallback((tmpId) => {
        queueRef.current = queueRef.current.then(async () => {
            const v = voiceRef.current.get(tmpId); if (!v) return;
            const up = await uploadNoteFile(scope, token, id, v.file);
            if (!up.success) return markFailed(tmpId, up.message);
            const res = await createNote(scope, token, id, { body: "", attachments: [{ ...up.attachment, duration: v.duration }] });
            if (!res.success) return markFailed(tmpId, res.message);
            voiceRef.current.delete(tmpId);
            settle(tmpId, res);
        }).catch(() => { /* never break the queue */ });
    }, [scope, token, id, settle, markFailed]);

    const onSend = useCallback(({ body, attachments, previews }) => {
        const tmpId = uid();
        const payload = { body, attachments };
        stickRef.current = true;
        setEntries((prev) => [...prev, {
            id: tmpId, clientKey: tmpId, local: true, mine: true, kind: "note", authorId: "me", authorName: "You", body,
            createdAt: new Date().toISOString(), canDelete: false, payload,
            attachments: attachments.map((a) => ({ ...a, url: previews?.[a.path] || null })),
        }]);
        post(tmpId, payload);
    }, [post]);

    const onVoice = useCallback(({ blob, type, duration }) => {
        const tmpId = uid();
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type });
        voiceRef.current.set(tmpId, { file, duration });
        stickRef.current = true;
        setEntries((prev) => [...prev, {
            id: tmpId, clientKey: tmpId, local: true, mine: true, kind: "note", authorId: "me", authorName: "You", body: "",
            createdAt: new Date().toISOString(), canDelete: false,
            attachments: [{ path: tmpId, name: file.name, type, size: file.size, duration, url: URL.createObjectURL(blob) }],
        }]);
        postVoice(tmpId);
    }, [postVoice]);

    const onResend = useCallback((tmpId) => {
        setEntries((prev) => prev.map((x) => (x.id === tmpId ? { ...x, failed: false, error: undefined } : x)));
        if (voiceRef.current.has(tmpId)) return postVoice(tmpId);
        const e = entriesRef.current.find((x) => x.id === tmpId);
        if (e?.payload) post(tmpId, e.payload);
    }, [post, postVoice]);
    const onDiscard = useCallback((tmpId) => { voiceRef.current.delete(tmpId); setEntries((prev) => prev.filter((x) => x.id !== tmpId)); }, []);

    const onDelete = useCallback(async (e) => {
        if (!window.confirm("Delete this note for everyone who can see this customer?")) return;
        const res = await deleteNote(scope, token, id, e.id);
        if (!res.success) return say(res.message || "Couldn't delete the note.");
        setEntries((prev) => prev.filter((x) => x.id !== e.id));
        if (typeof res.notesCount === "number") setCount(res.notesCount);
        say("Note deleted.");
    }, [scope, token, id, say, setCount]);

    // ---- photo viewer ----
    const openImage = useCallback((path, el) => {
        const items = [];
        for (const e of entriesRef.current) {
            for (const a of e.attachments || []) {
                if (!isImage(a) || !a.url) continue;
                items.push({ path: a.path, url: a.url, name: a.name, size: a.size, type: a.type, createdAt: e.createdAt, body: e.body || "", entryId: e.id, sender: e.mine ? "You" : e.authorName || "Teammate" });
            }
        }
        const start = items.findIndex((x) => x.path === path);
        if (start < 0) return;
        const r = el?.getBoundingClientRect?.();
        setViewer({ items, start, origin: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null });
    }, []);
    const closeViewer = useCallback(() => setViewer(null), []);

    const quick = (t) => setSeed((s) => ({ t, n: s.n + 1 }));
    const initial = (customer.name || "?").trim()[0]?.toUpperCase() || "?";

    return createPortal(
        <div ref={ovRef} className={`cn-ov${closing ? " out" : ""}`} data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}>
            <div ref={sheetRef} className="cn-sheet" role="dialog" aria-modal="true" aria-label={`Notes for ${customer.name}`}>
                <div className="cn-top" onTouchStart={onTS} onTouchMove={onTM} onTouchEnd={onTE} onTouchCancel={onTE}>
                    <span className="cn-grab" aria-hidden="true" />
                    <div className="cn-head">
                        <span className="cn-ico" aria-hidden="true">{initial}</span>
                        <div className="cn-title">
                            <h2>{customer.name}</h2>
                            <p>
                                <span>Notes &amp; files</span>
                                {total != null && <span className="cn-pill">{total}</span>}
                                {customer.gstin && <span className="cn-gst">{customer.gstin}</span>}
                            </p>
                        </div>
                        <button type="button" className="cn-x" aria-label="Close" onClick={requestClose}><X size={18} /></button>
                    </div>
                    <div className="cn-sub">Shared with whoever manages this customer. If it is reassigned, the new person sees everything here.</div>
                </div>

                <div className="cn-log" ref={logRef} data-lenis-prevent>
                    <div className="cn-inner">
                        {state === "loading" && (
                            <div className="cn-skel" aria-label="Loading notes">
                                <i className="l" /><i className="r" /><i className="l w" />
                            </div>
                        )}
                        {state === "error" && (
                            <div className="cn-empty">
                                <span className="cn-eic bad"><AlertCircle size={22} /></span>
                                <b>{msg}</b>
                                <button type="button" className="cn-btn" onClick={() => { setState("loading"); loadNewest(true); }}>Try again</button>
                            </div>
                        )}
                        {state === "ready" && (
                            <>
                                {hasOlder && (
                                    <div className="cn-older" ref={topRef}>
                                        {loadingOlder
                                            ? <span><Loader2 size={14} className="st-spin" />Loading earlier notes…</span>
                                            : <button type="button" className="cn-btn" onClick={loadOlder}>Show earlier notes</button>}
                                    </div>
                                )}
                                {entries.length === 0 && (
                                    <div className="cn-empty">
                                        <span className="cn-eic"><StickyNote size={24} /></span>
                                        <b>Start this customer's notebook</b>
                                        <p>Keep everything you learn in one place: what they buy, who decides, payment habits, visit outcomes.</p>
                                        <div className="cn-feat">
                                            <span><MessageSquareText size={13} />Text</span>
                                            <span><ImageIcon size={13} />Photos &amp; files</span>
                                            <span><Mic size={13} />Voice notes</span>
                                        </div>
                                        <div className="cn-quick" role="group" aria-label="Quick starts">
                                            {QUICK.map((t) => <button key={t} type="button" onClick={() => quick(t)}>{t.trim().replace(/:$/, "")}</button>)}
                                        </div>
                                    </div>
                                )}
                                <Timeline entries={entries} onOpenImage={openImage} onDelete={onDelete} onResend={onResend} onDiscard={onDiscard} />
                            </>
                        )}
                    </div>
                </div>

                {state === "ready" && (
                    <div className="cn-foot">
                        <Composer scope={scope} token={token} customerId={id} say={say} onSend={onSend} onVoice={onVoice} seed={seed} />
                    </div>
                )}
            </div>
            {viewer && <ImageViewer items={viewer.items} start={viewer.start} origin={viewer.origin} say={say} onClose={closeViewer} />}
        </div>,
        document.body,
    );
}