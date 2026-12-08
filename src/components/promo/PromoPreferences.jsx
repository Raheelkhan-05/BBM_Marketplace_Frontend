// PromoPreferences.jsx — put this on the buyer's settings or profile page so they can mute promotions
// (separate from order and transaction notifications).
import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext.jsx";
import { disablePush, enablePush, getPrefs, pushSupported, setPrefs } from "../../utils/promoClient.js";

function Row({ label, hint, on, disabled, onChange }) {
    return (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 0", borderBottom: "1px solid rgba(20,27,34,.08)" }}>
            <span><b style={{ display: "block", fontSize: ".92rem" }}>{label}</b><small style={{ color: "#5B6672" }}>{hint}</small></span>
            <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
                style={{ position: "relative", width: 44, height: 24, flex: "none", border: 0, borderRadius: 99, background: on ? "#22A06B" : "#D9DEE2", cursor: "pointer", opacity: disabled ? 0.5 : 1 }}>
                <span style={{ position: "absolute", top: 2, left: 2, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "transform .15s", transform: on ? "translateX(20px)" : "none" }} />
            </button>
        </div>
    );
}

export default function PromoPreferences() {
    const { token } = useAuth();
    const [p, setP] = useState(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");

    useEffect(() => { if (token) getPrefs(token).then((r) => r.success && setP(r.prefs)); }, [token]);
    if (!p) return null;

    const flip = async (key, col, on) => {
        setBusy(true); setErr("");
        if (key === "push") {
            const r = on ? await enablePush(token) : await disablePush(token);
            if (on && !r.ok) { setBusy(false); return setErr(r.reason === "denied" ? "Notifications are blocked in your browser settings." : "We could not turn this on."); }
            if (on) await setPrefs(token, { push: true });
            setP({ ...p, push_enabled: on });
        } else {
            const r = await setPrefs(token, { [key]: on });
            if (r.success) setP(r.prefs); else setErr("Could not save. Please try again.");
        }
        setBusy(false);
    };

    return (
        <section aria-label="Promotional messages">
            <h3 style={{ margin: "0 0 4px", fontSize: "1rem" }}>Offers from sellers</h3>
            <p style={{ margin: 0, fontSize: ".84rem", color: "#5B6672" }}>Order and payment updates are always sent. These switches only control promotions.</p>
            {pushSupported() && <Row label="Deal alerts on this device" hint="Browser notifications. At most 1 a day and 3 a week." on={p.push_enabled} disabled={busy} onChange={(v) => flip("push", "push_enabled", v)} />}
            <Row label="Offers in my notifications" hint="Shown in your BBM notification list." on={p.inapp_enabled} disabled={busy} onChange={(v) => flip("inapp", "inapp_enabled", v)} />
            <Row label="Offers by email" hint="The BBM newsletter and seller offers." on={p.email_enabled} disabled={busy} onChange={(v) => flip("email", "email_enabled", v)} />
            {err && <p role="alert" style={{ color: "#B3261E", fontSize: ".84rem" }}>{err}</p>}
        </section>
    );
}