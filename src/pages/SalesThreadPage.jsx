// src/pages/SalesThreadPage.jsx
// One enquiry thread: a one-way, time-stamped log (notes, files, quotations) that only the salesperson writes.
//
// Loading: the newest page (FIRST_PAGE entries) is fetched first and the view jumps to the bottom. Scrolling up
// loads older entries in batches (OLDER_PAGE) without moving the screen. Live refreshes only ask for what's new.
// The composer is its own component, so typing never re-renders the log.
// Sending is optimistic: the entry shows instantly (local: true) and is saved in the background, in order.
//
// Photos: shown as medium previews inside the bubble (WhatsApp style); a tap opens the in-app ImageViewer
// (gallery of every photo in this thread, zoom, swipe, download, share). Nothing is opened in a new tab.
//
// Composer: one full-width bar. "+" opens a menu (Add files, Add product [cold calls], Send quotation, Set reminder,
// Mark as won, Mark as lost). A cold call starts with no product: a banner + the menu ask for it, and "Send quotation"
// stays unavailable until it is added (the heading updates the moment it is saved).
// Closing an enquiry always records an outcome: won or lost. A closed enquiry can be reopened.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import {
    ArrowLeft, ArrowDown, Send, Paperclip, X, FileText, FileSpreadsheet, Receipt, Loader2, ChevronDown,
    Phone, Mail, RotateCw, AlertCircle, BadgeCheck, Plus, Trophy, XCircle, RotateCcw, Bell, PackagePlus
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import useRfqLive from "../hooks/useRfqLive.js";
import { useGstLookup } from "../hooks/useSalesSheet.js";
import useTouchDevice, { isSendKey, sendHint } from "../hooks/useEnterToSend.js";
import { fetchThread, updateThread, setThreadStatus, setThreadReminder, uploadThreadFile, resendThreadQuote } from "../utils/salesThreadApi.js";
import { cacheGet, cacheSet, threadKey, FIRST_PAGE, OLDER_PAGE } from "../utils/salesThreadCache.js";
import SalesQuoteSheet from "../components/sales/SalesQuoteSheet.jsx";
import useChatSocket from "../hooks/useChatSocket.js";
import useMentions from "../hooks/useMentions.js";
import { fetchChatParticipants, markChatRead, uploadChatFile } from "../utils/salesChatApi.js";
import { postThreadEntry } from "../utils/salesExtrasApi.js";
import { VoiceRecordingBar, SendOrMic, useVoiceRecorder } from "../components/team/chat/VoiceNote.jsx";
import { ReplyBar, ReplyHover, ReplyQuote, SwipeRow, snippetOf } from "../components/team/chat/ReplyBits.jsx";
import { OtherBubble, BodyText, TypingLine, ParticipantStack, MentionList } from "../components/team/chat/ChatBits.jsx";
import { AttachmentList, isImage, readImageSize } from "../components/team/chat/ChatMedia.jsx";
import ImageViewer from "../components/team/chat/ImageViewer.jsx";
import ParticipantsSheet from "../components/team/chat/ParticipantsSheet.jsx";
import SalesAddProductSheet from "../components/sales/SalesAddProductSheet.jsx";
import {
    ALLOWED_FILES, FILE_ACCEPT, MAX_FILE_BYTES, MAX_FILES, GSTIN_RE, cleanGstin, threadContacts,
    clock, dateTime, dayLabel, inr, qty, dateShort,
} from "../components/sales/salesThreadFmt.js";
import { ContactRowsEditor, blankContact, collectContacts } from "../components/sales/ContactFields.jsx";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.polish.css";
import "../components/sales/sales-threads.cold.css";

// Saved entries sort by server time. Entries still being sent (local) always stay at the bottom in send order,
// so a slightly wrong phone clock can never make a bubble jump when the server confirms it.
const byTime = (a, b) => (Number(!!a.local) - Number(!!b.local))
    || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

// Merge by id. Returns the SAME array when nothing changed, so quiet refreshes cause no re-render.
// clientKey (the React key of an entry we sent ourselves) is preserved so the bubble never re-mounts.
const mergeEntries = (prev, inc) => {
    if (!inc?.length) return prev;
    const m = new Map(prev.map((e) => [e.id, e]));
    let changed = false;
    for (const e of inc) {
        const o = m.get(e.id);
        const n = o?.clientKey && !e.clientKey ? { ...e, clientKey: o.clientKey } : e;
        if (o && JSON.stringify(o) === JSON.stringify(n)) continue;
        m.set(e.id, n); changed = true;
    }
    return changed ? [...m.values()].sort(byTime) : prev;
};
// Like mergeEntries, but first drops our own "sending" copies when the server's version already arrived
// through a live refresh (so the same message is never shown twice).
const sig = (e) => `${e.body || ""}|${(e.attachments || []).map((a) => a.path).join(",")}`;
const mergeIncoming = (prev, inc) => {
    if (!inc?.length) return prev;
    const sending = prev.filter((e) => e.local && !e.failed);
    if (!sending.length) return mergeEntries(prev, inc);
    const have = new Set(inc.filter((e) => e.kind === "note").map(sig));
    return mergeEntries(prev.filter((e) => !(e.local && !e.failed && have.has(sig(e)))), inc);
};
const CH = { whatsapp: "WhatsApp", email: "Email" };
const COMPOSER_MAX = 136;   // about 5 lines, then the textarea scrolls inside itself
// Which side the "+" button sits on. true = left (like ChatGPT, send button on the right); false = mirrored.
const PLUS_ON_LEFT = true;

// Page scroll helpers (the page itself scrolls; Lenis is used when present).
const jump = (y) => {
    try { if (window.lenis?.scrollTo) { window.lenis.scrollTo(y, { immediate: true, force: true }); return; } } catch { /* fall back */ }
    window.scrollTo(0, y);
};
const toBottom = () => jump(document.documentElement.scrollHeight);
const smoothToBottom = () => {
    const y = document.documentElement.scrollHeight - window.innerHeight;
    try { if (window.lenis?.scrollTo) { window.lenis.scrollTo(y, { duration: 0.5 }); return; } } catch { /* fall back */ }
    window.scrollTo({ top: y, behavior: "smooth" });
};
const distFromBottom = () => document.documentElement.scrollHeight - window.scrollY - window.innerHeight;

const stateOf = (t) => (t.status !== "closed" ? { k: "open", l: "Open" }
    : t.outcome === "won" ? { k: "won", l: "Won" }
        : t.outcome === "lost" ? { k: "lost", l: "Lost" } : { k: "closed", l: "Closed" });

function FileIcon({ name }) {
    return /\.(xlsx?|csv)$/i.test(name || "") ? <FileSpreadsheet size={18} /> : <FileText size={18} />;
}

function QuoteCard({ e, busyKey, onRetry }) {
    const q = e.quote;
    if (!q) return <p className="st-body">{e.body}</p>;
    const expired = new Date(q.validUntil).getTime() <= Date.now();
    const neverExpires = new Date(q.validUntil).getFullYear() >= 9000;
    return (
        <div className="st-q">
            <p className="st-q-h"><Receipt size={16} /><b>Quotation sent</b><span>{inr(q.total)}</span></p>
            <ul>
                {q.items.map((i) => (
                    <li key={i.submissionId}>
                        <span>{i.productName}<small>{qty(i.quantity)} {i.unit} × {inr(i.unitPriceIncl, 4)}</small></span>
                        <b>{inr(i.totalIncl)}</b>
                    </li>
                ))}
            </ul>
            <div className="st-q-d">
                {Object.entries(q.delivery || {}).map(([ch, d]) => (
                    <span key={ch} className={`st-dl ${d.status === "sent" ? "ok" : "bad"}`} title={d.error || ""}>
                        {d.status === "sent" ? <BadgeCheck size={13} /> : <AlertCircle size={13} />}{CH[ch] || ch} {d.status === "sent" ? "sent" : `failed${d.total > 1 ? ` (${d.total - (d.sent || 0)} of ${d.total})` : ""}`}
                        {d.status !== "sent" && !expired && (
                            <button type="button" disabled={busyKey === `${q.id}:${ch}`} onClick={() => onRetry(q.id, ch)} aria-label={`Retry ${CH[ch] || ch}`}>
                                {busyKey === `${q.id}:${ch}` ? <Loader2 size={12} className="st-spin" /> : <RotateCw size={12} />}Retry
                            </button>
                        )}
                    </span>
                ))}
            </div>
            {!neverExpires && <small className="st-q-v">{expired ? "Expired" : "Valid until"} {dateShort(q.validUntil)}</small>}
            {q.note && <p className="st-q-n">{q.note}</p>}
        </div>
    );
}

const Entry = memo(function Entry({ e, busyKey, onRetry, onResend, onDiscard, onReply, onOpenImage, ownerId, who, tagNames }) {
    if (e.kind === "system") return <div className="st-sys"><span>{e.body}</span><time>{clock(e.createdAt)}</time></div>;
    const canReply = !e.local && !e.failed;
    const row = (node) => <SwipeRow id={e.id} disabled={!canReply} onReply={() => onReply(e)}>{node}</SwipeRow>;
    const quote = <ReplyQuote r={e.replyTo} who={who} meId={ownerId} />;
    const hover = canReply ? <ReplyHover onClick={() => onReply(e)} /> : null;

    if (e.authorId && e.authorId !== ownerId) {
        const isQuote = e.kind === "quote" && !!e.quote;
        return row(
            <OtherBubble name={who(e.authorId, e.authorName)} id={e.authorId} time={clock(e.createdAt)} quote={isQuote}>
                {quote}
                {isQuote
                    ? <QuoteCard e={e} busyKey={busyKey} onRetry={onRetry} />
                    : e.body && <p className="st-body"><BodyText body={e.body} names={tagNames} meName={who(ownerId, "")} /></p>}
                {e.attachments?.length > 0 && <AttachmentList attachments={e.attachments} onOpenImage={onOpenImage} />}
                {hover}
            </OtherBubble>,
        );
    }
    return row(
        <div className={`st-msg${e.clientKey ? " pop" : ""}`}>
            <div className={`st-bub${e.failed ? " failed" : ""}${e.kind === "quote" ? " quote" : ""}`}>
                {quote}
                {e.kind === "quote" ? <QuoteCard e={e} busyKey={busyKey} onRetry={onRetry} /> : e.body && <p className="st-body"><BodyText body={e.body} names={tagNames} /></p>}
                {e.attachments?.length > 0 && (
                    <AttachmentList attachments={e.attachments} onOpenImage={onOpenImage} sending={!!e.local && !e.failed} />
                )}
                {hover}
                <time dateTime={e.createdAt}>{clock(e.createdAt)}</time>
                {e.failed && (
                    <div className="st-fail" role="alert">
                        <AlertCircle size={13} /><span>Not sent</span>
                        <button type="button" onClick={() => onResend(e.id)}>Retry</button>
                        <button type="button" onClick={() => onDiscard(e.id)}>Delete</button>
                    </div>
                )}
            </div>
        </div>,
    );
});

const Timeline = memo(function Timeline({ entries, busyKey, onRetry, onReply, onResend, onDiscard, onOpenImage, ownerId, who, tagNames }) {
    const rows = useMemo(() => {
        let last = "";
        return entries.map((e) => { const day = dayLabel(e.createdAt); const head = day !== last; last = day; return { e, day, head }; });
    }, [entries]);
    return rows.map(({ e, day, head }) => (
        <div key={e.clientKey || e.id}>
            {head && <div className="st-day"><span>{day}</span></div>}
            <Entry e={e} busyKey={busyKey} onRetry={onRetry} onReply={onReply} onResend={onResend} onDiscard={onDiscard} onOpenImage={onOpenImage} ownerId={ownerId} who={who} tagNames={tagNames} />
        </div>
    ));
});

const CustomerCard = memo(function CustomerCard({ token, thread, onSaved, say }) {
    const [open, setOpen] = useState(false);
    const [d, setD] = useState({});
    const [rows, setRows] = useState([]);
    const [rowErrs, setRowErrs] = useState({});
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const gst = useGstLookup(token);
    const contacts = threadContacts(thread);
    const missing = !thread.customerGstin || contacts.length === 0;

    const begin = () => {
        setD({ name: thread.customerName, gstin: thread.customerGstin });
        setRows(contacts.length ? contacts.map((c) => ({ ...blankContact(), name: c.name, phone: c.phone, email: c.email })) : [blankContact()]);
        setRowErrs({}); setErr(""); gst.reset(); setOpen(true);
    };

    useEffect(() => {
        if (!open) return undefined;
        const g = cleanGstin(d.gstin);
        if (!GSTIN_RE.test(g) || g === thread.customerGstin) return undefined;
        let live = true;
        gst.run(g).then((name) => { if (live && name) setD((s) => ({ ...s, name })); });   // the GST records are the reliable name
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [d.gstin, open]);

    const save = async () => {
        const g = cleanGstin(d.gstin);
        if (g && !GSTIN_RE.test(g)) return setErr("Enter all 15 characters of the GST number.");
        if (!g && !String(d.name || "").trim()) return setErr("Keep either the company name or the GST number.");
        const col = collectContacts(rows);
        if (!col.blank && !col.ok) { setRowErrs(col.errors); return setErr("Fix the highlighted contact."); }
        setBusy(true); setErr("");
        const res = await updateThread(token, thread.id, {
            customerName: d.name || "", customerGstin: g,
            contacts: col.blank ? [] : col.list.map(({ name, phone, email }) => ({ name, phone, email })),
        });
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't save. Please try again.");
        onSaved(res.thread); setOpen(false); say("Customer details saved.");
    };

    return (
        <section className={`st-cust${missing ? " warn" : ""}`}>
            <button type="button" className="st-cust-h" aria-expanded={open} onClick={() => (open ? setOpen(false) : begin())}>
                <span className="st-cust-s">
                    <span>{thread.customerGstin ? `GSTIN ${thread.customerGstin}` : "GST number missing"}</span>
                    {contacts.slice(0, 2).map((c) => (
                        <span key={c.id}>{c.phone ? <Phone size={12} /> : <Mail size={12} />}{[c.name, c.phone || c.email].filter(Boolean).join(" · ")}</span>
                    ))}
                    {contacts.length > 2 && <span>+{contacts.length - 2} more</span>}
                    {contacts.length === 0 && <span>No contact yet</span>}
                </span>
                <span className="st-cust-a">{open ? "Cancel" : "Edit"}<ChevronDown size={16} className={open ? "up" : ""} /></span>
            </button>
            {missing && !open && <p className="st-hint warn">Add the GST number and at least one contact (mobile number or email) to send quotations.</p>}
            {open && (
                <div className="st-cust-b">
                    <div className="st-f"><label htmlFor="cc-gst">GST number</label>
                        <input id="cc-gst" className="st-in" value={d.gstin || ""} maxLength={15} autoCapitalize="characters" onChange={(e) => setD((s) => ({ ...s, gstin: cleanGstin(e.target.value) }))} />
                        {gst.status === "loading" && <p className="st-hint">Finding the company…</p>}
                        {gst.status === "fail" && <p className="st-hint warn">Couldn't find this GST number. Type the company name.</p>}
                    </div>
                    <div className="st-f"><label htmlFor="cc-name">Company name</label>
                        <input id="cc-name" className="st-in" value={d.name || ""} onChange={(e) => setD((s) => ({ ...s, name: e.target.value }))} /></div>
                    <p className="st-sec">Contacts</p>
                    <ContactRowsEditor rows={rows} errors={rowErrs} idPrefix="cc-c"
                        onChange={(n) => { setRows(n); setRowErrs({}); setErr(""); }} />
                    {err && <p className="st-err" role="alert">{err}</p>}
                    <button type="button" className="st-btn pri" disabled={busy} onClick={save}>{busy ? <Loader2 size={16} className="st-spin" /> : null}Save details</button>
                </div>
            )}
        </section>
    );
});

// Won / lost confirmation.
function OutcomeDialog({ kind, open, busy, onCancel, onConfirm, onExited }) {
    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy && open) onCancel(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, open, onCancel]);
    useEffect(() => {
        if (open) return undefined;
        const t = setTimeout(onExited, 280);   // unmount after the exit animation
        return () => clearTimeout(t);
    }, [open, onExited]);
    const won = kind === "won";
    return createPortal(
        <div className={`st-ov${open ? "" : " out"}`} data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy && open) onCancel(); }}>
            <div className="st-sheet st-confirm" role="alertdialog" aria-modal="true" aria-label={`Mark as ${kind}`}>
                <div className="st-sh-b">
                    <div className={`st-okc ${won ? "" : "lost"}`}>{won ? <Trophy size={26} /> : <XCircle size={28} />}</div>
                    <h2 className="st-center st-conf-h">{won ? "Mark this enquiry as won?" : "Mark this enquiry as lost?"}</h2>
                    <p className="st-hint st-center">
                        {won ? "The customer is going ahead. The enquiry will be closed and counted as won." : "The customer isn't going ahead. The enquiry will be closed and counted as lost."}
                        {" "}You can reopen it any time.
                    </p>
                </div>
                <div className="st-sh-f">
                    <button type="button" className="st-btn" disabled={busy} onClick={onCancel}>Cancel</button>
                    <button type="button" className={`st-btn ${won ? "ok" : "bad"}`} disabled={busy} onClick={onConfirm}>
                        {busy ? <Loader2 size={16} className="st-spin" /> : null}{won ? "Mark as won" : "Mark as lost"}
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

const pad2 = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const DEFAULT_REMINDER_TIME = "09:00";
const MAX_REMINDER_DAYS = 365;

// Date + optional time (the person's local time) -> { at: Date } or { error }.
function buildReminder(date, time) {
    if (!date) return { error: "Choose a date." };
    const at = new Date(`${date}T${time || DEFAULT_REMINDER_TIME}:00`);
    if (Number.isNaN(at.getTime())) return { error: "Enter a valid date and time." };
    if (at.getTime() <= Date.now()) {
        return { error: time ? "Pick a date and time in the future." : "9:00 AM today has already passed. Pick a later date or set a time." };
    }
    if (at.getTime() > Date.now() + MAX_REMINDER_DAYS * 864e5) return { error: "Reminders can be set up to a year ahead." };
    return { at };
}

function ReminderDialog({ current, open, busy, onCancel, onSave, onExited }) {
    const init = current ? new Date(current) : null;
    const [date, setDate] = useState(init ? ymd(init) : "");
    const [time, setTime] = useState(init ? `${pad2(init.getHours())}:${pad2(init.getMinutes())}` : "");
    const [err, setErr] = useState("");
    const today = ymd(new Date());
    const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };

    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy && open) onCancel(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, open, onCancel]);
    useEffect(() => {
        if (open) return undefined;
        const t = setTimeout(onExited, 280);
        return () => clearTimeout(t);
    }, [open, onExited]);

    const submit = () => {
        const r = buildReminder(date, time);
        if (r.error) return setErr(r.error);
        setErr("");
        onSave(r.at.toISOString());
    };

    return createPortal(
        <div className={`st-ov${open ? "" : " out"}`} data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy && open) onCancel(); }}>
            <div className="st-sheet st-confirm" role="dialog" aria-modal="true" aria-label="Set reminder">
                <div className="st-sh-b">
                    <div className="st-okc rem"><Bell size={26} /></div>
                    <h2 className="st-center st-conf-h">{current ? "Change reminder" : "Set a reminder"}</h2>
                    <p className="st-hint st-center">Leave the time empty to be reminded at 9:00 AM that day.</p>
                    <div className="st-seg" style={{ marginTop: 12 }}>
                        {[["Tomorrow", 1], ["In 3 days", 3], ["Next week", 7]].map(([l, n]) => (
                            <button key={l} type="button" aria-pressed={date === dayPlus(n)} onClick={() => { setDate(dayPlus(n)); setErr(""); }}>{l}</button>
                        ))}
                    </div>
                    <div className="st-two">
                        <div className="st-f"><label htmlFor="rm-d">Date</label>
                            <input id="rm-d" className="st-in" type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); setErr(""); }} /></div>
                        <div className="st-f"><label htmlFor="rm-t">Time (optional)</label>
                            <input id="rm-t" className="st-in" type="time" value={time} onChange={(e) => { setTime(e.target.value); setErr(""); }} /></div>
                    </div>
                    {err && <p className="st-err" role="alert">{err}</p>}
                </div>
                <div className="st-sh-f">
                    <button type="button" className="st-btn" disabled={busy} onClick={onCancel}>Cancel</button>
                    <button type="button" className="st-btn pri" disabled={busy} onClick={submit}>
                        {busy ? <Loader2 size={16} className="st-spin" /> : null}Save reminder
                    </button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

// Owns its own state (text, files, menu), so keystrokes never re-render the thread above it.
// Enter sends, Shift+Enter makes a new line. Sending is instant: the parent shows the entry and saves it in the background.
function Composer({ token, threadId, say, onSend, onVoice, onQuote, onOutcome, onRemind, onAddProduct, hasReminder, hasProduct, people, onTyping, replyTo, onClearReply, who, meId }) {
    const [text, setText] = useState("");
    const [files, setFiles] = useState([]);
    const [menu, setMenu] = useState(false);
    const taRef = useRef(null);
    const fileRef = useRef(null);
    const wrapRef = useRef(null);
    const mn = useMentions({ people, text, setText, taRef });
    const rec = useVoiceRecorder({ onDone: onVoice, onError: say });
    const touch = useTouchDevice();

    useEffect(() => { if (replyTo) taRef.current?.focus(); }, [replyTo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const fit = useCallback(() => {
        const t = taRef.current; if (!t) return;
        t.style.height = "auto";
        const want = t.scrollHeight;
        t.style.height = `${Math.min(want, COMPOSER_MAX)}px`;
        t.style.overflowY = want > COMPOSER_MAX ? "auto" : "hidden";
    }, []);
    useLayoutEffect(() => { fit(); }, [text, fit]);

    useEffect(() => {
        if (!menu) return undefined;
        const away = (e) => { if (!wrapRef.current?.contains(e.target)) setMenu(false); };
        const esc = (e) => { if (e.key === "Escape") setMenu(false); };
        document.addEventListener("pointerdown", away);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
    }, [menu]);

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
            // a photo's pixel size lets the chat reserve the right shape before the picture loads
            const dimsP = isImage(file) ? readImageSize(file) : Promise.resolve(null);
            setFiles((p) => [...p, { id, name: file.name, size: file.size, status: "uploading", preview }]);
            uploadThreadFile(token, threadId, file).then(async (r) => {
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
        if (uploading && (text.trim() || ready.length)) return say("Wait for the file to finish uploading.");
        if (!canSend) return;
        const previews = {};
        ready.forEach((f) => { if (f.preview) previews[f.attachment.path] = f.preview; });
        onSend({ body: text.trim(), attachments: ready.map((f) => f.attachment), previews, mentions: mn.collect(text) });
        setText(""); setFiles([]); mn.reset(); onTyping?.(false);
        taRef.current?.focus();
    };
    const onKey = (e) => {
        if (mn.onKeyDown(e)) return;
        if (e.key === "Escape" && replyTo) { onClearReply(); return; }
        if (!isSendKey(e, touch)) return;
        e.preventDefault();
        send();
    };
    const run = (fn) => () => { setMenu(false); fn(); };

    return (
        <div className="st-compose">
            {files.length > 0 && (
                <div className="st-pend">
                    {files.map((f) => (
                        <span key={f.id} className={`st-chip ${f.status}`} title={f.error || ""}>
                            {f.status === "uploading" ? <Loader2 size={13} className="st-spin" /> : f.status === "error" ? <AlertCircle size={13} /> : <FileIcon name={f.name} />}
                            <span className="n">{f.name}</span>
                            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}><X size={13} /></button>
                        </span>
                    ))}
                </div>
            )}
            <input ref={fileRef} type="file" multiple hidden accept={FILE_ACCEPT} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            <ReplyBar r={replyTo} who={who} meId={meId} onClose={onClearReply} />
            <MentionList options={mn.options} idx={mn.idx} onPick={mn.pick} />
            {rec.state === "recording" ? (
                <VoiceRecordingBar secs={rec.secs} onCancel={rec.cancel} onSend={rec.stop} />
            ) : (
                <div className={`st-bar${PLUS_ON_LEFT ? "" : " flip"}`}>
                    <div className="st-plusw" ref={wrapRef}>
                        <button type="button" className="st-plus" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
                            <Plus size={20} />
                        </button>
                        <div className={`st-menu${menu ? " show" : ""}`} role="menu" aria-label="Enquiry actions" aria-hidden={!menu}>
                            <button type="button" role="menuitem" onClick={run(() => fileRef.current?.click())}><Paperclip size={17} />Add files</button>
                            {!hasProduct && (
                                <button type="button" role="menuitem" className="hl" onClick={run(onAddProduct)}><PackagePlus size={17} />Add product</button>
                            )}
                            <button type="button" role="menuitem" aria-disabled={!hasProduct} className={hasProduct ? undefined : "dis"} onClick={run(onQuote)}>
                                <Receipt size={17} />
                                {hasProduct ? "Send quotation" : <span className="st-mi"><b>Send quotation</b><small>Add the product first</small></span>}
                            </button>
                            <button type="button" role="menuitem" onClick={run(onRemind)}><Bell size={17} />{hasReminder ? "Change reminder" : "Set reminder"}</button>
                            <hr />
                            <button type="button" role="menuitem" className="ok" onClick={run(() => onOutcome("won"))}><Trophy size={17} />Mark as won</button>
                            <button type="button" role="menuitem" className="bad" onClick={run(() => onOutcome("lost"))}><XCircle size={17} />Mark as lost</button>
                        </div>
                    </div>
                    <textarea ref={taRef} className="st-ta" rows={1} value={text} maxLength={4000} aria-label="Write an update"
                        placeholder="Write an update…" enterKeyHint={touch ? "enter" : "send"}
                        onChange={(e) => { setText(e.target.value); mn.detect(e.target.value, e.target.selectionStart); onTyping?.(!!e.target.value.trim()); }}
                        onSelect={(e) => mn.detect(e.target.value, e.target.selectionStart)}
                        onBlur={() => onTyping?.(false)}
                        onKeyDown={onKey}
                        onPaste={(e) => { if (e.clipboardData?.files?.length) { addFiles(e.clipboardData.files); } }} />
                    <SendOrMic canSend={canSend} hasContent={hasContent} rec={rec} onSend={send} label="Save update" />
                </div>
            )}
            <small className="st-bar-h">{sendHint(touch)}</small>
        </div>
    );
}

export default function SalesThreadPage() {
    const { threadId } = useParams();
    const nav = useNavigate();
    const { token } = useAuth();
    const { say } = useOutletContext();

    // Start from cache when we have it (the list prefetches on hover/touch), so the page paints at once.
    const seed = useRef(token ? cacheGet(threadKey(token, threadId)) : null).current;
    const [thread, setThread] = useState(seed?.thread ?? null);
    const [entries, setEntries] = useState(seed?.entries ?? []);
    const [hasOlder, setHasOlder] = useState(!!seed?.hasOlder);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [state, setState] = useState(seed ? "ready" : "loading"); // loading | ready | missing | error
    const [msg, setMsg] = useState("");
    const [quoting, setQuoting] = useState(false);
    const [adding, setAdding] = useState(false);     // the "Add product" sheet
    const [busyKey, setBusyKey] = useState("");
    const [statusBusy, setStatusBusy] = useState(false);
    const [ask, setAsk] = useState(null);            // "won" | "lost" while the confirm dialog is open
    const [remind, setRemind] = useState(null);      // { open } while the reminder dialog is shown
    const [remBusy, setRemBusy] = useState(false);
    const [settled, setSettled] = useState(false);   // true once the first jump to the bottom is done
    const [far, setFar] = useState(false);           // scrolled well above the newest entry
    const [viewer, setViewer] = useState(null);      // { items, start, origin } while the photo viewer is open

    const idRef = useRef(threadId);
    const entriesRef = useRef(entries); entriesRef.current = entries;
    const topRef = useRef(null);
    const settledRef = useRef(false);
    const stickRef = useRef(false);        // scroll to the bottom after the next entries commit
    const anchorRef = useRef(null);        // keeps the screen still when older entries are prepended
    const olderBusy = useRef(false);
    const queueRef = useRef(Promise.resolve());   // saves run one after another, so order is kept

    const [replyTo, setReplyTo] = useState(null);
    const replyRef = useRef(null); replyRef.current = replyTo;
    const voiceRef = useRef(new Map());          // tmpId -> { file, duration, replyTo } for retrying failed voice notes

    // Older cached threads have no flag: they always had a product.
    const hasProduct = thread ? thread.hasProduct !== false : true;
    const meId = thread?.viewerId || thread?.salespersonId;       // who is looking at this page
    const isOwner = !thread || thread.isOwner !== false;

    // mode "fresh": newest page, replaces the list. mode "after": only what's new since the last saved entry we hold.
    const load = useCallback(async (mode) => {
        const mine = threadId;
        const real = entriesRef.current.filter((e) => !e.local);
        const last = real[real.length - 1];
        const useAfter = mode === "after" && !!last;
        const res = await fetchThread(token, mine, useAfter ? { after: last.createdAt } : { limit: FIRST_PAGE });
        if (idRef.current !== mine) return;
        if (!res.success) {
            if (mode === "after") return;
            if (res.status === 404) setState("missing"); else { setMsg(res.message || "Couldn't load this enquiry."); setState("error"); }
            return;
        }
        if (res.reset) return load("fresh");   // too much happened while away: reload the newest page
        setThread(res.thread);                 // heading, product and banner follow the server (live refresh included)
        if (useAfter) {
            if (res.entries?.length && distFromBottom() < 260) stickRef.current = true;   // follow new entries only if already near the end
            setEntries((prev) => mergeIncoming(prev, res.entries));
        } else {
            setEntries((prev) => [...(res.entries || []), ...prev.filter((e) => e.local)]);
            setHasOlder(!!res.hasOlder);
        }
        setState("ready");
    }, [token, threadId]);
    const loadRef = useRef(load); loadRef.current = load;

    useEffect(() => {
        if (idRef.current !== threadId) {   // moved to a different thread inside the same component
            idRef.current = threadId; settledRef.current = false; setSettled(false); setFar(false); setViewer(null);
            const c = token ? cacheGet(threadKey(token, threadId)) : null;
            entriesRef.current = c?.entries ?? [];
            setThread(c?.thread ?? null); setEntries(c?.entries ?? []); setHasOlder(!!c?.hasOlder); setState(c ? "ready" : "loading");
        }
        if (token) load(entriesRef.current.length ? "after" : "fresh");
    }, [token, threadId, load]);

    useRfqLive(() => loadRef.current("after"), { enabled: !!token && state === "ready" });

    // ---- chat: people, live events, read tracking ----
    const isReady = state === "ready";
    const [people, setPeople] = useState({ list: [], canManage: false });
    const [sheet, setSheet] = useState(false);

    const loadPeople = useCallback(async () => {
        const r = await fetchChatParticipants(token, threadId);
        if (r.success) setPeople({ list: r.participants || [], canManage: !!r.canManage });
    }, [token, threadId]);
    useEffect(() => { if (token && isReady) loadPeople(); }, [token, threadId, isReady, loadPeople]);

    const chat = useChatSocket(threadId, {
        selfId: meId,
        onMessage: (p) => {
            if (!p.entry) return;
            if (distFromBottom() < 260) stickRef.current = true;
            setEntries((prev) => mergeIncoming(prev, [p.entry]));
        },
        onParticipants: loadPeople,
    });

    const nameMap = useMemo(() => new Map(people.list.map((p) => [p.userId, p.name])), [people.list]);
    const who = useCallback((id, fb) => nameMap.get(id) || fb || "Teammate", [nameMap]);
    const tagNames = useMemo(() => people.list.map((p) => p.name), [people.list]);
    const tagPeople = useMemo(() => people.list.filter((p) => p.userId !== meId), [people.list, meId]);

    // Reading the chat (tab visible) clears unread badges and stops the 1-hour WhatsApp reminder.
    // Reading = the chat is open and visible. Confirmed again every 20s so being present always counts as reading.
    useEffect(() => {
        if (!isReady || !token) return undefined;
        const fire = () => { if (document.visibilityState === "visible") markChatRead(token, threadId); };
        const t = setTimeout(fire, 400);
        const beat = setInterval(fire, 20000);
        document.addEventListener("visibilitychange", fire);
        window.addEventListener("focus", fire);
        return () => {
            clearTimeout(t); clearInterval(beat);
            document.removeEventListener("visibilitychange", fire);
            window.removeEventListener("focus", fire);
        };
    }, [isReady, token, threadId, entries.length]);

    // keep the cache warm for next time (never cache unsent local entries)
    useEffect(() => {
        if (state === "ready" && thread && token) cacheSet(threadKey(token, threadId), { thread, entries: entries.filter((e) => !e.local), hasOlder });
    }, [state, thread, entries, hasOlder, token, threadId]);

    // ---- scrolling ----
    // 1) older entries were prepended: restore the exact position
    useLayoutEffect(() => {
        const a = anchorRef.current;
        if (!a) return;
        anchorRef.current = null;
        jump(a.y + (document.documentElement.scrollHeight - a.h));
    }, [entries]);

    // 2) first paint of a thread: go to the newest entry. Later: follow smoothly, only when asked (own update / near the end)
    useLayoutEffect(() => {
        if (state !== "ready") return;
        if (!settledRef.current) {
            settledRef.current = true;
            toBottom();
            requestAnimationFrame(() => { toBottom(); setSettled(true); });   // once more after images/fonts settle
            return;
        }
        if (stickRef.current) { stickRef.current = false; smoothToBottom(); }
    }, [entries, state]);

    useEffect(() => {
        if (state !== "ready" || typeof ResizeObserver === "undefined") return undefined;
        let pinned = true;
        const release = () => { pinned = false; };
        const opts = { passive: true };
        window.addEventListener("wheel", release, opts);
        window.addEventListener("touchmove", release, opts);
        window.addEventListener("keydown", release);
        const ro = new ResizeObserver(() => { if (pinned) toBottom(); });
        ro.observe(document.body);
        ro.observe(document.documentElement);
        const t = setTimeout(release, 1500);
        return () => {
            clearTimeout(t);
            ro.disconnect();
            window.removeEventListener("wheel", release, opts);
            window.removeEventListener("touchmove", release, opts);
            window.removeEventListener("keydown", release);
        };
    }, [state, threadId]);

    // "Latest" button: shown once the person has scrolled well above the newest entry.
    useEffect(() => {
        if (state !== "ready") return undefined;
        let raf = 0;
        const check = () => { raf = 0; setFar(distFromBottom() > 420); };
        const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
        window.addEventListener("scroll", onScroll, { passive: true });
        check();
        return () => { window.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
    }, [state, threadId]);

    // ---- older entries, loaded in bunches as the person scrolls up ----
    const loadOlder = useCallback(async () => {
        const first = entriesRef.current.find((e) => !e.local);
        if (olderBusy.current || !first) return;
        olderBusy.current = true; setLoadingOlder(true);
        const mine = threadId;
        const res = await fetchThread(token, mine, { before: first.createdAt, beforeId: first.id, limit: OLDER_PAGE });
        olderBusy.current = false;
        if (idRef.current !== mine) return;
        setLoadingOlder(false);
        if (!res.success) return say(res.message || "Couldn't load older updates.");
        anchorRef.current = { h: document.documentElement.scrollHeight, y: window.scrollY };
        setEntries((prev) => mergeEntries(prev, res.entries));
        setHasOlder(!!res.hasOlder);
    }, [token, threadId, say]);
    const loadOlderRef = useRef(loadOlder); loadOlderRef.current = loadOlder;

    // Re-created whenever the list changes, so it re-checks if the top is still on screen after a batch lands.
    useEffect(() => {
        const el = topRef.current;
        if (!el || !hasOlder || !settled || state !== "ready" || typeof IntersectionObserver === "undefined") return undefined;
        const io = new IntersectionObserver(([hit]) => { if (hit.isIntersecting) loadOlderRef.current(); }, { rootMargin: "700px 0px 0px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [hasOlder, settled, state, entries.length]);

    // ---- photo viewer ----
    // Gathers every photo of the thread (oldest to newest) so the viewer can swipe through all of them.
    const whoRef = useRef(who); whoRef.current = who;
    const meRef = useRef(meId); meRef.current = meId;
    const openImage = useCallback((path, el) => {
        const items = [];
        for (const e of entriesRef.current) {
            if (e.kind === "system") continue;
            const mine = !e.authorId || e.authorId === meRef.current;
            for (const a of e.attachments || []) {
                if (!isImage(a) || !a.url) continue;
                items.push({
                    path: a.path, url: a.url, name: a.name, size: a.size, type: a.type,
                    createdAt: e.createdAt, body: e.body || "", entryId: e.id,
                    sender: mine ? "You" : whoRef.current(e.authorId, e.authorName),
                });
            }
        }
        const start = items.findIndex((x) => x.path === path);
        if (start < 0) return;
        const r = el?.getBoundingClientRect?.();
        setViewer({ items, start, origin: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null });
    }, []);
    const closeViewer = useCallback(() => setViewer(null), []);

    // ---- actions ----
    // Save one local entry in the background (queued, so several quick sends stay in order).
    const post = useCallback((tmpId, payload) => {
        queueRef.current = queueRef.current.then(async () => {
            const res = await postThreadEntry(token, threadId, payload);
            if (idRef.current !== threadId) return;
            if (!res.success) {
                setEntries((prev) => prev.map((e) => (e.id === tmpId ? { ...e, failed: true, error: res.message } : e)));
                return;
            }
            setEntries((prev) => {
                const rest = prev.filter((e) => e.id !== tmpId);
                // a live refresh may already have brought the saved copy: then just drop our local one
                if (rest.some((e) => e.id === res.entry.id)) return rest;
                return mergeEntries(rest, [{ ...res.entry, clientKey: tmpId }]);
            });
        }).catch(() => { /* never break the queue */ });
    }, [token, threadId]);

    const postVoice = useCallback((tmpId) => {
        queueRef.current = queueRef.current.then(async () => {
            const v = voiceRef.current.get(tmpId); if (!v) return;
            const fail = (message) => setEntries((prev) => prev.map((e) => (e.id === tmpId ? { ...e, failed: true, error: message } : e)));
            const up = await uploadChatFile(token, threadId, v.file);
            if (idRef.current !== threadId) return;
            if (!up.success) return fail(up.message);
            const res = await postThreadEntry(token, threadId, {
                body: "", mentions: [], replyTo: v.replyTo || undefined,
                attachments: [{ ...up.attachment, duration: v.duration }],
            });
            if (idRef.current !== threadId) return;
            if (!res.success) return fail(res.message);
            voiceRef.current.delete(tmpId);
            setEntries((prev) => {
                const rest = prev.filter((e) => e.id !== tmpId);
                if (rest.some((e) => e.id === res.entry.id)) return rest;
                return mergeEntries(rest, [{ ...res.entry, clientKey: tmpId }]);
            });
        }).catch(() => { /* never break the queue */ });
    }, [token, threadId]);

    // Instant: show the entry now, save it behind the scenes.
    const onSend = useCallback(({ body, attachments, previews, mentions }) => {
        const now = new Date().toISOString();
        const id = `tmp-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const rp = replyRef.current;
        const tmp = {
            id, clientKey: id, local: true, kind: "note", authorId: meId, body, createdAt: now, replyTo: rp,
            attachments: attachments.map((a) => ({ ...a, url: previews?.[a.path] || null })),
            payload: { body, attachments, mentions, replyTo: rp?.id || undefined },
        };
        stickRef.current = true;
        setEntries((prev) => mergeEntries(prev, [tmp]));
        setThread((t) => (t ? { ...t, lastActivityAt: now, reminderAt: null } : t));
        setReplyTo(null);
        post(id, tmp.payload);
    }, [post, meId]);

    const sendVoice = useCallback(({ blob, type, duration }) => {
        const now = new Date().toISOString();
        const id = `tmp-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type });
        const rp = replyRef.current;
        voiceRef.current.set(id, { file, duration, replyTo: rp?.id || null });
        const tmp = {
            id, clientKey: id, local: true, kind: "note", authorId: meId, body: "", createdAt: now, replyTo: rp,
            attachments: [{ path: id, name: file.name, type, size: file.size, duration, url: URL.createObjectURL(blob) }],
        };
        stickRef.current = true;
        setEntries((prev) => mergeEntries(prev, [tmp]));
        setThread((t) => (t ? { ...t, lastActivityAt: now, reminderAt: null } : t));
        setReplyTo(null);
        postVoice(id);
    }, [postVoice, meId]);

    const onResend = useCallback((id) => {
        setEntries((prev) => prev.map((x) => (x.id === id ? { ...x, failed: false, error: undefined } : x)));
        if (voiceRef.current.has(id)) return postVoice(id);
        const e = entriesRef.current.find((x) => x.id === id);
        if (e?.payload) post(id, e.payload);
    }, [post, postVoice]);
    const onDiscard = useCallback((id) => { voiceRef.current.delete(id); setEntries((prev) => prev.filter((x) => x.id !== id)); }, []);
    const onReply = useCallback((e) => setReplyTo(snippetOf(e, meId)), [meId]);

    const retry = useCallback(async (quoteId, channel) => {
        setBusyKey(`${quoteId}:${channel}`);
        const res = await resendThreadQuote(token, threadId, quoteId, [channel]);
        setBusyKey("");
        if (!res.success) return say(res.message || "Couldn't resend the quotation.");
        setThread((t) => (t ? { ...t, reminderAt: null } : t));
        setEntries((prev) => prev.map((e) => (e.quote?.id === quoteId ? { ...e, quote: res.quote } : e)));

        say(res.message);
    }, [token, threadId, say]);

    const pageRef = useRef(null);
    useLayoutEffect(() => {
        const el = pageRef.current;
        if (!el) return undefined;
        const fit = () => {
            const top = el.getBoundingClientRect().top + window.scrollY;
            el.style.setProperty("--st-min", `calc(100dvh - ${Math.max(Math.round(top), 0)}px)`);
        };
        fit();
        window.addEventListener("resize", fit);
        return () => window.removeEventListener("resize", fit);
    }, [state]);

    // next: "won" | "lost" | "open" (reopen)
    const changeStatus = async (next) => {
        setStatusBusy(true);
        const res = await setThreadStatus(token, threadId, next);
        setStatusBusy(false);
        if (!res.success) { say(res.message || "Couldn't update the enquiry."); return; }
        closeAsk();
        setThread((t) => ({ ...t, ...res.thread }));
        stickRef.current = true;
        load("after");
        say(next === "open" ? "Enquiry reopened." : `Marked as ${next}.`);
    };

    const onCustomerSaved = useCallback((t) => setThread((s) => ({ ...s, ...t })), []);

    // "Send quotation" needs a product. Without one, the same tap opens the Add product sheet instead.
    const openQuote = useCallback(() => {
        if (!hasProduct) { say("Add the product first, then send the quotation."); setAdding(true); return; }
        setQuoting(true);
    }, [hasProduct, say]);
    const openAddProduct = useCallback(() => setAdding(true), []);
    const closeAddProduct = useCallback(() => setAdding(false), []);

    // The product was saved: the heading, the banner, the menu and the log all update right now (no refresh needed).
    const onProductAdded = useCallback((res) => {
        setThread((t) => (t ? { ...t, ...res.thread } : t));
        if (res.entry) { stickRef.current = true; setEntries((prev) => mergeIncoming(prev, [res.entry])); }
        setAdding(false);
        say("Product added. You can send a quotation now.");
    }, [say]);

    const askOutcome = useCallback((k) => setAsk({ kind: k, open: true }), []);
    const closeAsk = useCallback(() => setAsk((a) => (a ? { ...a, open: false } : a)), []);
    const askGone = useCallback(() => setAsk(null), []);

    const askRemind = useCallback(() => setRemind({ open: true }), []);
    const closeRemind = useCallback(() => setRemind((r) => (r ? { ...r, open: false } : r)), []);
    const remindGone = useCallback(() => setRemind(null), []);

    // iso = set / change, null = remove
    const saveReminder = async (iso) => {
        setRemBusy(true);
        const res = await setThreadReminder(token, threadId, iso);
        setRemBusy(false);
        if (!res.success) { say(res.message || "Couldn't update the reminder."); return; }
        closeRemind();
        setThread((t) => ({ ...t, ...res.thread }));
        if (iso) stickRef.current = true;
        load("after");
        say(iso ? "Reminder set." : "Reminder removed.");
    };

    if (state === "loading") {
        return (
            <div className="gd st-page"><div className="st-sk tall" style={{ marginTop: 22 }} /><div className="st-sk tall" /><div className="st-sk tall" /></div>
        );
    }
    if (state !== "ready" || !thread) {
        return (
            <div className="gd st-page"><div className="st-empty-card" style={{ marginTop: 22 }}>
                <b>{state === "missing" ? "This enquiry isn't available" : msg}</b>
                {state === "missing" ? "It may have been removed, or it belongs to another salesperson." : ""}
                <button type="button" className="st-btn" onClick={() => (state === "missing" ? nav("/sales/enquiries") : (setState("loading"), load("fresh")))}>{state === "missing" ? "Back to RFQs" : "Try again"}</button>
            </div></div>
        );
    }

    const closed = thread.status === "closed";
    const st = stateOf(thread);
    const cold = thread.kind === "cold_call";

    return (
        <div className="gd st-page" ref={pageRef}>
            <header className="st-head">
                <Link to="/sales/enquiries" className="st-ib" aria-label="Back to RFQs"><ArrowLeft size={18} /></Link>
                <div className="st-head-t">
                    <h1>{thread.displayName}</h1>
                    <p>{hasProduct ? `${thread.productName} · ${qty(thread.quantity)} ${thread.unit}` : cold ? "Cold call · no product yet" : "No product yet"}</p>
                    <p className="sub">
                        {cold ? "Logged" : "Posted"} {dateTime(thread.createdAt)}
                        {cold && hasProduct ? " · Started as a cold call" : ""}
                        {!isOwner && thread.salespersonName ? ` · Owner: ${thread.salespersonName}` : ""}
                    </p>
                </div>
                <ParticipantStack people={people.list} onClick={() => setSheet(true)} />
                <span className={`st-state ${st.k}`}>{st.l}</span>
            </header>

            <CustomerCard token={token} thread={thread} say={say} onSaved={onCustomerSaved} />

            {!hasProduct && !closed && (
                <div className="st-noprod" role="status">
                    <PackagePlus size={16} />
                    <span>No product added yet. Add the product before sending a quotation.</span>
                    <button type="button" className="st-btn pri" onClick={openAddProduct}><PackagePlus size={15} />Add product</button>
                </div>
            )}

            {thread.reminderAt && !closed && (() => {
                const due = new Date(thread.reminderAt).getTime() <= Date.now();
                return (
                    <div className={`st-rem${due ? " due" : ""}`}>
                        <Bell size={16} />
                        <span>{due ? "Reminder due" : "Reminder"} · {dateTime(thread.reminderAt)}</span>
                        <button type="button" onClick={askRemind}>Change</button>
                        <button type="button" disabled={remBusy} onClick={() => saveReminder(null)}>Remove</button>
                    </div>
                );
            })()}

            {thread.specifications && <p className="st-specs"><b>Specifications</b>{thread.specifications}</p>}

            <div className="st-log">
                {hasOlder && (
                    <div className="st-older" ref={topRef}>
                        {loadingOlder
                            ? <span className="st-older-l"><Loader2 size={14} className="st-spin" />Loading earlier updates…</span>
                            : <button type="button" className="st-btn" onClick={loadOlder}>Show earlier updates</button>}
                    </div>
                )}
                <Timeline entries={entries} busyKey={busyKey} onRetry={retry} onResend={onResend} onDiscard={onDiscard}
                    onReply={onReply} onOpenImage={openImage} ownerId={meId} who={who} tagNames={tagNames} />
            </div>

            {/* Sticky dock: the "Latest" button lives inside it, so it always sits just above the composer, whatever its height. */}
            <div className="st-dock">
                <TypingLine names={chat.typingNames} />
                <button type="button" className={`st-jump${far ? " show" : ""}`} onClick={smoothToBottom}
                    aria-label="Jump to the latest update" aria-hidden={!far} tabIndex={far ? 0 : -1}>
                    <ArrowDown size={16} />Latest
                </button>
                {closed ? (
                    <div className={`st-closedbar ${st.k}`}>
                        <span>
                            {st.k === "won" ? <Trophy size={17} /> : st.k === "lost" ? <XCircle size={17} /> : null}
                            {st.k === "won" ? "This enquiry was won." : st.k === "lost" ? "This enquiry was lost." : "This enquiry is closed."}
                        </span>
                        <button type="button" className="st-btn" disabled={statusBusy} onClick={() => changeStatus("open")}>
                            {statusBusy ? <Loader2 size={16} className="st-spin" /> : <RotateCcw size={15} />}Reopen
                        </button>
                    </div>
                ) : (
                    <Composer key={threadId} token={token} threadId={threadId} say={say} onSend={onSend} onVoice={sendVoice} onQuote={openQuote}
                        onOutcome={askOutcome} onRemind={askRemind} onAddProduct={openAddProduct}
                        people={tagPeople} onTyping={chat.emitTyping}
                        replyTo={replyTo} onClearReply={() => setReplyTo(null)} who={who} meId={meId}
                        hasReminder={!!thread.reminderAt} hasProduct={hasProduct} />
                )}
            </div>

            {quoting && hasProduct && (
                <SalesQuoteSheet token={token} thread={thread} onClose={() => setQuoting(false)}
                    onThread={(t) => setThread((s) => ({ ...s, ...t }))}
                    onSent={() => { stickRef.current = true; load("after"); }} />
            )}

            {adding && !hasProduct && (
                <SalesAddProductSheet token={token} thread={thread} onClose={closeAddProduct} onAdded={onProductAdded} />
            )}

            {ask && <OutcomeDialog kind={ask.kind} open={ask.open} busy={statusBusy}
                onCancel={closeAsk} onConfirm={() => changeStatus(ask.kind)} onExited={askGone} />}

            {remind && <ReminderDialog current={thread.reminderAt} open={remind.open} busy={remBusy}
                onCancel={closeRemind} onSave={saveReminder} onExited={remindGone} />}

            {sheet && (
                <ParticipantsSheet token={token} threadId={threadId} people={people.list} meId={meId}
                    canManage={people.canManage} onClose={() => setSheet(false)}
                    onChanged={(list) => {
                        setPeople((p) => ({ ...p, list }));
                        if (!isOwner && !list.some((x) => x.userId === meId)) nav("/sales/enquiries", { replace: true });
                    }} />
            )}

            {viewer && <ImageViewer items={viewer.items} start={viewer.start} origin={viewer.origin} say={say} onClose={closeViewer} />}
        </div>
    );
}