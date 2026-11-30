import { useEffect, useRef, useState } from "react";

// Calls onLoadMore whenever the sentinel is (or comes within `lookahead` px of) the viewport.
//
// Why it is more robust than a plain IntersectionObserver:
// - Re-created every time `disabled` flips back to false. A fresh observer reports the current
//   state immediately, so if the sentinel is STILL in view after a page finished loading
//   (fast scroll, short page) the next page loads instead of stalling.
// - A passive scroll/resize check and a slow safety timer back it up.
export default function useInfiniteScrollSentinel(onLoadMore, { lookahead = 800, disabled = false } = {}) {
    const [node, setNode] = useState(null);
    const cbRef = useRef(onLoadMore);
    cbRef.current = onLoadMore;

    useEffect(() => {
        if (!node || disabled) return undefined;

        const fire = () => cbRef.current?.();
        const nearView = () => node.getBoundingClientRect().top <= window.innerHeight + lookahead;

        let io = null;
        if (typeof IntersectionObserver !== "undefined") {
            io = new IntersectionObserver(
                (entries) => { if (entries.some((e) => e.isIntersecting)) fire(); },
                { rootMargin: `0px 0px ${lookahead}px 0px` }
            );
            io.observe(node);
        }

        let raf = 0;
        const check = () => {
            if (raf) return;
            raf = requestAnimationFrame(() => { raf = 0; if (nearView()) fire(); });
        };
        window.addEventListener("scroll", check, { passive: true });
        window.addEventListener("resize", check, { passive: true });
        const timer = setInterval(check, 1500);
        check();

        return () => {
            io?.disconnect();
            window.removeEventListener("scroll", check);
            window.removeEventListener("resize", check);
            clearInterval(timer);
            if (raf) cancelAnimationFrame(raf);
        };
    }, [node, disabled, lookahead]);

    return setNode; // use as: <div ref={sentinelRef} />
}