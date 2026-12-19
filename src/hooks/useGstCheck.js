// Checks a GST number as soon as all 15 characters are typed. Shared by every "add customer" / "add GST" form.
// lookup(gstin) -> Promise<{ success, state, existing, existingMine, message, ... }>  (must be a stable function)
import { useEffect, useRef, useState } from "react";

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IDLE = { state: "idle", data: null, error: "" };

export default function useGstCheck(gstin, lookup, { enabled = true, existingMessage } = {}) {
    const [look, setLook] = useState(IDLE);   // idle | checking | ok | error
    const seq = useRef(0);
    const msgRef = useRef(existingMessage); msgRef.current = existingMessage;
    const shapeOk = GSTIN_RE.test(gstin);

    useEffect(() => {
        const my = ++seq.current;
        if (!enabled || !shapeOk) { setLook(IDLE); return undefined; }
        setLook({ state: "checking", data: null, error: "" });
        (async () => {
            let r;
            try { r = await lookup(gstin); } catch { r = { success: false, message: "Couldn't check this GST number." }; }
            if (my !== seq.current) return;
            if (!r.success) return setLook({ state: "error", data: null, error: r.message || "Couldn't check this GST number." });
            if (r.state === "invalid" || r.state === "self") return setLook({ state: "error", data: null, error: r.message || "This GST number can't be used." });
            if (r.existing) return setLook({ state: "error", data: null, error: msgRef.current?.(r) || "This GST number is already in your customer list." });
            setLook({ state: "ok", data: r, error: "" });
        })();
        return () => { seq.current++; };
    }, [gstin, shapeOk, enabled, lookup]);

    return { look, shapeOk };
}