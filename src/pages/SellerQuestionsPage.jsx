// src/pages/SellerQuestionsPage.jsx: every buyer question on the seller's listings, newest activity first.
//
// Each question sits in one card: a product strip on top (so the seller always knows which listing it is
// about) and the conversation below. The page header and tabs keep the seller console's own classes
// (v / sh / h2 / sub2 / fl / chs / bt) so this screen matches the rest of the console.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Package, ExternalLink, Loader2, Inbox, CheckCheck, EyeOff } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocket } from "../context/SocketContext.jsx";
import { useGrowSeller } from "../context/GrowSellerContext.js";
import { QaThread } from "../components/qa/ProductQA.jsx";
import * as qa from "../utils/productQaApi.js";
import { resizedImageUrl } from "../utils/imageUrl.js";

const TABS = [["pending", "Needs reply"], ["all", "All"], ["hidden", "Hidden"]];
const INK = "#0B1116", MUTED = "#667077", TEAL = "#006F83", AMBER = "#B45309";
const hair = "rgba(11,17,22,0.09)";

const EMPTY = {
    pending: { icon: CheckCheck, title: "Nothing needs a reply", text: "Nothing is waiting for a reply. New questions will appear here and reach you on WhatsApp." },
    hidden: { icon: EyeOff, title: "No hidden questions", text: "Questions you hide quietly are kept here. The buyer can still see their own." },
    all: { icon: Inbox, title: "No questions yet", text: "Buyers can ask about price, specs and delivery on any of your live listings. You'll be alerted here and on WhatsApp." },
};

function Thumb({ src }) {
    const [bad, setBad] = useState(false);
    return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white" style={{ borderColor: hair }}>
            {src && !bad
                ? <img src={resizedImageUrl(src, { width: 128 })} alt="" loading="lazy" onError={() => setBad(true)} className="h-full w-full object-contain" />
                : <Package className="h-5 w-5" style={{ color: MUTED }} />}
        </span>
    );
}

function CardSkeleton() {
    return (
        <div aria-hidden className="rounded-2xl border bg-white" style={{ borderColor: hair }}>
            <div className="flex items-center gap-3 border-b px-3.5 py-3" style={{ borderColor: hair }}>
                <span className="h-11 w-11 animate-pulse rounded-lg" style={{ background: "rgba(11,17,22,0.05)" }} />
                <div className="flex-1 space-y-2">
                    <span className="block h-3.5 w-1/2 animate-pulse rounded" style={{ background: "rgba(11,17,22,0.05)" }} />
                    <span className="block h-3 w-1/4 animate-pulse rounded" style={{ background: "rgba(11,17,22,0.05)" }} />
                </div>
            </div>
            <div className="flex gap-2.5 px-3.5 py-3.5">
                <span className="h-7 w-7 animate-pulse rounded-full" style={{ background: "rgba(11,17,22,0.05)" }} />
                <div className="flex-1 space-y-2 pt-1">
                    <span className="block h-3 w-28 animate-pulse rounded" style={{ background: "rgba(11,17,22,0.05)" }} />
                    <span className="block h-3.5 w-4/5 animate-pulse rounded" style={{ background: "rgba(11,17,22,0.05)" }} />
                </div>
            </div>
        </div>
    );
}

export default function SellerQuestionsPage() {
    const { token } = useAuth();
    const { socket } = useSocket() || {};
    const { say } = useGrowSeller();
    const [sp] = useSearchParams();
    const openId = sp.get("open");

    const [status, setStatus] = useState("pending");
    const [items, setItems] = useState(null);
    const [pending, setPending] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState(null);
    const statusRef = useRef(status);
    statusRef.current = status;

    const load = useCallback(async (st) => {
        const res = await qa.fetchInbox(token, { status: st, offset: 0 });
        if (st !== statusRef.current) return;
        if (!res?.success) { setError(res?.message || "Couldn't load questions."); return; }
        setError(null); setItems(res.items || []); setPending(res.pending || 0); setHasMore(!!res.hasMore);
    }, [token]);

    useEffect(() => { setItems(null); setError(null); load(status); }, [status, load]);

    useEffect(() => {
        if (!socket) return undefined;
        const on = () => load(statusRef.current);
        socket.on("productQa:changed", on);
        return () => socket.off("productQa:changed", on);
    }, [socket, load]);

    const more = async () => {
        setLoadingMore(true);
        const res = await qa.fetchInbox(token, { status, offset: items.length });
        setLoadingMore(false);
        if (res?.success) { setItems((prev) => [...prev, ...(res.items || [])]); setHasMore(!!res.hasMore); }
    };

    const reply = async (id, text) => {
        const r = await qa.replyQuestion(token, id, text);
        if (!r?.success) { say(r?.message || "Couldn't send your reply."); return false; }
        say("Reply sent");
        await load(status);
        return true;
    };
    const hide = async (id, payload) => {
        const r = await qa.hideQuestion(token, id, payload);
        if (!r?.success) { say(r?.message || "Couldn't update."); return; }
        say(payload.hidden === false ? "Question is visible again" : payload.mute ? "Hidden and muted" : "Hidden quietly");
        await load(status);
    };

    const empty = EMPTY[status] || EMPTY.all;
    const EmptyIcon = empty.icon;

    return (
        <div className="v">
            <div className="sh" style={{ marginTop: 22 }}>
                <div>
                    <h2 className="h2">Buyer questions</h2>
                    <p className="sub2">{pending > 0 ? `${pending} waiting for your reply` : "You're all caught up"}</p>
                </div>
            </div>

            <div className="fl">
                <div className="chs" role="group" aria-label="Filter questions">
                    {TABS.map(([k, l]) => (
                        <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}>
                            {l}{k === "pending" && pending > 0 ? <em>{pending}</em> : null}
                        </button>
                    ))}
                </div>
            </div>

            <div className="mt-3 max-w-[820px] space-y-3" aria-live="polite">
                {items === null && !error && [0, 1, 2].map((i) => <CardSkeleton key={i} />)}

                {error && (
                    <div className="py-10 text-center">
                        <p className="text-sm font-semibold" style={{ color: MUTED }}>{error}</p>
                        <button type="button" className="bt sm mt-2" onClick={() => load(status)}>Try again</button>
                    </div>
                )}

                {items && items.length === 0 && (
                    <div className="flex flex-col items-center px-4 py-14 text-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full" style={{ background: "rgba(11,17,22,0.05)" }}>
                            <EmptyIcon className="h-5 w-5" style={{ color: MUTED }} strokeWidth={2} />
                        </span>
                        <p className="mt-3 text-[14.5px] font-extrabold" style={{ color: INK }}>{empty.title}</p>
                        <p className="mt-1 max-w-[300px] text-[12.5px] font-medium leading-snug" style={{ color: MUTED }}>{empty.text}</p>
                    </div>
                )}

                {items?.map((q) => {
                    const needsReply = !q.hidden && q.awaitingSeller;
                    return (
                        <section
                            key={q.id}
                            className="rounded-2xl border bg-white"
                            style={{ borderColor: hair, boxShadow: needsReply ? `inset 3px 0 0 ${AMBER}` : undefined }}
                        >
                            <div className="flex items-center gap-3 rounded-t-2xl border-b px-3.5 py-3" style={{ borderColor: hair, background: "#F8FAFA" }}>
                                <Thumb src={q.product?.image} />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[13.5px] font-extrabold leading-tight" style={{ color: INK }}>{q.product?.name}</p>
                                    {q.product?.brand && <p className="mt-0.5 truncate text-[12px] font-semibold" style={{ color: TEAL }}>{q.product.brand}</p>}
                                </div>
                                <Link
                                    to={`/brand-item/${q.brandItemId}/sellers?qa=${q.submissionId}`}
                                    aria-label={`View listing for ${q.product?.name || "this product"}`}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border bg-white px-2.5 text-[12px] font-bold transition-colors hover:bg-[#F1F5F6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006F83]"
                                    style={{ borderColor: hair, color: INK }}
                                >
                                    <span className="hidden sm:inline">View listing</span>
                                    <ExternalLink className="h-3.5 w-3.5" style={{ color: MUTED }} />
                                </Link>
                            </div>
                            <QaThread q={q} mode="owner" onReply={reply} onHide={hide} highlight={openId === q.id} />
                        </section>
                    );
                })}

                {hasMore && (
                    <div className="py-2 text-center">
                        <button type="button" className="bt sm" disabled={loadingMore} onClick={more}>
                            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : "Show more"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}