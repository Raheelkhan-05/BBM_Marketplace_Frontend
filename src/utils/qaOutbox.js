// src/utils/qaOutbox.js
// Sends questions and replies IN THE BACKGROUND so the screen never waits on the network.
//
//  - enqueue() returns at once. The message is shown immediately (see mergeThreads) and delivered afterwards.
//  - Delivery is retried until it works: network errors and server errors back off 1s, 2s, 4s ... up to 60s, and
//    retry immediately when the connection comes back or the tab becomes visible again.
//  - Queued messages are saved in localStorage, so closing the tab or reloading does not lose them.
//  - Every message carries a clientId. If a retry reaches the server twice (the first answer was lost on the way
//    back) the server returns the original, so nothing is ever posted twice.
//  - Messages go out strictly in order, so a follow-up never overtakes the question it belongs to.
//  - Only a real refusal (validation, a daily limit, a revoked permission) is shown to the person, inline, with
//    "Try again" and "Discard". Nothing else ever surfaces as an error.
import { useSyncExternalStore } from "react";
import { API_BASE } from "./api.js";

const KEY = "bbm_qa_outbox_v1";
const BACKOFF = [1000, 2000, 4000, 8000, 15000, 30000, 60000];
const MAX_SERVER_ERRORS = 8;      // repeated 5xx: stop and tell the person
const MAX_AUTH_ERRORS = 6;        // repeated 401: the login is gone
const STALL_AFTER_ATTEMPTS = 3;   // only then do we mention "not delivered yet" (still no spinner)
const DONE_TTL = 2 * 60 * 1000;
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

function read() {
    try {
        const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
        const arr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(arr)) return [];
        const now = Date.now();
        return arr
            .filter((i) => i && i.id && i.body && (i.status === "queued" || i.status === "failed") && now - Date.parse(i.createdAt) < STALE_MS)
            .map((i) => ({ ...i, nextAt: 0, stalled: false }));
    } catch { return []; }
}
function write() {
    try {
        const keep = items.filter((i) => i.status !== "done");
        if (keep.length) localStorage.setItem(KEY, JSON.stringify(keep)); else localStorage.removeItem(KEY);
    } catch { /* private mode or quota: the in-memory queue still works */ }
}
function subOf(t) {
    try {
        const part = String(t).split(".")[1];
        const j = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
        return j.sub || j.id || j.userId || null;
    } catch { return null; }
}

let items = read();
let token = null;
let uid = null;
let hadToken = false;
let running = false;
let timer = null;
const subs = new Set();
const sentSubs = new Set();

function emit() { items = items.slice(); write(); subs.forEach((f) => f()); }
function patch(id, changes) { items = items.map((i) => (i.id === id ? { ...i, ...changes } : i)); emit(); }
const find = (id) => items.find((i) => i.id === id);
const mine = (i) => !i.uid || !uid || i.uid === uid;

export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const getSnapshot = () => items;
const SERVER_SNAPSHOT = [];
export const useQaOutbox = () => useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
export const onSent = (f) => { sentSubs.add(f); return () => sentSubs.delete(f); };

function fail(id, message, extra = {}) { patch(id, { status: "failed", error: message, stalled: false, ...extra }); }

function later(id, why) {
    const item = find(id);
    if (!item) return;
    const attempts = item.attempts + 1;
    const serverErrors = item.serverErrors + (why === "server" ? 1 : 0);
    const authErrors = item.authErrors + (why === "auth" ? 1 : 0);
    if (serverErrors >= MAX_SERVER_ERRORS) return fail(id, "The server is having trouble right now. Please try again in a little while.");
    if (authErrors >= MAX_AUTH_ERRORS) return fail(id, "Please log in again to send this.");
    const delay = BACKOFF[Math.min(attempts - 1, BACKOFF.length - 1)] * (0.8 + Math.random() * 0.4);
    patch(id, { attempts, serverErrors, authErrors, nextAt: Date.now() + delay, stalled: attempts >= STALL_AFTER_ATTEMPTS });
}

async function attempt(id) {
    const item = find(id);
    if (!item) return;

    // A follow-up to something that was still queued: use the id the server gave it.
    let questionId = item.questionId;
    let parentId = item.parentId;
    if (item.kind === "reply") {
        if (!questionId && item.questionRef) {
            questionId = find(item.questionRef)?.serverId || null;
            if (!questionId) return fail(id, "The question this belongs to couldn't be sent.", { depFail: true });
        }
        if (!parentId && item.parentRef) {
            parentId = find(item.parentRef)?.serverId || null;
            if (!parentId) return fail(id, "The message you replied to couldn't be sent.", { depFail: true });
        }
    }

    const path = item.kind === "question" ? `/product-qa/listings/${item.submissionId}/questions` : `/product-qa/questions/${questionId}/replies`;
    const payload = { body: item.body, clientId: item.id, ...(parentId ? { parentId } : {}) };

    let res;
    try {
        res = await fetch(`${API_BASE}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify(payload),
            keepalive: true,
        });
    } catch { return later(id, "network"); }

    let json = null;
    try { json = await res.json(); } catch { /* empty or non-JSON body */ }

    if (res.ok && json?.success !== false) {
        patch(id, { status: "done", serverId: json?.item?.id || json?.replyId || null, doneAt: Date.now(), error: null, stalled: false });
        const done = find(id);
        sentSubs.forEach((f) => { try { f(done); } catch { /* listener bug must not stop the queue */ } });
        return;
    }
    if (res.status === 401) return later(id, "auth");
    if (res.status === 408 || res.status === 425 || res.status >= 500) return later(id, "server");
    return fail(id, json?.message || "This couldn't be sent.");
}

function prune() {
    const now = Date.now();
    const needed = new Set();
    items.forEach((i) => { if (i.status === "queued") { if (i.questionRef) needed.add(i.questionRef); if (i.parentRef) needed.add(i.parentRef); } });
    const next = items.filter((i) => !(i.status === "done" && now - i.doneAt > DONE_TTL && !needed.has(i.id)));
    if (next.length !== items.length) { items = next; emit(); }
}

async function pump() {
    if (running) return;
    running = true;
    try {
        while (token) {
            const next = items.find((i) => i.status === "queued" && mine(i));
            if (!next) break;
            const wait = next.nextAt - Date.now();
            if (wait > 0) { clearTimeout(timer); timer = setTimeout(() => { timer = null; pump(); }, wait); break; }
            await attempt(next.id);
        }
    } finally { running = false; }
    prune();
}

// force = try again now instead of waiting out the back-off (used when the connection returns).
function kick(force = false) {
    if (force && items.some((i) => i.status === "queued" && i.nextAt)) {
        items = items.map((i) => (i.status === "queued" ? { ...i, nextAt: 0 } : i));
        emit();
    }
    clearTimeout(timer); timer = null;
    pump();
}

/** Tell the queue who is logged in. Called by the Q&A components with the current auth token. */
export function setOutboxToken(t) {
    const next = t || null;
    if (next === token) return;
    token = next;
    if (next) {
        hadToken = true;
        uid = subOf(next);
        if (uid && items.some((i) => i.uid && i.uid !== uid)) { items = items.filter((i) => !i.uid || i.uid === uid); emit(); }
        kick(true);
    } else if (hadToken) {
        // Logged out: nothing queued under this login may ever be sent as someone else.
        hadToken = false; uid = null;
        if (items.length) { items = []; emit(); }
    }
}

/**
 * Queue a message. Returns immediately.
 *  question: { kind:"question", submissionId, body }
 *  reply:    { kind:"reply", role:"seller"|"buyer", submissionId, body, questionId | questionRef, parentId? | parentRef? }
 *  (…Ref = the id of a message that is itself still queued)
 */
export function enqueue(spec) {
    const item = {
        id: uuid(), status: "queued", attempts: 0, serverErrors: 0, authErrors: 0, nextAt: 0, stalled: false,
        error: null, serverId: null, createdAt: new Date().toISOString(), uid, ...spec,
    };
    items = [...items, item];
    emit();
    kick();
    return item;
}

export function retry(id) {
    items = items.map((i) => (i.id === id || (i.status === "failed" && i.depFail && (i.questionRef === id || i.parentRef === id))
        ? { ...i, status: "queued", attempts: 0, serverErrors: 0, authErrors: 0, nextAt: 0, error: null, depFail: false } : i));
    emit();
    kick();
}

export function discard(id) {
    const gone = new Set([id]);
    // Anything that depended on it goes too.
    let grew = true;
    while (grew) {
        grew = false;
        items.forEach((i) => { if (!gone.has(i.id) && (gone.has(i.questionRef) || gone.has(i.parentRef))) { gone.add(i.id); grew = true; } });
    }
    items = items.filter((i) => !gone.has(i.id));
    emit();
}

if (typeof window !== "undefined") {
    window.addEventListener("online", () => kick(true));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(true); });
}

/** Test helper: forget everything. */
export function __resetOutbox() {
    clearTimeout(timer); timer = null; items = []; token = null; uid = null; hadToken = false; running = false;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    subs.forEach((f) => f());
}

// ── Merge queued messages into what the server returned ───────────────────────────
// serverItems: threads from the API. pending: outbox items for this screen. Returns new thread objects with the
// queued messages in place, marked `pending: true` and carrying `outbox` (the queue item, for failure UI).
// A queued message disappears from here the moment the server's own copy (same clientId) arrives.
export function mergeThreads(serverItems, pending, { owner }) {
    const out = serverItems.map((q) => ({ ...q, replies: q.replies || [] }));
    const seen = new Set();
    out.forEach((q) => { if (q.clientId) seen.add(q.clientId); q.replies.forEach((r) => { if (r.clientId) seen.add(r.clientId); }); });

    const synthetic = pending
        .filter((p) => p.kind === "question" && !seen.has(p.id))
        .map((p) => ({
            id: p.id, clientId: p.id, pending: true, outbox: p, submissionId: p.submissionId, body: p.body, createdAt: p.createdAt,
            answered: false, awaitingSeller: true, commentable: false, mine: true, replies: [],
        }))
        .reverse();   // newest first, like the server list

    const all = [...synthetic, ...out];
    const byKey = new Map();
    all.forEach((q) => { byKey.set(q.id, q); if (q.clientId) byKey.set(q.clientId, q); });

    pending.filter((p) => p.kind === "reply" && !seen.has(p.id)).forEach((p) => {
        const thread = byKey.get(p.questionId) || byKey.get(p.questionRef);
        if (!thread) return;
        const seller = p.role === "seller";
        thread.replies = [...thread.replies, {
            id: p.id, clientId: p.id, role: p.role, body: p.body, createdAt: p.createdAt, parentId: p.parentId || p.parentRef || null,
            mine: true, isAsker: !owner && !seller && !!thread.mine, authorName: "You", pending: true, outbox: p,
        }];
        if (seller && p.status !== "failed") { thread.awaitingSeller = false; thread.answered = true; }
    });
    return all;
}