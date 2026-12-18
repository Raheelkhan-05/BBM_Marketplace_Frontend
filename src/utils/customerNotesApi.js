// src/utils/customerNotesApi.js
// scope "sales"  -> /api/sales/customers/:id/notes   (salesperson the customer is assigned to)
// scope "seller" -> /api/seller/customers/:id/notes  (team admin, Grow > Customers)
import * as api from "./api.js";
const API_BASE = api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api";
const root = (scope, id) => `${scope === "seller" ? "/seller/customers" : "/sales/customers"}/${id}/notes`;

async function call(path, { token, method = "GET", body, params, signal } = {}) {
    const qs = params
        ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== null).map(([k, v]) => [k, String(v)])).toString()
        : "";
    try {
        const res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ""}`, {
            method, signal,
            headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        let data = {};
        try { data = await res.json(); } catch { /* non-JSON */ }
        return { ...data, status: res.status, success: res.ok && data?.success !== false };
    } catch (e) {
        if (e?.name === "AbortError") throw e;
        return { success: false, status: 0, message: "Network error. Check your connection." };
    }
}

// newest page, or the page just older than { before, beforeId }
export const fetchNotes = (scope, token, id, { limit, before, beforeId, signal } = {}) =>
    call(root(scope, id), { token, signal, params: { limit, before, beforeId } });
export const createNote = (scope, token, id, payload) => call(root(scope, id), { token, method: "POST", body: payload });
export const deleteNote = (scope, token, id, noteId) => call(`${root(scope, id)}/${noteId}`, { token, method: "DELETE" });

// Signed upload straight to private storage. Resolves { success, attachment }.
export async function uploadNoteFile(scope, token, id, file) {
    const s = await call(`${root(scope, id)}/attachments/sign`, { token, method: "POST", body: { name: file.name, type: file.type, size: file.size } });
    if (!s.success) return s;
    const fd = new FormData();
    fd.append("cacheControl", "3600");
    fd.append("", file);
    try {
        const r = await fetch(s.uploadUrl, { method: "PUT", body: fd });
        if (!r.ok) return { success: false, message: "Upload failed. Please try again." };
    } catch {
        return { success: false, message: "Network error while uploading." };
    }
    return { success: true, attachment: { path: s.path, name: file.name, type: file.type || "", size: file.size } };
}