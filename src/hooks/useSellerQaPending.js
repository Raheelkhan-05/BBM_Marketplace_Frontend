// src/hooks/useSellerQaPending.js: number of buyer questions waiting for this seller's reply (tab badge).
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocket } from "../context/SocketContext.jsx";
import { fetchInboxCount } from "../utils/productQaApi.js";

export default function useSellerQaPending() {
    const { token } = useAuth();
    const { socket } = useSocket() || {};
    const [n, setN] = useState(0);

    const load = useCallback(async () => {
        if (!token) return;
        const r = await fetchInboxCount(token);
        if (r?.success) setN(Number(r.pending) || 0);
    }, [token]);

    useEffect(() => {
        load();
        const onVisible = () => { if (document.visibilityState === "visible") load(); };
        document.addEventListener("visibilitychange", onVisible);
        return () => document.removeEventListener("visibilitychange", onVisible);
    }, [load]);

    useEffect(() => {
        if (!socket) return undefined;
        socket.on("productQa:changed", load);
        return () => socket.off("productQa:changed", load);
    }, [socket, load]);

    return n;
}