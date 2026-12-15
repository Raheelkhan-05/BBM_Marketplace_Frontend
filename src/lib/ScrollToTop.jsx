import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { consumePending } from "../utils/listSnapshot.js";

export default function ScrollToTop() {
    const { pathname, key } = useLocation();
    const done = useRef(null);

    // the browser must not fight our own restore
    useEffect(() => { if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"; }, []);

    useEffect(() => {
        if (done.current === key) return;          // guards StrictMode's double effect
        done.current = key;
        if (consumePending(pathname)) return;      // a list is returning to its saved place
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname]);

    return null;
}