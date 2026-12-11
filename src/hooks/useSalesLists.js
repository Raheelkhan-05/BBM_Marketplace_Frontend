// src/hooks/useSalesLists.js
// The company's lists + groups. Opens instantly from memory, refreshes quietly, and follows live changes
// (socket "salesLists:changed": an admin edited the lists, or this person tagged from another tab/device).
//   useSalesLists(token)                         salesperson: read only, counts = my enquiries
//   useSalesLists(token, { admin: true, actorId }) admin: can create / edit / delete, counts = company (or one employee)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSocket } from "../context/SocketContext.jsx";
import {
    fetchLists, fetchAdminLists, createListApi, patchListApi, deleteListApi, createGroupApi, patchGroupApi, deleteGroupApi,
} from "../utils/salesListsApi.js";

const store = new Map();                                // per signed-in user + view
const EMPTY = { groups: [], lists: [] };
const NOT_ADMIN = { success: false, message: "Only your company admin can change lists." };

// What the tags of one enquiry become: removals first, then each added list replaces its group's other list.
export function nextTags(current, add, remove, get) {
    let ids = (current || []).filter((id) => !remove.includes(id));
    for (const a of add) {
        const g = get(a)?.groupId || null;
        if (g) ids = ids.filter((id) => (get(id)?.groupId || null) !== g);
        if (!ids.includes(a)) ids.push(a);
    }
    return ids;
}
export function countDeltas(before, after) {
    const d = {};
    for (const id of after) if (!before.includes(id)) d[id] = (d[id] || 0) + 1;
    for (const id of before) if (!after.includes(id)) d[id] = (d[id] || 0) - 1;
    return d;
}

export default function useSalesLists(token, { admin = false, actorId = "", onRemoteChange } = {}) {
    const { socket } = useSocket() || {};
    const key = `${String(token || "").slice(-16)}|${admin ? `a:${actorId}` : "s"}`;
    const [data, setData] = useState(() => store.get(key) || EMPTY);
    const [ready, setReady] = useState(() => store.has(key));
    const dataRef = useRef(data);
    const seq = useRef(0);
    const remoteRef = useRef(onRemoteChange); remoteRef.current = onRemoteChange;

    const commit = useCallback((next) => { dataRef.current = next; store.set(key, next); setData(next); }, [key]);

    // switching view (e.g. the admin picks another employee) shows that view's cached copy at once
    useEffect(() => {
        const seed = store.get(key);
        dataRef.current = seed || EMPTY; setData(seed || EMPTY); setReady(!!seed);
    }, [key]);

    const refresh = useCallback(async () => {
        if (!token) return;
        const my = ++seq.current;
        const res = admin ? await fetchAdminLists(token, actorId) : await fetchLists(token);
        if (my !== seq.current || !res.success) return;
        commit({ groups: res.groups || [], lists: res.lists || [] });
        setReady(true);
    }, [token, admin, actorId, commit]);

    useEffect(() => { refresh(); }, [refresh]);

    useEffect(() => {
        if (!socket || !token) return undefined;
        let t;
        const on = (p) => { clearTimeout(t); t = setTimeout(() => { refresh(); remoteRef.current?.(p); }, 300); };
        const events = admin ? ["salesLists:changed", "sales:monitor"] : ["salesLists:changed"];
        events.forEach((e) => socket.on(e, on));
        return () => { clearTimeout(t); events.forEach((e) => socket.off(e, on)); };
    }, [socket, token, admin, refresh]);

    const get = useCallback((id) => dataRef.current.lists.find((l) => l.id === id), []);
    const byId = useMemo(() => new Map(data.lists.map((l) => [l.id, l])), [data.lists]);

    const bump = useCallback((deltas) => {
        const cur = dataRef.current;
        commit({ ...cur, lists: cur.lists.map((l) => (deltas[l.id] ? { ...l, count: Math.max(0, (l.count || 0) + deltas[l.id]) } : l)) });
    }, [commit]);

    /* ---------------- admin only ---------------- */
    const createList = useCallback(async (input) => {
        if (!admin) return NOT_ADMIN;
        const res = await createListApi(token, input);
        if (res.success) {
            const cur = dataRef.current;
            if (!cur.lists.some((l) => l.id === res.list.id)) commit({ ...cur, lists: [...cur.lists, res.list] });
        }
        return res;
    }, [admin, token, commit]);

    const updateList = useCallback(async (id, patch) => {
        if (!admin) return NOT_ADMIN;
        const cur = dataRef.current;
        commit({ ...cur, lists: cur.lists.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
        const res = await patchListApi(token, id, patch);
        if (!res.success) { await refresh(); return res; }
        // keep the count of this view (the server returns the company count)
        commit({ ...dataRef.current, lists: dataRef.current.lists.map((l) => (l.id === id ? { ...res.list, count: l.count } : l)) });
        return res;
    }, [admin, token, commit, refresh]);

    const removeList = useCallback(async (id) => {
        if (!admin) return NOT_ADMIN;
        const cur = dataRef.current;
        commit({ ...cur, lists: cur.lists.filter((l) => l.id !== id) });
        const res = await deleteListApi(token, id);
        if (!res.success) await refresh();
        return res;
    }, [admin, token, commit, refresh]);

    const createGroup = useCallback(async (input) => {
        if (!admin) return NOT_ADMIN;
        const res = await createGroupApi(token, input);
        if (res.success) {
            const cur = dataRef.current;
            if (!cur.groups.some((g) => g.id === res.group.id)) commit({ ...cur, groups: [...cur.groups, res.group] });
        }
        return res;
    }, [admin, token, commit]);

    const updateGroup = useCallback(async (id, patch) => {
        if (!admin) return NOT_ADMIN;
        const cur = dataRef.current;
        commit({ ...cur, groups: cur.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
        const res = await patchGroupApi(token, id, patch);
        if (!res.success) { await refresh(); return res; }
        commit({ ...dataRef.current, groups: dataRef.current.groups.map((g) => (g.id === id ? res.group : g)) });
        return res;
    }, [admin, token, commit, refresh]);

    const removeGroup = useCallback(async (id) => {
        if (!admin) return NOT_ADMIN;
        const cur = dataRef.current;
        commit({ groups: cur.groups.filter((g) => g.id !== id), lists: cur.lists.map((l) => (l.groupId === id ? { ...l, groupId: null } : l)) });
        const res = await deleteGroupApi(token, id);
        if (!res.success) await refresh();
        return res;
    }, [admin, token, commit, refresh]);

    return {
        groups: data.groups, lists: data.lists, ready, byId, get, refresh, bump, canEdit: admin,
        createList, updateList, removeList, createGroup, updateGroup, removeGroup,
    };
}