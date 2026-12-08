// utils/extApi.js — seller client for /api/ext. Resolves to the server's JSON; never throws.
import { API_BASE } from "./api.js";

async function call(token, method, path, { body, form, signal } = {}) {
    try {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        let payload;
        if (form) payload = form; // the browser sets the multipart boundary itself
        else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
        const res = await fetch(`${API_BASE}${path}`, { method, headers, body: payload, signal });
        let json = null;
        try { json = await res.json(); } catch { /* non-JSON error body */ }
        if (!json) return { success: false, status: res.status, message: "Unexpected server response." };
        return { status: res.status, ...json };
    } catch (e) {
        if (e?.name === "AbortError") return { aborted: true, success: false };
        return { success: false, message: "Network error. Please check your connection." };
    }
}

export const fetchExtCatalog = (token, signal) => call(token, "GET", "/ext/services", { signal });

export function fetchExtQuote(token, optionId, qty, signal) {
    const qs = `optionId=${encodeURIComponent(optionId)}&qty=${encodeURIComponent(qty)}`;
    return call(token, "GET", `/ext/quote?${qs}`, { signal });
}

// files: File[] (max 5, 2 MB each) -> { urls: [...] }
export function uploadExtImages(token, files) {
    const form = new FormData();
    for (const f of files) form.append("files", f);
    return call(token, "POST", "/ext/uploads", { form });
}

export const postExtOrder = (token, body) => call(token, "POST", "/ext/orders", { body });
export const fetchExtOrders = (token, signal) => call(token, "GET", "/ext/orders", { signal });
export const fetchExtOrder = (token, id, signal) => call(token, "GET", `/ext/orders/${encodeURIComponent(id)}`, { signal });
export const extApprove = (token, id) => call(token, "POST", `/ext/orders/${encodeURIComponent(id)}/approve`, { body: {} });
export const extRequestChanges = (token, id, note) => call(token, "POST", `/ext/orders/${encodeURIComponent(id)}/request-changes`, { body: { note } });
export const extCancelOrder = (token, id, reason) => call(token, "POST", `/ext/orders/${encodeURIComponent(id)}/cancel`, { body: { reason } });
export const extMessage = (token, id, text) => call(token, "POST", `/ext/orders/${encodeURIComponent(id)}/message`, { body: { text } });