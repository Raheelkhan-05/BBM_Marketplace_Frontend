// Remembers where a list was scrolled when a row (thread) was opened, and puts the person back there
// when the list comes back: loads more pages if the list is not tall enough yet, then scrolls.
import { useEffect, useRef } from "react";

const STORE = "bbm:listScroll";
const TTL = 15 * 60 * 1000;

const readAll = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || "{}"); } catch { return {}; } };
const writeAll = (o) => { try { sessionStorage.setItem(STORE, JSON.stringify(o)); } catch { /* storage full or blocked */ } };

export function saveListScroll(id, extra) {
    const all = readAll();
    all[id] = { y: Math.round(window.scrollY), at: Date.now(), extra: extra || null };
    writeAll(all);
}
export function peekListScroll(id) {
    const e = readAll()[id];
    return e && Date.now() - e.at < TTL ? e : null;
}
function clearListScroll(id) { const all = readAll(); delete all[id]; writeAll(all); }

const jump = (y) => {
    try { if (window.lenis?.scrollTo) { window.lenis.scrollTo(y, { immediate: true, force: true }); return; } } catch { /* fall back */ }
    window.scrollTo(0, y);
};
const maxY = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

// id: stable key of this list view. busy: the list is loading. count: rows loaded. hasMore / loadMore: paging.
export default function useListScrollRestore(id, { count, busy, hasMore, loadMore }) {
    const target = useRef(undefined);
    if (target.current === undefined) target.current = peekListScroll(id)?.y ?? null;
    const loadMoreRef = useRef(loadMore); loadMoreRef.current = loadMore;

    // stop restoring as soon as the person scrolls themselves
    useEffect(() => {
        if (target.current == null) return undefined;
        const stop = () => { target.current = null; clearListScroll(id); };
        const o = { passive: true };
        window.addEventListener("wheel", stop, o);
        window.addEventListener("touchmove", stop, o);
        window.addEventListener("keydown", stop);
        return () => { window.removeEventListener("wheel", stop, o); window.removeEventListener("touchmove", stop, o); window.removeEventListener("keydown", stop); };
    }, [id]);

    useEffect(() => {
        const y = target.current;
        if (y == null || busy) return;
        if (maxY() >= y - 2) {
            // reached: apply, then re-apply while images/fonts/ScrollToTop settle
            target.current = null;
            jump(y);
            requestAnimationFrame(() => jump(y));
            [120, 400].forEach((ms) => setTimeout(() => { if (Math.abs(window.scrollY - y) > 2) jump(y); }, ms));
            clearListScroll(id);
        } else if (hasMore) {
            loadMoreRef.current?.();          // list not tall enough yet: fetch the next page
        } else {
            target.current = null;            // list got shorter than before: go as far as possible
            jump(maxY());
            clearListScroll(id);
        }
    }, [id, count, busy, hasMore]);
}