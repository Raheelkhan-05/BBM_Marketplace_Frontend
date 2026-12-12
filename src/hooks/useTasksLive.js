// src/hooks/useTasksLive.js
// Calls onEvent when a task changes: socket "tasks:changed" (instant), tab focus, and a light poll as a safety net.
// debounce 0 = call straight away with the event payload (used by the open thread).
import { useEffect, useRef } from "react";
import { useSocket } from "../context/SocketContext.jsx";

export default function useTasksLive(onEvent, { enabled = true, debounce = 350, interval = 30000 } = {}) {
    const { socket } = useSocket() || {};
    const cb = useRef(onEvent); cb.current = onEvent;

    useEffect(() => {
        if (!enabled) return undefined;
        let t;
        const fire = (p) => {
            if (debounce <= 0) { cb.current?.(p && typeof p === "object" ? p : null); return; }
            clearTimeout(t); t = setTimeout(() => cb.current?.(null), debounce);
        };
        const quiet = () => fire(null);
        const onVis = () => { if (document.visibilityState === "visible") fire(null); };
        const poll = setInterval(() => { if (document.visibilityState === "visible") fire(null); }, interval);
        socket?.on("tasks:changed", fire);
        socket?.on("connect", quiet);
        document.addEventListener("visibilitychange", onVis);
        window.addEventListener("focus", quiet);
        return () => {
            clearTimeout(t); clearInterval(poll);
            socket?.off("tasks:changed", fire); socket?.off("connect", quiet);
            document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", quiet);
        };
    }, [socket, enabled, debounce, interval]);
}