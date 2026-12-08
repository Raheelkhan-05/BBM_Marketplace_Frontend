// utils/extChannelsApi.js — seller client for the owned-channel helpers. Never throws.
import { API_BASE } from "./api.js";

async function call(token, method, path, { body, signal } = {}) {
    try {
        const headers = { Authorization: `Bearer ${token}` };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const res = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
        let json = null;
        try { json = await res.json(); } catch { /* non-JSON */ }
        return json ? { status: res.status, ...json } : { success: false, status: res.status, message: "Unexpected server response." };
    } catch (e) {
        if (e?.name === "AbortError") return { aborted: true, success: false };
        return { success: false, message: "Network error. Please check your connection." };
    }
}
const enc = (a) => encodeURIComponent((a || []).join("|"));

export const fetchAudience = (token, signal) => call(token, "GET", "/ext/channels/audience", { signal });
export const fetchReach = (token, cities, categories, signal) => call(token, "GET", `/ext/channels/reach?cities=${enc(cities)}&categories=${enc(categories)}`, { signal });
export const fetchIssues = (token, signal) => call(token, "GET", "/ext/channels/issues", { signal });
export const uploadContactList = (token, body) => call(token, "POST", "/ext/channels/lists", { body });