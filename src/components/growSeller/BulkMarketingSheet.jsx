// Set one commission on many listings at once.
import { useMemo, useState } from "react";
import { Sheet } from "./ui.jsx";
import Ic from "./Ic.jsx";
import { BulkResult } from "./BulkResult.jsx";
import CommissionPicker from "../seller/listingForm/CommissionPicker.jsx";
import { bulkMarketingChunked } from "../../utils/sellerListingApi.js";
import { DEFAULT_COMMISSION_PERCENT, clampCommission, round2 } from "../../shared/marketingServices.js";

export default function BulkMarketingSheet({ items, token, onClose, onApplied }) {
    const nums = useMemo(() => [...new Set(items.map((it) => (it.marketing_commission_percent == null ? null : round2(Number(it.marketing_commission_percent)))))], [items]);
    const known = nums.filter((n) => n != null);
    const same = nums.length === 1 && known.length === 1;
    const [pct, setPct] = useState(same ? clampCommission(known[0]) : DEFAULT_COMMISSION_PERCENT);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const [result, setResult] = useState(null);

    const n = items.length;
    const unchanged = same && round2(known[0]) === round2(pct);
    const canApply = !busy && !unchanged;

    async function apply() {
        if (!canApply) return;
        setBusy(true); setErr("");
        const res = await bulkMarketingChunked(token, { ids: items.map((it) => it.id), percent: pct });
        setBusy(false);
        if (!res.success && !res.partial) { setErr(res.message); return; }
        setResult(res);
        onApplied?.(res);
    }

    return (
        <Sheet light title="Commission" sub={`${n} listing${n === 1 ? "" : "s"} selected`} onClose={onClose}>
            {result ? (
                <BulkResult items={items} done={result.updated.length} verb="updated" skipped={result.skipped} error={result.success ? "" : result.message} onClose={onClose} />
            ) : (
                <>
                    {!same && known.length > 0 && (
                        <div className="note warn" style={{ marginBottom: 12 }}>
                            <Ic n="alert" />
                            <span>These listings have different commissions ({Math.min(...known)}% to {Math.max(...known)}%). The value you set replaces all of them.</span>
                        </div>
                    )}
                    <CommissionPicker value={pct} onChange={setPct} />
                    {err && <div className="note warn" style={{ marginTop: 14 }}><span>{err}</span></div>}
                    <div className="sfoot">
                        <button className="bt go blk" type="button" disabled={!canApply} onClick={apply}>
                            {busy ? "Saving…" : unchanged ? "Change the commission first" : `Set ${pct}% on ${n} listing${n === 1 ? "" : "s"}`}
                        </button>
                    </div>
                </>
            )}
        </Sheet>
    );
}