import { useState } from "react";
import { Bell } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { enablePush, pushSupported, pushPermission } from "../../utils/promoClient.js";

export default function EnableAlerts() {
    const { token } = useAuth();
    const [msg, setMsg] = useState("");
    const [busy, setBusy] = useState(false);
    if (!token) return null;

    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;

    if (!pushSupported()) {
        return (
            <p className="text-[13px]">
                {ios && !standalone
                    ? "To get deal alerts on iPhone: tap Share, choose Add to Home Screen, then open BBM from your Home Screen."
                    : "This browser can't show deal alerts. Try Chrome."}
            </p>
        );
    }
    if (pushPermission() === "granted") return <p className="text-[13px]">Deal alerts are on for this device.</p>;

    const turnOn = async () => {
        setBusy(true);
        const r = await enablePush(token);
        setBusy(false);
        setMsg(r.ok ? "Done. You will get deal alerts."
            : r.reason === "denied" ? "Alerts are blocked in your browser settings."
                : "Couldn't turn this on. Please try again.");
    };

    return (
        <div>
            <button type="button" onClick={turnOn} disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[13.5px] font-bold text-white"
                style={{ background: "#0B5563" }}>
                <Bell className="h-4 w-4" /> {busy ? "Please wait…" : "Turn on deal alerts"}
            </button>
            {msg && <p className="mt-2 text-[12.5px]">{msg}</p>}
        </div>
    );
}