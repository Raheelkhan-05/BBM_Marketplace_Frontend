// src/components/HeaderAccount.jsx
// Account menu (profile button + dropdown with email / contact / shop / Log out).
// Same markup and behaviour as the ProfileMenu inside Header.jsx, extracted so the Save (buyer) shell header can show it too.
// (Optional later: make Header.jsx import ProfileMenu + accountInfo from here and delete its local copies.)
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { LogOut, Mail, Phone, Store, User } from "lucide-react";

const C = { ink: "#141B22", muted: "#667077", hair: "rgba(11,17,22,0.09)" };
const EASE = [0.16, 1, 0.3, 1];

function formatShopName(slug) {
    if (!slug) return "";
    return slug.replace(/-\d+$/, "").split("-").filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// Adjust the field names here if your profile object uses different ones.
export function accountInfo(profile, user) {
    const email = profile?.email || user?.email || "";
    const phone =
        profile?.phone || profile?.mobile || profile?.phone_number ||
        profile?.contact_number || profile?.contact || user?.phone || "";
    const shop =
        profile?.shop_name || profile?.business_name || profile?.display_name ||
        formatShopName(profile?.shop_slug) || "";
    return { email: String(email).trim(), phone: String(phone).trim(), shop: String(shop).trim() };
}

function InfoRow({ Icon, label, value }) {
    return (
        <div className="flex items-start gap-2.5 px-3 py-1.5">
            <Icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: C.muted }} strokeWidth={2.1} />
            <div className="min-w-0">
                <p className="text-[9.5px] font-extrabold uppercase leading-none tracking-[0.12em]" style={{ color: C.muted }}>{label}</p>
                <p className="mt-1 break-words text-[13.5px] font-bold leading-snug tracking-wide" style={{ color: C.ink }}>{value}</p>
            </div>
        </div>
    );
}

export function ProfileMenu({ info, onSignOut }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    const hasAny = !!(info.email || info.phone || info.shop);

    useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
        document.addEventListener("pointerdown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label="Account menu"
                onClick={() => setOpen((v) => !v)}
                className="flex h-11 w-11 items-center justify-center rounded-full border bg-white transition hover:bg-black/[0.04] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F63B5]/50"
                style={{ borderColor: "#D9D3C9", color: C.ink }}
            >
                <User className="h-5 w-5" strokeWidth={2} />
            </button>

            <AnimatePresence>
                {open && (
                    <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: -6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.98 }}
                        transition={{ duration: 0.14, ease: EASE }}
                        className="absolute right-0 top-[calc(100%+8px)] z-[60] w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl border bg-white p-2 shadow-[0_18px_40px_-14px_rgba(8,34,43,0.35)]"
                        style={{ borderColor: C.hair }}
                    >
                        <div className="pb-1 pt-1.5">
                            {info.email && <InfoRow Icon={Mail} label="Email" value={info.email} />}
                            {info.phone && <InfoRow Icon={Phone} label="Contact" value={info.phone} />}
                            {info.shop && <InfoRow Icon={Store} label="Shop" value={info.shop} />}
                            {!hasAny && (
                                <p className="px-3 py-2 text-[13px] font-bold tracking-wide" style={{ color: C.ink }}>Signed in</p>
                            )}
                        </div>
                        <div className="mx-1 my-1 h-px" style={{ background: C.hair }} />
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setOpen(false); onSignOut(); }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-bold text-[#B3261E] transition-colors hover:bg-[#FDECEC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B3261E]/40"
                        >
                            <LogOut className="h-4 w-4" strokeWidth={2.3} /> Log out
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

export default ProfileMenu;