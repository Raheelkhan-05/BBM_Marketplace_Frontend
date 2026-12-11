// src/utils/salesListsApi.js
// Lists are company-level. Salespeople read them and tag their own enquiries (/sales/lists);
// admins create and change them (/sales-monitor/lists).
import * as api from "./api.js";
const API_BASE = api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api";

async function request(prefix, path, { token, method = "GET", body, params, signal } = {}) {
    const qs = params
        ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== null).map(([k, v]) => [k, String(v)])).toString()
        : "";
    try {
        const res = await fetch(`${API_BASE}${prefix}${path}${qs ? `?${qs}` : ""}`, {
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
const sales = (path, o) => request("/sales/lists", path, o);
const admin = (path, o) => request("/sales-monitor/lists", path, o);

// ---- salesperson: read the company's lists, tag my own enquiries ----
export const fetchLists = (token, signal) => sales("", { token, signal });
export const applyLists = (token, { enquiryIds, add = [], remove = [] }) => sales("/apply", { token, method: "POST", body: { enquiryIds, add, remove } });

// ---- admin / owner: manage the company's lists ----
export const fetchAdminLists = (token, actorId, signal) => admin("", { token, params: { actorId }, signal });
export const createListApi = (token, body) => admin("", { token, method: "POST", body });
export const patchListApi = (token, id, body) => admin(`/${id}`, { token, method: "PATCH", body });
export const deleteListApi = (token, id) => admin(`/${id}`, { token, method: "DELETE" });
export const createGroupApi = (token, body) => admin("/groups", { token, method: "POST", body });
export const patchGroupApi = (token, id, body) => admin(`/groups/${id}`, { token, method: "PATCH", body });
export const deleteGroupApi = (token, id) => admin(`/groups/${id}`, { token, method: "DELETE" });
export const fetchAdminListHistory = (token, params) => admin("/history", { token, params });