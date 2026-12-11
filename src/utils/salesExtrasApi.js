// List with the heat + city + list filters, heat update, past-enquiry history, and an entry post that always carries replyTo / duration.
import * as api from "./api.js";
const API_BASE = api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api";

async function call(path, { token, method = "GET", body, params, signal } = {}) {
    const qs = params
        ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== null).map(([k, v]) => [k, String(v)])).toString()
        : "";
    try {
        const res = await fetch(`${API_BASE}/sales${path}${qs ? `?${qs}` : ""}`, {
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

// cities: "Surat|Rajkot|__none" ("|" separated city names, "__none" = enquiries without a city)
// lists:  "id1,id2" (any of these lists)
export const fetchThreadList = (token, { q, status, heat, cities, lists, limit, offset, signal } = {}) =>
    call("/threads", { token, signal, params: { q, status, heat, cities, lists, limit, offset } });
// { success, cities: [{ name, count }], none: number }
export const fetchThreadCities = (token, signal) => call("/threads/cities", { token, signal });
// Past enquiries of one customer (by GST number, else by name). { success, items, total, hasMore }
export const fetchEnquiryHistory = (token, { gstin, name, limit, signal } = {}) =>
    call("/threads/history", { token, signal, params: { gstin, name, limit } });
export const setThreadHeat = (token, id, heat) => call(`/threads/${id}/heat`, { token, method: "PATCH", body: { heat } });
export const postThreadEntry = (token, id, payload) => call(`/threads/${id}/entries`, { token, method: "POST", body: payload });