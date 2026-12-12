// src/utils/tasksApi.js
import * as api from "./api.js";
const API_BASE = api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api";

async function call(path, { token, method = "GET", body, params, signal } = {}) {
    const qs = params
        ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== null).map(([k, v]) => [k, String(v)])).toString()
        : "";
    try {
        const res = await fetch(`${API_BASE}/tasks${path}${qs ? `?${qs}` : ""}`, {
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

export const fetchTaskMeta = (token) => call("/meta", { token });
export const fetchTasks = (token, params = {}, signal) => call("", { token, params, signal });
export const fetchTaskUnread = (token) => call("/unread-count", { token });
export const createTask = (token, body) => call("", { token, method: "POST", body });
export const fetchTask = (token, id, params = {}) => call(`/${id}`, { token, params });
export const patchTask = (token, id, body) => call(`/${id}`, { token, method: "PATCH", body });
// action: accept | submit | complete | send_back | reopen | review (+ date)
export const taskAction = (token, id, body) => call(`/${id}/action`, { token, method: "POST", body });
export const addTaskPerson = (token, id, userId) => call(`/${id}/participants`, { token, method: "POST", body: { userId } });
export const removeTaskPerson = (token, id, userId) => call(`/${id}/participants/${userId}`, { token, method: "DELETE" });
export const postTaskEntry = (token, id, body) => call(`/${id}/entries`, { token, method: "POST", body });
export const markTaskRead = (token, id) => call(`/${id}/read`, { token, method: "POST", body: {} });

// kind: "types" | "statuses"
export const createCatalog = (token, kind, body) => call(`/${kind}`, { token, method: "POST", body });
export const patchCatalog = (token, kind, id, body) => call(`/${kind}/${id}`, { token, method: "PATCH", body });
export const deleteCatalog = (token, kind, id) => call(`/${kind}/${id}`, { token, method: "DELETE" });

export async function uploadTaskFile(token, id, file) {
    const s = await call(id ? `/${id}/attachments/sign` : "/attachments/sign", { token, method: "POST", body: { name: file.name, type: file.type, size: file.size } });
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