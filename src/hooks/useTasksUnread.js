// src/hooks/useTasksUnread.js: { threads, unread, mentions, pending, reviews } for the dot on the Tasks tab.
import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "../context/SocketContext.jsx";
import { fetchTaskUnread } from "../utils/tasksApi.js";

const EMPTY = { threads: 0, unread: 0, mentions: 0, pending: 0, reviews: 0 };

export default function useTasksUnread(token, enabled = true, interval = 45000) {
    const { socket } = useSocket() || {};
    const [state, setState] = useState(EMPTY);
    const alive = useRef(true);

    const load = useCallback(async () => {
        if (!token || !enabled) return;
        const r = await fetchTaskUnread(token);
        if (!r.success || !alive.current) return;
        const n = { threads: r.threads || 0, unread: r.unread || 0, mentions: r.mentions || 0, pending: r.pending || 0, reviews: r.reviews || 0 };
        setState((p) => (JSON.stringify(p) === JSON.stringify(n) ? p : n));
    }, [token, enabled]);

    useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

    useEffect(() => {
        if (!token || !enabled) return undefined;
        let t;
        const fire = () => { clearTimeout(t); t = setTimeout(load, 400); };
        const onVis = () => { if (document.visibilityState === "visible") fire(); };
        const poll = setInterval(() => { if (document.visibilityState === "visible") fire(); }, interval);
        socket?.on("tasks:changed", fire); socket?.on("connect", fire);
        document.addEventListener("visibilitychange", onVis); window.addEventListener("focus", fire);
        return () => {
            clearTimeout(t); clearInterval(poll);
            socket?.off("tasks:changed", fire); socket?.off("connect", fire);
            document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", fire);
        };
    }, [socket, token, enabled, interval, load]);

    return { ...state, refresh: load };
}