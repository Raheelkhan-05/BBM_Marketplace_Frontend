// utils/promoClient.js — buyer side of promotional notifications. Never throws.
import { API_BASE } from "./api.js";

const ASK_KEY = "bbm_push_asked_v1", INT_KEY = "bbm_interests_v1", SYNC_KEY = "bbm_promo_sync_v1";
const DAY = 86400000;

async function call(token, method, path, body) {
    try {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const res = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        let json = null;
        try { json = await res.json(); } catch { /* non-JSON */ }
        return json ? { status: res.status, ...json } : { success: false, status: res.status };
    } catch { return { success: false }; }
}
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export const pushSupported = () =>
    typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export const pushPermission = () => (pushSupported() ? Notification.permission : "unsupported");
const platform = () => { const ua = navigator.userAgent || ""; return /iPad|iPhone|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "desktop"; };
function keyBytes(b64) {
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function registerWorker() {
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    return reg;
}
async function saveSubscription(token, sub) {
    return call(token, "POST", "/promo/push/subscribe", { subscription: sub.toJSON(), platform: platform() });
}

// Asks the browser for permission (only call this from a tap), subscribes, and tells the server.
export async function enablePush(token) {
    if (!pushSupported()) return { ok: false, reason: "unsupported" };
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, reason: perm };
    try {
        const reg = await registerWorker();
        const k = await call(token, "GET", "/promo/push/key");
        if (!k.success) return { ok: false, reason: "server" };
        const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOptions: undefined, userVisibleOnly: true, applicationServerKey: keyBytes(k.key) }));
        const r = await saveSubscription(token, sub);
        return r.success ? { ok: true } : { ok: false, reason: "server" };
    } catch { return { ok: false, reason: "error" }; }
}
export async function disablePush(token) {
    try {
        if (pushSupported()) {
            const reg = await navigator.serviceWorker.getRegistration("/sw.js");
            const sub = await reg?.pushManager.getSubscription();
            if (sub) { await call(token, "POST", "/promo/push/unsubscribe", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
        }
    } catch { /* ignore */ }
    return call(token, "PUT", "/promo/prefs", { push: false });
}
// Keeps an existing subscription tied to the logged-in buyer (same browser, new login).
export async function refreshPush(token) {
    if (!pushSupported() || Notification.permission !== "granted") return;
    try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const sub = await reg?.pushManager.getSubscription();
        if (sub) await saveSubscription(token, sub);
    } catch { /* ignore */ }
}

/* ---- what the buyer is interested in (used only to target offers) ---- */
export function noteInterest(name) {
    const n = String(name || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 60);
    if (!n) return;
    const list = (lsGet(INT_KEY) || []).filter((x) => x.n !== n);
    list.unshift({ n, t: Date.now() });
    lsSet(INT_KEY, list.slice(0, 8));
}
export async function syncPromoProfile(token, { city, state } = {}) {
    if (!token) return;
    const categories = (lsGet(INT_KEY) || []).map((x) => x.n);
    const hash = JSON.stringify([city || "", state || "", categories]);
    const last = lsGet(SYNC_KEY);
    if (last && last.hash === hash && Date.now() - last.t < 12 * 3600000) return;
    const r = await call(token, "PUT", "/promo/profile", { city, state, categories });
    if (r.success) lsSet(SYNC_KEY, { hash, t: Date.now() });
}

/* ---- when to ask ---- */
export function shouldAskPush() {
    if (!pushSupported() || Notification.permission !== "default") return false;
    const t = lsGet(ASK_KEY);
    return !t || Date.now() - t > 14 * DAY;
}
export const markAsked = () => lsSet(ASK_KEY, Date.now());

export const getPrefs = (token) => call(token, "GET", "/promo/prefs");
export const setPrefs = (token, prefs) => call(token, "PUT", "/promo/prefs", prefs);