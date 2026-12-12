// src/hooks/useTasksList.js: paged task list with quiet live refresh (keeps scrolled pages on screen).
import { useCallback, useEffect, useRef, useState } from "react";
import useTasksLive from "./useTasksLive.js";
import { fetchTasks } from "../utils/tasksApi.js";

const PAGE = 15;
const MAX_PAGE = 100;
const mergeUnique = (prev, inc) => { const s = new Set(prev.map((i) => i.id)); return [...prev, ...inc.filter((i) => !s.has(i.id))]; };

export default function useTasksList(token, params) {
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [counts, setCounts] = useState({});
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");

    const paramsRef = useRef(params); paramsRef.current = params;
    const paramsKey = JSON.stringify(params);
    const seq = useRef(0), ctl = useRef(null), itemsRef = useRef([]);

    const load = useCallback(async (offset, append, silent = false) => {
        ctl.current?.abort();
        const c = new AbortController(); ctl.current = c;
        const my = ++seq.current;
        const have = itemsRef.current.length;
        if (append) setLoadingMore(true); else if (!silent) { setError(""); setLoading(true); }
        try {
            const limit = silent && !append ? Math.min(Math.max(PAGE, have), MAX_PAGE) : PAGE;
            const res = await fetchTasks(token, { ...paramsRef.current, limit, offset }, c.signal);
            if (my !== seq.current) return;
            if (!res.success) { if (!silent) { setError(res.message || "Couldn't load your tasks."); setHasMore(false); } return; }
            const next = append ? mergeUnique(itemsRef.current, res.items || []) : res.items || [];
            itemsRef.current = next;
            setItems(next); setTotal(res.total ?? next.length); setHasMore(!!res.hasMore);
            if (res.counts) setCounts(res.counts);
            setError("");
        } catch (e) {
            if (e?.name !== "AbortError" && !silent && my === seq.current) setHasMore(false);
        } finally {
            if (my === seq.current) { setLoading(false); setLoadingMore(false); }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, paramsKey]);

    const loadRef = useRef(load); loadRef.current = load;
    useEffect(() => { if (!token) return undefined; load(0, false); return () => ctl.current?.abort(); }, [load, token]);

    useTasksLive(() => loadRef.current(0, false, true), { enabled: !!token });

    const loadMore = useCallback(() => { if (!loadingMore && hasMore) load(itemsRef.current.length, true); }, [load, loadingMore, hasMore]);
    const reload = useCallback(() => load(0, false), [load]);
    const refresh = useCallback(() => load(0, false, true), [load]);

    return { items, total, counts, hasMore, loading, loadingMore, error, loadMore, reload, refresh };
}