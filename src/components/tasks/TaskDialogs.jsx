// src/components/tasks/TaskDialogs.jsx: confirm dialog + "set next review" dialog.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, CalendarClock, Loader2 } from "lucide-react";
import { FREQ_LABEL, addDays, fmtDay, nextByFreq, todayYmd } from "./taskFmt.js";
import "../sales/sales-threads.css";
import "./tasks.css";

function Overlay({ busy, onCancel, label, children }) {
    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy) onCancel(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, onCancel]);
    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
            <div className="st-sheet st-confirm" role="alertdialog" aria-modal="true" aria-label={label}>{children}</div>
        </div>,
        document.body,
    );
}

// tone: ok | bad | pri
export function ConfirmDialog({ title, text, confirmLabel, tone = "pri", icon, busy, onCancel, onConfirm }) {
    return (
        <Overlay busy={busy} onCancel={onCancel} label={title}>
            <div className="st-sh-b">
                <div className={`st-okc${tone === "bad" ? " lost" : ""}`}>{icon}</div>
                <h2 className="st-center st-conf-h">{title}</h2>
                <p className="st-hint st-center">{text}</p>
            </div>
            <div className="st-sh-f">
                <button type="button" className="st-btn" disabled={busy} onClick={onCancel}>Cancel</button>
                <button type="button" className={`st-btn ${tone}`} disabled={busy} onClick={onConfirm}>{busy && <Loader2 size={16} className="st-spin" />}{confirmLabel}</button>
            </div>
        </Overlay>
    );
}

// Owner picks the next review of a repeating task. Presets follow the task's frequency.
export function ReviewDialog({ task, busy, onCancel, onSave }) {
    const today = todayYmd();
    const presets = useMemo(() => {
        const list = [["Tomorrow", addDays(today, 1)], ["In 3 days", addDays(today, 3)], ["Next week", addDays(today, 7)]];
        const c1 = nextByFreq(today, task.frequency, 1), c2 = nextByFreq(today, task.frequency, 2);
        list.push([`In 1 ${FREQ_LABEL[task.frequency].toLowerCase()} cycle`, c1], [`In 2 cycles`, c2]);
        const seen = new Set();
        return list.filter(([, d]) => (seen.has(d) ? false : seen.add(d)));
    }, [task.frequency, today]);
    const [date, setDate] = useState(task.nextReviewAt && task.nextReviewAt >= today ? task.nextReviewAt : presets[0][1]);
    const [err, setErr] = useState("");

    const save = () => { if (!date || date < today) return setErr("Choose today or a future date."); onSave(date); };

    return (
        <Overlay busy={busy} onCancel={onCancel} label="Set next review">
            <div className="st-sh-b">
                <div className="st-okc rem"><Bell size={26} /></div>
                <h2 className="st-center st-conf-h">Set the next review</h2>
                <p className="st-hint st-center">This {FREQ_LABEL[task.frequency].toLowerCase()} task will come back to you on that day.</p>
                <div className="st-seg tk-presets" style={{ marginTop: 12 }}>
                    {presets.map(([l, d]) => (
                        <button key={d} type="button" aria-pressed={date === d} onClick={() => { setDate(d); setErr(""); }} title={fmtDay(d, true)}>{l}</button>
                    ))}
                </div>
                <div className="st-f">
                    <label htmlFor="tk-rv">Review date</label>
                    <input id="tk-rv" type="date" className="st-in" min={today} value={date} onChange={(e) => { setDate(e.target.value); setErr(""); }} />
                </div>
                {err && <p className="st-err" role="alert">{err}</p>}
            </div>
            <div className="st-sh-f">
                <button type="button" className="st-btn" disabled={busy} onClick={onCancel}>Cancel</button>
                <button type="button" className="st-btn pri" disabled={busy} onClick={save}>{busy ? <Loader2 size={16} className="st-spin" /> : <CalendarClock size={16} />}Save review date</button>
            </div>
        </Overlay>
    );
}