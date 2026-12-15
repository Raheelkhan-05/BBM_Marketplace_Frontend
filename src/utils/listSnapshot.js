// In-memory snapshot of a list (rows, counts, filters, scroll) taken when a row is opened,
// so coming back paints the same list at the same place on the very first frame.
const TTL = 15 * 60 * 1000;
const store = new Map();

export function saveSnap(id, path, d) {
    store.delete(id);
    store.set(id, { path, d, y: Math.round(window.scrollY), at: Date.now(), pending: true });
    while (store.size > 20) store.delete(store.keys().next().value);
}

// Data for the first render. restore = a scroll position is waiting to be applied.
export function takeSnap(id) {
    const s = store.get(id);
    if (!s || Date.now() - s.at > TTL) { store.delete(id); return null; }
    return { d: s.d, y: s.y, restore: s.pending };
}

// Used by ScrollToTop: true = a list is returning to its saved place, so do not scroll to the top.
export function consumePending(pathname) {
    let keep = false;
    for (const s of store.values()) {
        if (s.pending && s.path === pathname && Date.now() - s.at <= TTL) { keep = true; s.pending = false; }
    }
    return keep;
}

export function restoreScroll(y) {
    const go = () => {
        window.scrollTo(0, y);
        try { window.lenis?.scrollTo?.(y, { immediate: true, force: true }); } catch { /* ignore */ }
    };
    go();
    requestAnimationFrame(go);   // once more after fonts/images settle
}