import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ArrowLeft, X, Loader2, Megaphone } from "lucide-react";
import CommissionPicker from "./CommissionPicker.jsx";
import { C, EASE } from "./FormPrimitives.jsx";
import { fetchAllMySubmissions, bulkUpdateMarketing } from "../../../utils/sellerListingApi.js";
import {
    DEFAULT_COMMISSION_PERCENT, buildCommissionPlan, clampCommission, parseCommission, round2, sumServicePercent,
} from "../../../shared/marketingServices.js";

const toPct = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const startValue = (base) => (base == null ? DEFAULT_COMMISSION_PERCENT : clampCommission(base));

// Saves the commission for ONE listing. Accepts a percent (a legacy array of keys is converted).
export async function savePromotionPlan(token, submissionId, percentOrKeys) {
    const percent = parseCommission(Array.isArray(percentOrKeys) ? sumServicePercent(percentOrKeys) : percentOrKeys);
    if (percent === null) return { ok: false, message: "Commission must be between 0.25% and 99%." };
    let res = null;
    try { res = await bulkUpdateMarketing(token, { submissionIds: [submissionId], percent }); } catch { res = null; }
    if (res?.success) {
        const server = (res.items || []).find((r) => String(r.id) === String(submissionId)) || {};
        return {
            ok: true, message: res.message,
            patch: {
                marketing_services: [], marketing_plan: buildCommissionPlan(percent),
                marketing_commission_percent: percent, marketing_legacy_percent: null, ...server,
            },
        };
    }
    return { ok: false, message: res?.message };
}

// One toast line for a combined price + commission save.
export function saveResultMessage({ priceOk, promoOk, failMsg }) {
    const ok = [priceOk && "price", promoOk && "commission"].filter(Boolean);
    const bad = [priceOk === false && "price", promoOk === false && "commission"].filter(Boolean);
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    if (!bad.length) return ok.length ? `${cap(ok.join(" and "))} updated.` : null;
    if (ok.length) return `${cap(ok.join(" and "))} updated, but the ${bad[0]} couldn't be saved.`;
    return failMsg || `Couldn't update the ${bad.join(" and ")}. Try again.`;
}

// "Commission X% · Manage →" row inside the price sheets ("X% → Y%" while a change is pending).
export function PromotionRow({ currentPercent, pending, disabled, onClick }) {
    const cur = currentPercent == null || currentPercent === "" ? "—" : Number(currentPercent);
    return (
        <button type="button" onClick={onClick} disabled={disabled}
            className="mt-4 flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 hover:bg-black/[0.04] disabled:opacity-50"
            style={{ borderColor: pending ? C.primary : C.hair, background: C.hairSoft }}>
            <span className="flex items-center gap-2 text-[12px] font-bold tracking-wide" style={{ color: C.ink }}>
                <Megaphone className="h-3.5 w-3.5" />
                {pending ? <>Commission {cur}% → {pending.percent}%</> : <>Commission {cur}%</>}
            </span>
            <span className="text-[11px] font-bold tracking-wide" style={{ color: pending ? C.ink : C.muted }}>{pending ? "Change" : "Manage →"}</span>
        </button>
    );
}

/**
 * Commission picker for ONE listing. It only PICKS, it never saves.
 *   Done -> onDone(percent | null, percent): the parent stages it and saves with its own button.
 *           null = same as the current value (clears a previously staged change).
 * `stagedKeys` = a percent the parent already staged (name kept so existing callers keep working).
 */
export default function PromotionPlanModal({ submission, token, title, stagedKeys, onClose, onDone }) {
    const provided = !!submission && submission.marketing_commission_percent !== undefined;
    const staged = typeof stagedKeys === "number" ? stagedKeys : null;
    const [base, setBase] = useState(provided ? toPct(submission.marketing_commission_percent) : undefined); // undefined = loading
    const [loadError, setLoadError] = useState(false);
    const [draft, setDraft] = useState(staged ?? (provided ? startValue(toPct(submission.marketing_commission_percent)) : null));

    useEffect(() => {
        if (base !== undefined || !token || !submission?.id) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await fetchAllMySubmissions(token);
                if (cancelled) return;
                const found = res?.success ? (res.items || []).find((x) => String(x.id) === String(submission.id)) : null;
                if (found) { const b = toPct(found.marketing_commission_percent); setBase(b); setDraft(staged ?? startValue(b)); }
                else setLoadError(true);
            } catch { if (!cancelled) setLoadError(true); }
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const loading = base === undefined && !loadError;
    const hasStaged = staged !== null;
    const next = draft == null ? null : clampCommission(draft);
    const unchanged = next !== null && base != null && round2(next) === round2(base);
    const canDone = !loading && !loadError && next !== null && (!unchanged || hasStaged);
    const requestClose = useCallback(() => onClose?.(), [onClose]);

    useEffect(() => {
        const onKey = (e) => { if (e.key === "Escape") requestClose(); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [requestClose]);

    const footerText = unchanged
        ? (hasStaged ? "Same as the current commission. Done will discard your pending change" : "Change the commission to update it")
        : null;

    return createPortal(
        <motion.div className="fixed inset-0 z-[1000] flex items-end justify-center sm:items-center" data-scroll-lock-allow="" data-lenis-prevent=""
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={(e) => e.stopPropagation()}>
            <div className="absolute inset-0" style={{ background: "rgba(11,17,22,0.5)" }} onClick={requestClose} aria-hidden="true" />
            <motion.div role="dialog" aria-modal="true" aria-labelledby="promo-modal-title"
                initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ duration: 0.22, ease: EASE }}
                className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
                <div className="flex items-center gap-3 border-b px-4 py-3.5" style={{ borderColor: C.hairSoft }}>
                    <button type="button" onClick={requestClose} aria-label="Back" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: C.hair }}>
                        <ArrowLeft className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                        <h2 id="promo-modal-title" className="text-[16px] font-extrabold leading-tight tracking-wide" style={{ color: C.ink }}>Commission</h2>
                        {title && <p className="truncate text-[11.5px] font-semibold tracking-wide" style={{ color: C.muted }}>{title}</p>}
                    </div>
                    <button type="button" onClick={requestClose} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-black/[0.05]">
                        <X className="h-4 w-4" style={{ color: C.muted }} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-4" data-lenis-prevent="" data-scroll-lock-allow="">
                    {loading ? (
                        <div className="flex items-center justify-center gap-2 py-16 text-[12.5px] font-semibold tracking-wide" style={{ color: C.muted }}>
                            <Loader2 className="h-4 w-4 animate-spin" /> Loading your current commission…
                        </div>
                    ) : loadError ? (
                        <p className="py-16 text-center text-[12.5px] font-semibold tracking-wide" style={{ color: C.muted }}>Couldn't load your current commission. Please close this and try again.</p>
                    ) : (
                        <CommissionPicker value={draft} onChange={setDraft} />
                    )}
                </div>

                <div className="border-t px-4 pb-[calc(12px+env(safe-area-inset-bottom,0px))] pt-3" style={{ borderColor: C.hairSoft }}>
                    <p className="mb-2.5 text-center text-[12px] font-bold tracking-wide" style={{ color: C.muted }}>
                        {footerText ?? <>Commission becomes <span style={{ color: C.ink }}>{next ?? "—"}%</span></>}
                    </p>
                    <div className="flex items-center gap-2.5">
                        <button type="button" onClick={requestClose} className="flex-1 rounded-xl border px-4 py-2.5 text-[13px] font-bold tracking-wide" style={{ borderColor: C.hair, color: C.ink }}>Cancel</button>
                        <button type="button" onClick={() => onDone?.(unchanged ? null : next, next)} disabled={!canDone}
                            className="flex-[1.4] rounded-xl px-4 py-2.5 text-[13px] font-bold tracking-wide text-white disabled:opacity-40" style={{ background: C.primary }}>Done</button>
                    </div>
                </div>
            </motion.div>
        </motion.div>,
        document.body
    );
}