// src/hooks/useTaskTyping.js
import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "../context/SocketContext.jsx";

export default function useTaskTyping(taskId, selfId) {
    const { socket } = useSocket() || {};
    const [typers, setTypers] = useState({});
    const sent = useRef(0);

    const emitTyping = useCallback((on) => {
        const now = Date.now();
        if (!socket || (on && now - sent.current < 2000) || (!on && !sent.current)) return;
        sent.current = on ? now : 0;
        socket.emit("task:typing", { taskId, typing: on });
    }, [socket, taskId]);

    useEffect(() => {
        setTypers({});
        if (!socket) return undefined;
        const timers = {};
        const drop = (id) => setTypers(({ [id]: gone, ...rest }) => rest);
        const on = (e) => {
            if (e.taskId !== taskId || e.userId === selfId) return;
            clearTimeout(timers[e.userId]);
            if (!e.typing) return drop(e.userId);
            timers[e.userId] = setTimeout(() => drop(e.userId), 5000);
            setTypers((p) => ({ ...p, [e.userId]: e.name }));
        };
        socket.on("task:typing", on);
        return () => { socket.off("task:typing", on); Object.values(timers).forEach(clearTimeout); emitTyping(false); };
    }, [socket, taskId, selfId, emitTyping]);

    return { names: Object.values(typers), emitTyping };
}