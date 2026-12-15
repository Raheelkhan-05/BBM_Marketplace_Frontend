// src/components/qa/ProductQA.jsx
// The FAQ under ONE seller listing. Used in the Home feed's seller list, the seller store view and the
// BrandItemSellers page. Collapsed it is one slim row (count loaded in a single batched request); it loads the
// questions only when opened.
//
// Also exports QaThread (one question + everything said about it + composer), shared with the seller's inbox.
//
// How a question reads
//   The question is the heading. Everything said about it hangs off a rail underneath, like replies to a post:
//   answers and comments at the first level, and replies to those one level in, each saying who it answers.
//   Any number of buyers can join (shown as Buyer, Buyer 2, Buyer 3 ... to the public; real names to the seller).
//
// Sending
//   Nothing here waits for the network. A message is placed in the queue (utils/qaOutbox.js), appears at once as
//   sent, and is delivered in the background with automatic retries. Only a real refusal is shown, inline.
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
    MessageCircle, Send, EyeOff, Eye, ChevronDown, Loader2, Ban, MoreHorizontal, User, Store, Clock, CornerDownRight, CornerUpLeft, X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";
import * as qa from "../../utils/productQaApi.js";
import { enqueue, retry, discard, onSent, setOutboxToken, useQaOutbox, mergeThreads } from "../../utils/qaOutbox.js";

const C = {
    ink: "#0B1116", body: "#27323A", muted: "#667077", hair: "rgba(11,17,22,0.09)", hairSoft: "rgba(11,17,22,0.05)",
    teal: "#006F83", tealTint: "#EEF6F8", amber: "#B45309", red: "#B3261E",
};
const Q_MAX = 600, R_MAX = 1000, PAGE = 5, FOLD = 3;

// One-tap starters for the buyer. They only fill the box; the buyer can edit before sending.
const STARTERS = [
    ["Bulk price", "What's your best price for a bulk order?"],
    ["In stock?", "Is this in stock right now?"],
    ["Delivery time", "How soon can you deliver?"],
];

// Small shared stylesheet, injected once. Motion answers an action (opening, arriving from a link) and is
// switched off for people who ask their system for reduced motion.
const CSS = `
@keyframes pqa-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes pqa-flash{0%{background-color:rgba(0,111,131,.13)}100%{background-color:transparent}}
.pqa-in{animation:pqa-in .18s ease-out both}
.pqa-flash{animation:pqa-flash 2.4s ease-out .15s both}
@media (prefers-reduced-motion:reduce){.pqa-in,.pqa-flash{animation:none}}
`;
if (typeof document !== "undefined" && !document.getElementById("pqa-css")) {
    const el = document.createElement("style");
    el.id = "pqa-css";
    el.textContent = CSS;
    document.head.appendChild(el);
}

export function timeAgo(iso) {
    const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return "just now";
    const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24); if (d < 30) return `${d}d ago`;
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

const initials = (name) => String(name || "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("");
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006F83]";

// Group the flat reply list into a tree two levels deep. A reply to a reply is shown under the first-level
// message it belongs to, with a line saying exactly which message it answers.
function buildThread(replies) {
    const byId = new Map();
    replies.forEach((r) => { byId.set(r.id, r); if (r.clientId) byId.set(r.clientId, r); });
    const rootOf = (r) => {
        let cur = r;
        for (let i = 0; i < 25 && cur.parentId && byId.has(cur.parentId); i += 1) cur = byId.get(cur.parentId);
        return cur;
    };
    const roots = [];
    const kids = new Map();
    replies.forEach((r) => {
        const root = rootOf(r);
        if (root === r) roots.push(r);
        else { if (!kids.has(root.id)) kids.set(root.id, []); kids.get(root.id).push(r); }
    });
    return { byId, groups: roots.map((root) => ({ root, children: kids.get(root.id) || [] })) };
}

// ── Pieces ──────────────────────────────────────────────────────────────────────

const BUYER_TINTS = ["#E8ECEE", "#ECE8F4", "#E4F0E7", "#F4EADB"];
const tintFor = (s) => BUYER_TINTS[[...String(s || "")].reduce((a, c) => a + c.charCodeAt(0), 0) % BUYER_TINTS.length];

function Avatar({ kind, name, label, size = 28 }) {
    const style = kind === "seller" ? { background: C.teal, color: "#fff" }
        : kind === "you" ? { background: C.ink, color: "#fff" }
            : { background: tintFor(name), color: C.body };
    let inner;
    if (kind === "seller") inner = <Store className="h-4 w-4" strokeWidth={2.2} />;
    else if (label) inner = <span className="text-[12px] font-extrabold leading-none">{label}</span>;
    else inner = <User className="h-4 w-4" strokeWidth={2.2} />;
    return <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full" style={{ ...style, width: size, height: size }}>{inner}</span>;
}

function Badge({ children }) {
    return <span className="inline-flex items-center rounded-full px-2 py-[1px] text-[12px] font-bold" style={{ background: C.hairSoft, color: C.muted }}>{children}</span>;
}

function Status({ children, icon: Icon, dot, color }) {
    return (
        <span className="inline-flex items-center gap-1 text-[13px] font-bold" style={{ color }}>
            {dot ? <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> : Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden /> : null}
            {children}
        </span>
    );
}

// Delivery state of a queued message. While it is on its way there is NOTHING to see (it just looks sent).
// A note appears only if delivery is genuinely stuck, and an error only if the server refused it.
function Delivery({ item }) {
    if (!item) return null;
    if (item.status === "failed") {
        return (
            <p role="alert" className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] font-semibold leading-snug" style={{ color: C.red }}>
                <span>{item.error ? `Couldn't send: ${item.error}` : "Couldn't send this."}</span>
                <button type="button" onClick={() => retry(item.id)} className={`rounded font-bold underline ${FOCUS}`}>Try again</button>
                <button type="button" onClick={() => discard(item.id)} className={`rounded font-bold underline ${FOCUS}`}>Discard</button>
            </p>
        );
    }
    if (item.status === "queued" && item.stalled) {
        return (
            <p className="mt-1.5 flex items-center gap-1.5 text-[13.5px] font-semibold" style={{ color: C.muted }}>
                <Clock className="h-3.5 w-3.5" aria-hidden /> Not delivered yet. We'll keep trying.
            </p>
        );
    }
    return null;
}

function Composer({ placeholder, max, onSend, autoFocus = false, label = "Send", starters, ariaLabel, context, onCancel }) {
    const [text, setText] = useState("");
    const ref = useRef(null);

    // Grows with the text (up to ~7 lines) so long messages stay readable.
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    }, [text]);

    // Sending never waits: the message is queued and the box is ready again at once.
    const send = () => {
        const v = text.trim();
        if (!v) return;
        const ok = onSend(v);
        if (ok !== false) { setText(""); ref.current?.focus(); }
    };
    const empty = text.trim().length === 0;
    const nearLimit = text.length >= max * 0.8;

    return (
        <div>
            {context && (
                <div className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: C.muted }}>
                    <CornerUpLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">{context}</span>
                    {onCancel && (
                        <button type="button" onClick={onCancel} aria-label="Cancel reply"
                            className={`-my-1 ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-black/[0.05] ${FOCUS}`}>
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            )}
            {starters && empty && (
                <div className="mb-2 flex flex-wrap gap-2">
                    {starters.map(([short, full]) => (
                        <button
                            key={short} type="button"
                            onClick={() => { setText(full); ref.current?.focus(); }}
                            className={`h-9 rounded-full border px-3.5 text-[14px] font-bold transition-colors hover:bg-[#EEF6F8] ${FOCUS}`}
                            style={{ borderColor: C.hair, color: C.teal }}
                        >
                            {short}
                        </button>
                    ))}
                </div>
            )}
            <div
                className="rounded-xl border bg-white transition-shadow focus-within:border-[#006F83] focus-within:shadow-[0_0_0_3px_rgba(0,111,131,0.14)]"
                style={{ borderColor: C.hair }}
            >
                {/* 16px on phones: anything smaller makes iOS zoom the page when the box is focused. */}
                <textarea
                    ref={ref} value={text} rows={2} maxLength={max} autoFocus={autoFocus}
                    placeholder={placeholder} aria-label={ariaLabel || placeholder}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
                    }}
                    className="block w-full resize-none bg-transparent px-3.5 pt-3 text-[16px] font-medium leading-[1.5] outline-none placeholder:text-[#8A979D] sm:text-[15.5px]"
                    style={{ color: C.ink }}
                />
                <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
                    <span className="pl-1 text-[12.5px] font-semibold tabular-nums" style={{ color: text.length >= max ? C.red : C.muted }}>
                        {nearLimit ? `${text.length}/${max}` : <span className="hidden sm:inline">{isMac() ? "⌘ Enter" : "Ctrl Enter"} to send</span>}
                    </span>
                    <button
                        type="button" onClick={send} disabled={empty}
                        className={`inline-flex h-11 items-center gap-2 rounded-lg px-4 text-[14.5px] font-bold text-white transition motion-safe:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 sm:h-10 ${FOCUS}`}
                        style={{ background: C.ink }}
                    >
                        <Send className="h-4 w-4" strokeWidth={2.4} />
                        {label}
                    </button>
                </div>
            </div>
        </div>
    );
}

// Seller-only actions. Muting a buyer is confirmed inside the menu instead of a browser dialog.
function OwnerMenu({ hidden, onHide }) {
    const [open, setOpen] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const wrap = useRef(null);
    const trigger = useRef(null);

    const close = useCallback(() => { setOpen(false); setConfirming(false); }, []);

    useEffect(() => {
        if (!open) return undefined;
        const down = (e) => { if (wrap.current && !wrap.current.contains(e.target)) close(); };
        const key = (e) => { if (e.key === "Escape") { close(); trigger.current?.focus(); } };
        document.addEventListener("pointerdown", down);
        // Capture phase: the Q&A root stops keydown from bubbling (so feed hotkeys don't fire), which would
        // otherwise swallow Escape before it reached this listener.
        document.addEventListener("keydown", key, true);
        return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key, true); };
    }, [open, close]);

    const run = async (payload) => {
        setBusy(true);
        await onHide(payload);
        setBusy(false);
        close();
    };

    const item = "flex w-full items-center gap-3 px-3.5 py-3 text-left text-[15px] font-semibold transition-colors hover:bg-black/[0.04] focus-visible:bg-black/[0.04] focus-visible:outline-none";

    return (
        <div ref={wrap} className="relative shrink-0">
            <button
                ref={trigger} type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={open}
                onClick={() => (open ? close() : setOpen(true))}
                className={`-my-1.5 -mr-2 flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-black/[0.05] ${FOCUS}`}
            >
                <MoreHorizontal className="h-5 w-5" style={{ color: C.muted }} />
            </button>

            {open && (
                <div role="menu" className="pqa-in absolute right-0 top-full z-30 mt-1.5 w-72 rounded-xl border bg-white py-1 shadow-[0_8px_28px_rgba(11,17,22,0.14)]" style={{ borderColor: C.hair }}>
                    {!confirming ? (
                        <>
                            <button type="button" role="menuitem" disabled={busy} className={item} style={{ color: C.ink }} onClick={() => run({ hidden: !hidden })}>
                                {hidden ? <Eye className="h-[18px] w-[18px]" style={{ color: C.muted }} /> : <EyeOff className="h-[18px] w-[18px]" style={{ color: C.muted }} />}
                                {hidden ? "Show again" : "Hide quietly"}
                            </button>
                            <button type="button" role="menuitem" className={item} style={{ color: C.red }} onClick={() => setConfirming(true)}>
                                <Ban className="h-[18px] w-[18px]" /> Hide &amp; mute this buyer
                            </button>
                        </>
                    ) : (
                        <div className="px-3.5 pb-3 pt-3">
                            <p className="text-[15px] font-extrabold" style={{ color: C.ink }}>Mute this buyer?</p>
                            <p className="mt-1 text-[13.5px] font-medium leading-snug" style={{ color: C.muted }}>
                                This question and all their future ones are hidden. They won't be told.
                            </p>
                            <div className="mt-3 flex gap-2">
                                <button type="button" onClick={() => setConfirming(false)} disabled={busy}
                                    className={`h-10 flex-1 rounded-lg border text-[14px] font-bold transition-colors hover:bg-black/[0.04] ${FOCUS}`} style={{ borderColor: C.hair, color: C.ink }}>
                                    Cancel
                                </button>
                                <button type="button" autoFocus onClick={() => run({ hidden: true, mute: true })} disabled={busy}
                                    className={`inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-[14px] font-bold text-white disabled:opacity-60 ${FOCUS}`} style={{ background: C.red }}>
                                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}Hide &amp; mute
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// One message in the thread (an answer, a comment or a reply to one of them).
function Comment({ r, owner, small = false, quote = null, canAct, onReply, composer }) {
    const seller = r.role === "seller";
    const name = r.authorName || (seller ? (owner ? "You" : "Seller") : "Buyer");
    const kind = seller ? "seller" : r.mine && !owner ? "you" : "buyer";
    const failed = r.outbox?.status === "failed";
    return (
        <div className="flex gap-3">
            <Avatar kind={kind} name={name} size={small ? 26 : 30} label={owner && !seller ? initials(name) : ""} />
            <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] leading-5">
                    <span className="font-bold" style={{ color: seller ? C.teal : C.ink }}>{name}</span>
                    {r.isAsker && !seller && <Badge>Asked this</Badge>}
                    <span className="text-[13px] font-medium" style={{ color: C.muted }}>{timeAgo(r.createdAt)}</span>
                </p>

                {quote && (
                    <p className="mt-1 flex min-w-0 items-start gap-1.5 text-[13.5px] leading-snug" style={{ color: C.muted }}>
                        <CornerUpLeft className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="min-w-0 truncate">
                            Replying to <b className="font-bold" style={{ color: C.body }}>{quote.authorName || "Buyer"}</b>
                            <span className="ml-1.5">“{clip(quote.body, 70)}”</span>
                        </span>
                    </p>
                )}

                {seller ? (
                    <p className="mt-1.5 whitespace-pre-wrap break-words rounded-xl rounded-tl-sm px-3.5 py-2.5 text-[15.5px] font-medium leading-[1.5]" style={{ background: C.tealTint, color: C.ink }}>
                        {r.body}
                    </p>
                ) : (
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-[15.5px] font-medium leading-[1.5]" style={{ color: C.body }}>{r.body}</p>
                )}

                <Delivery item={r.outbox} />

                {canAct && !failed && !composer && (
                    <button type="button" onClick={onReply} className={`-ml-1.5 mt-1 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[14px] font-bold transition-colors hover:bg-[#EEF6F8] ${FOCUS}`} style={{ color: C.teal }}>
                        <CornerDownRight className="h-4 w-4" strokeWidth={2.4} /> Reply
                    </button>
                )}
                {composer && <div className="mt-2.5">{composer}</div>}
            </div>
        </div>
    );
}

// ── One question with everything said about it ──────────────────────────────────
// mode: "owner" (the seller) | "viewer" (buyer or guest)
// onReply(question, text, parentReply|null) -> boolean. It only queues the message, so it returns at once.
export const QaThread = memo(function QaThread({ q, mode, onReply, onHide, onNeedLogin, highlight = false }) {
    const owner = mode === "owner";
    const canAct = owner || !!q.mine || !!q.commentable;
    const [replyTo, setReplyTo] = useState(() => (owner && !q.answered && !q.hidden ? { parent: null } : null));
    const [expanded, setExpanded] = useState(false);
    const rootRef = useRef(null);

    useEffect(() => { if (highlight) rootRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [highlight]);

    const replies = q.replies || [];
    const { byId, groups } = useMemo(() => buildThread(replies), [replies]);

    const hiddenGroups = groups.slice(FOLD);
    const mustShow = highlight || !!replyTo?.parent || hiddenGroups.some((g) => g.root.pending || g.children.some((c) => c.pending));
    const folded = groups.length > FOLD + 1 && !expanded && !mustShow;
    const shown = folded ? groups.slice(0, FOLD) : groups;
    const hiddenCount = folded ? hiddenGroups.reduce((n, g) => n + 1 + g.children.length, 0) : 0;

    const openReply = (parent) => {
        if (onNeedLogin?.("Login to join the conversation.")) return;
        setReplyTo({ parent });
    };
    const send = (text) => {
        const ok = onReply(q, text, replyTo?.parent || null);
        if (ok !== false) setReplyTo(null);
        return ok;
    };

    const askerLabel = owner ? (q.askerName || "Buyer") : q.mine ? "You" : "Buyer";
    let status = null;
    if (owner && q.hidden) status = <Status icon={EyeOff} color={C.muted}>Hidden</Status>;
    else if (owner && q.awaitingSeller) status = <Status dot color={C.amber}>Needs reply</Status>;
    else if (!owner && q.mine && !q.answered) status = <Status icon={Clock} color={C.muted}>Waiting for the seller</Status>;

    const composerFor = (parent, context, autoFocus = true) => (
        <Composer
            autoFocus={autoFocus} max={R_MAX} onSend={send} onCancel={() => setReplyTo(null)}
            label={owner ? "Send reply" : "Send"} context={context}
            placeholder={owner ? "Write your reply…" : parent ? "Write a reply…" : "Add to the conversation…"}
            ariaLabel={parent ? `Reply to ${parent.authorName || "this message"}` : owner ? "Your reply" : "Your comment"}
        />
    );

    const questionLevelOpen = replyTo && !replyTo.parent;
    const bottomLabel = owner ? "Reply" : q.mine ? "Add a follow-up" : "Add a comment";

    return (
        <article ref={rootRef} className={`px-4 py-4 ${highlight ? "pqa-flash" : ""}`}>
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="whitespace-pre-wrap break-words text-[17px] font-bold leading-[1.4]" style={{ color: q.hidden ? C.muted : C.ink }}>{q.body}</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] leading-5">
                        <span className="font-bold" style={{ color: C.body }}>{askerLabel}</span>
                        <span className="text-[13px] font-medium" style={{ color: C.muted }}>{timeAgo(q.createdAt)}</span>
                        {status}
                    </p>
                    <Delivery item={q.outbox} />
                </div>
                {owner && <OwnerMenu hidden={!!q.hidden} onHide={(payload) => onHide(q.id, payload)} />}
            </div>

            {groups.length > 0 && (
                <div className="ml-[14px] mt-4 border-l-2 pl-4" style={{ borderColor: C.hair }}>
                    <ul className="space-y-5">
                        {shown.map((g) => (
                            <li key={g.root.id}>
                                <Comment
                                    r={g.root} owner={owner} canAct={canAct} onReply={() => openReply(g.root)}
                                    composer={replyTo?.parent?.id === g.root.id ? composerFor(g.root, `Replying to ${g.root.authorName || "this message"}`) : null}
                                />
                                {g.children.length > 0 && (
                                    <div className="ml-[13px] mt-3.5 space-y-3.5 border-l-2 pl-3.5" style={{ borderColor: C.hairSoft }}>
                                        {g.children.map((c) => (
                                            <Comment
                                                key={c.id} r={c} owner={owner} small canAct={canAct} quote={byId.get(c.parentId) || null}
                                                onReply={() => openReply(c)}
                                                composer={replyTo?.parent?.id === c.id ? composerFor(c, `Replying to ${c.authorName || "this message"}`) : null}
                                            />
                                        ))}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                    {hiddenCount > 0 && (
                        <button type="button" onClick={() => setExpanded(true)} className={`mt-4 inline-flex h-10 items-center rounded-lg px-1 text-[14.5px] font-bold hover:underline ${FOCUS}`} style={{ color: C.teal }}>
                            View {hiddenCount} more {hiddenCount === 1 ? "reply" : "replies"}
                        </button>
                    )}
                </div>
            )}

            {canAct && (questionLevelOpen ? (
                <div className="mt-4">
                    {composerFor(null, groups.length ? "Replying to the question" : null, !owner || q.answered)}
                </div>
            ) : !replyTo ? (
                <button
                    type="button" onClick={() => openReply(null)}
                    className={`mt-4 inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[14.5px] font-bold transition-colors hover:bg-[#EEF6F8] ${FOCUS}`}
                    style={{ borderColor: C.hair, color: C.teal }}
                >
                    <CornerDownRight className="h-4 w-4" strokeWidth={2.4} />
                    {bottomLabel}
                </button>
            ) : null)}
        </article>
    );
});

function SkeletonRows() {
    return (
        <div aria-hidden className="divide-y divide-[rgba(11,17,22,0.07)]">
            {[0, 1].map((i) => (
                <div key={i} className="space-y-2.5 px-4 py-4">
                    <span className="block h-4 w-4/5 animate-pulse rounded" style={{ background: C.hairSoft }} />
                    <span className="block h-3.5 w-28 animate-pulse rounded" style={{ background: C.hairSoft }} />
                </div>
            ))}
        </div>
    );
}

function ProductQA({ submissionId, sellerName, isOwn = false, isLoggedIn, onRequireLogin, onToast }) {
    const { token } = useAuth();
    const { socket } = useSocket() || {};
    const { search } = useLocation();
    const sp = new URLSearchParams(search);
    const autoOpen = sp.get("qa") === submissionId;
    const focusId = autoOpen ? sp.get("question") : null;
    const uid = useId();

    const [open, setOpen] = useState(autoOpen);
    const [count, setCount] = useState(null);
    const [items, setItems] = useState(null);
    const [role, setRole] = useState("guest");
    const [error, setError] = useState(null);
    const [visible, setVisible] = useState(PAGE);
    const rootRef = useRef(null);
    const openRef = useRef(open);
    openRef.current = open;
    const owner = isOwn || role === "owner";

    // Messages waiting to be delivered, merged into the list as if already sent.
    const outbox = useQaOutbox();
    useEffect(() => { setOutboxToken(token || null); }, [token]);
    const pending = useMemo(() => outbox.filter((i) => i.submissionId === submissionId), [outbox, submissionId]);

    useEffect(() => {
        let alive = true;
        qa.fetchQaCount(submissionId).then((n) => { if (alive) setCount(n); });
        return () => { alive = false; };
    }, [submissionId]);

    const load = useCallback(async () => {
        const res = await qa.listQuestions(submissionId, token);
        if (!res?.success) { setError(res?.message || "Couldn't load questions."); return; }
        setError(null); setRole(res.role); setItems(res.items || []);
    }, [submissionId, token]);

    useEffect(() => { if (open) load(); }, [open, load]);

    // When the background send confirms, refresh so the server's own copy replaces the queued one.
    useEffect(() => onSent((it) => {
        if (it.submissionId !== submissionId) return;
        qa.invalidateQaCount(submissionId);
        if (openRef.current) load();
    }), [submissionId, load]);

    useEffect(() => {
        if (!socket || !open) return undefined;
        const on = (e) => { if (e?.submissionId === submissionId) load(); };
        socket.on("productQa:changed", on);
        return () => socket.off("productQa:changed", on);
    }, [socket, open, submissionId, load]);

    useEffect(() => { if (autoOpen) rootRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [autoOpen]);

    const needLogin = (message = "Login to ask the seller a question.") => {
        if (isLoggedIn && token) return false;
        onRequireLogin?.(message);
        return true;
    };

    const ask = (text) => {
        if (needLogin()) return false;
        if (text.length < 3) { onToast?.("Please write your question."); return false; }
        enqueue({ kind: "question", submissionId, body: text });
        onToast?.("Question sent to the seller");
        return true;
    };

    const reply = (q, text, parent) => {
        if (needLogin("Login to join the conversation.")) return false;
        enqueue({
            kind: "reply", role: owner ? "seller" : "buyer", submissionId, body: text,
            ...(q.pending ? { questionRef: q.id } : { questionId: q.id }),
            ...(parent ? (parent.pending ? { parentRef: parent.id } : { parentId: parent.id }) : {}),
        });
        return true;
    };

    const hide = async (id, payload) => {
        const res = await qa.hideQuestion(token, id, payload);
        if (!res?.success) { onToast?.(res?.message || "Couldn't update."); return; }
        qa.invalidateQaCount(submissionId);
        onToast?.(payload.hidden === false ? "Question is visible again" : payload.mute ? "Hidden and muted" : "Hidden quietly");
        await load();
    };

    const view = useMemo(() => mergeThreads(items || [], pending, { owner }), [items, pending, owner]);

    const label = owner ? "Questions from buyers" : "Ask the seller";
    const shown = count != null ? count : 0;
    const sub = shown > 0
        ? `${shown} answered ${shown === 1 ? "question" : "questions"}`
        : owner ? "No answered questions yet" : "Ask about price, stock or delivery";

    // A deep link (?question=…) must never land on a thread that is folded away.
    const focusIndex = focusId ? view.findIndex((q) => q.id === focusId) : -1;
    const limit = Math.max(visible, focusIndex + 1);
    const list = view.slice(0, limit);
    const hiddenCount = view.length - list.length;
    const loading = items === null && !error && view.length === 0;

    return (
        <div
            ref={rootRef}
            className="mt-3 text-left"
            style={{ pointerEvents: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
        >
            <div className="rounded-xl border bg-white" style={{ borderColor: C.hair }}>
                <button
                    type="button" id={`${uid}-btn`} aria-expanded={open} aria-controls={`${uid}-panel`} onClick={() => setOpen((v) => !v)}
                    className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[#F6F9FA] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#006F83] ${open ? "rounded-t-[11px]" : "rounded-[11px]"}`}
                >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ background: C.tealTint }}>
                        <MessageCircle className="h-5 w-5" style={{ color: C.teal }} strokeWidth={2.3} />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15.5px] font-extrabold leading-tight" style={{ color: C.ink }}>{label}</span>
                        <span className="mt-0.5 block truncate text-[13.5px] font-medium leading-snug" style={{ color: C.muted }}>{sub}</span>
                    </span>
                    <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200 motion-reduce:transition-none" style={{ color: C.muted, transform: open ? "rotate(180deg)" : "none" }} />
                </button>

                {open && (
                    <div id={`${uid}-panel`} role="region" aria-labelledby={`${uid}-btn`} className="pqa-in border-t" style={{ borderColor: C.hair }}>
                        {!owner && (
                            <div className="border-b p-4" style={{ borderColor: C.hair }}>
                                <Composer
                                    max={Q_MAX} onSend={ask} label="Send question"
                                    starters={STARTERS} ariaLabel="Your question for the seller"
                                    placeholder={`Ask ${sellerName || "the seller"} about price, specs, stock or delivery…`}
                                />
                            </div>
                        )}

                        {loading ? (
                            <SkeletonRows />
                        ) : error && view.length === 0 ? (
                            <div className="px-4 py-6 text-center">
                                <p className="text-[14.5px] font-semibold" style={{ color: C.muted }}>{error}</p>
                                <button type="button" onClick={load} className={`mt-1.5 rounded text-[14.5px] font-bold hover:underline ${FOCUS}`} style={{ color: C.teal }}>Try again</button>
                            </div>
                        ) : view.length === 0 ? (
                            <p className="px-4 py-6 text-center text-[14.5px] font-semibold leading-snug" style={{ color: C.muted }}>
                                {owner ? "No questions on this listing yet." : "Nobody has asked yet. Your question will help other buyers too."}
                            </p>
                        ) : (
                            <>
                                <div className="divide-y divide-[rgba(11,17,22,0.07)]">
                                    {list.map((q) => (
                                        <QaThread key={q.id} q={q} mode={owner ? "owner" : "viewer"} onReply={reply} onHide={hide} onNeedLogin={needLogin} highlight={focusId === q.id} />
                                    ))}
                                </div>
                                {hiddenCount > 0 && (
                                    <button
                                        type="button" onClick={() => setVisible((v) => v + PAGE)}
                                        className="w-full rounded-b-[11px] border-t px-4 py-3.5 text-[14.5px] font-bold transition-colors hover:bg-[#F6F9FA] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#006F83]"
                                        style={{ borderColor: C.hair, color: C.teal }}
                                    >
                                        Show {Math.min(hiddenCount, PAGE)} more {Math.min(hiddenCount, PAGE) === 1 ? "question" : "questions"}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export default memo(ProductQA);
