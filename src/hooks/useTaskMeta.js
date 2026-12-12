// src/hooks/useTaskMeta.js
// Types, statuses, company people and "me". Cached per login, refreshed live ("tasks:meta").
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSocket } from "../context/SocketContext.jsx";
import { fetchTaskMeta } from "../utils/tasksApi.js";

const store = new Map();

export default function useTaskMeta(token) {
    const { socket } = useSocket() || {};
    const key = String(token || "").slice(-16);
    const [meta, setMeta] = useState(() => store.get(key) || null);

    const refresh = useCallback(async () => {
        if (!token) return;
        const r = await fetchTaskMeta(token);
        if (!r.success) return;
        const n = { me: r.me, people: r.people || [], types: r.types || [], statuses: r.statuses || [] };
        store.set(key, n); setMeta(n);
    }, [token, key]);

    useEffect(() => { refresh(); }, [refresh]);

    useEffect(() => {
        if (!socket) return undefined;
        let t;
        const on = () => { clearTimeout(t); t = setTimeout(refresh, 300); };
        socket.on("tasks:meta", on);
        return () => { clearTimeout(t); socket.off("tasks:meta", on); };
    }, [socket, refresh]);

    const typeById = useMemo(() => new Map((meta?.types || []).map((x) => [x.id, x])), [meta]);
    const statusById = useMemo(() => new Map((meta?.statuses || []).map((x) => [x.id, x])), [meta]);

    return {
        ready: !!meta, me: meta?.me || null, people: meta?.people || [],
        types: meta?.types || [], statuses: meta?.statuses || [], typeById, statusById, refresh,
    };
}