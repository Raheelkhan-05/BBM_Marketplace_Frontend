// src/utils/orderBookApi.js: Order Book (salesperson side + company team side)
import * as api from "./api.js";
const API_BASE = api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api";

async function call(path, { token, method = "GET", body, signal, params } = {}) {
    const qs = params
        ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== null).map(([k, v]) => [k, String(v)])).toString()
        : "";
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    try {
        const res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ""}`, {
            method, signal,
            headers: { ...(body && !isForm ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
        });
        let data = {};
        try { data = await res.json(); } catch { /* non-JSON */ }
        return { ...data, status: res.status, success: res.ok && data?.success !== false };
    } catch (e) {
        if (e?.name === "AbortError") throw e;
        return { success: false, status: 0, message: "Network error. Check your connection." };
    }
}

const reads = (base) => ({
    // from / to: YYYY-MM-DD (a single date is from = to). salesperson: user id (team side only). Empty values are dropped.
    list: (token, { q, status, from, to, salesperson, limit, offset, signal } = {}) =>
        call(base, { token, signal, params: { q, status, from, to, salesperson, limit, offset } }),
    get: (token, id, signal) => call(`${base}/${id}`, { token, signal }),
});

// Salesperson: only their own orders.
export const salesOrderBook = {
    ...reads("/sales/order-book"),
    create: (token, payload) => call("/sales/order-book", { token, method: "POST", body: payload }),
    // Full buyer address (+ company name) for a GST number.
    gstAddress: (token, gstin) => call("/sales/gst-address", { token, method: "POST", body: { gstin } }),
};

// Company team (admin + members): every order of the company.
const T = "/seller/order-book";
export const teamOrderBook = {
    ...reads(T),
    counts: (token) => call(`${T}/counts`, { token }),
    // The people shown in the Salesperson filter.
    salespeople: (token) => call(`${T}/salespeople`, { token }),
    process: (token, id) => call(`${T}/${id}/process`, { token, method: "POST", body: {} }),
    ship: (token, id, formData) => call(`${T}/${id}/ship`, { token, method: "POST", body: formData }),
    complete: (token, id) => call(`${T}/${id}/complete`, { token, method: "POST", body: {} }),
    cancel: (token, id, reason) => call(`${T}/${id}/cancel`, { token, method: "POST", body: { reason: reason || "" } }),
    dispatchers: {
        list: (token) => call(`${T}/dispatchers`, { token }),
        add: (token, payload) => call(`${T}/dispatchers`, { token, method: "POST", body: payload }),
        update: (token, id, payload) => call(`${T}/dispatchers/${id}`, { token, method: "PATCH", body: payload }),
        remove: (token, id) => call(`${T}/dispatchers/${id}`, { token, method: "DELETE" }),
    },
};