// src/components/tasks/TaskCreateSheet.jsx
// New task: title, description, type, assigned to, collaborators, frequency, start date, due date (one time), priority.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Check } from "lucide-react";
import { createTask } from "../../utils/tasksApi.js";
import { FREQS, PRIORITIES, addDays, fmtDay, nextByFreq, todayYmd } from "./taskFmt.js";
import TaskFiles from "./TaskFiles.jsx";
import "../sales/sales-threads.css";
import "./tasks.css";

export default function TaskCreateSheet({ token, meta, onClose, onCreated }) {
    const me = meta.me;
    const today = todayYmd();
    const [f, setF] = useState({
        title: "", description: "", typeId: "", assignedTo: me.id, collaborators: [],
        frequency: "one_time", startDate: today, dueDate: "", priority: "medium",
    });
    const [term, setTerm] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const set = (k, v) => { setF((s) => ({ ...s, [k]: v })); setErr(""); };
    const [att, setAtt] = useState({ list: [], uploading: false, failed: false });

    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy) onClose(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, onClose]);

    const one = f.frequency === "one_time";
    const pool = useMemo(() => meta.people.filter((p) => p.userId !== me.id && p.userId !== f.assignedTo), [meta.people, me.id, f.assignedTo]);
    const shown = pool.filter((p) => !term.trim() || p.name.toLowerCase().includes(term.trim().toLowerCase()));
    const toggle = (id) => set("collaborators", f.collaborators.includes(id) ? f.collaborators.filter((x) => x !== id) : [...f.collaborators, id]);

    // changing the assignee must never leave that person also in the collaborators
    const setAssignee = (id) => setF((s) => ({ ...s, assignedTo: id, collaborators: s.collaborators.filter((x) => x !== id) }));

    const submit = async () => {
        if (busy) return;
        if (f.title.trim().length < 2) return setErr("Give the task a title.");
        if (meta.types.length && !f.typeId) return setErr("Choose a task type.");
        if (f.startDate < today) return setErr("The start date can't be in the past.");
        if (one && !f.dueDate) return setErr("Choose the due date.");
        if (one && f.dueDate < f.startDate) return setErr("The due date can't be before the start date.");
        if (att.uploading) return setErr("Wait for the files to finish uploading.");
        if (att.failed) return setErr("Remove the file that failed to upload.");

        setBusy(true);
        const res = await createTask(token, { ...f, dueDate: one ? f.dueDate : undefined, attachments: att.list });

        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't create the task. Please try again.");
        onCreated(res.task);
    };

    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
            <div className="st-sheet tk-sheet" role="dialog" aria-modal="true" aria-label="New task">
                <div className="st-sh-h">
                    <div><h2>New task</h2><p>Assign it, add people, and track it to the end.</p></div>
                    <button type="button" className="st-ib" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
                </div>

                <div className="st-sh-b">
                    <div className="st-f">
                        <label htmlFor="tk-title">Title</label>
                        <input id="tk-title" className="st-in tk-title-in" value={f.title} maxLength={120} autoFocus placeholder="What needs to be done?"
                            onChange={(e) => set("title", e.target.value)} />
                    </div>

                    <div className="st-f">
                        <label htmlFor="tk-desc">Description <i>(optional)</i></label>
                        <textarea id="tk-desc" className="st-in" rows={3} maxLength={4000} value={f.description} placeholder="Add details, steps or links"
                            onChange={(e) => set("description", e.target.value)} />
                    </div>

                    <TaskFiles token={token} onChange={setAtt} />

                    <div className="st-two">
                        <div className="st-f">
                            <label htmlFor="tk-type">Task type</label>
                            <select id="tk-type" className="st-in" value={f.typeId} onChange={(e) => set("typeId", e.target.value)} disabled={!meta.types.length}>
                                <option value="">{meta.types.length ? "Choose a type" : "No types yet"}</option>
                                {meta.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select>
                            {!meta.types.length && <p className="st-hint">{me.isAdmin ? "Create types with “Manage”." : "Your admin hasn't created task types yet."}</p>}
                        </div>
                        <div className="st-f">
                            <label htmlFor="tk-as">Assigned to</label>
                            <select id="tk-as" className="st-in" value={f.assignedTo} onChange={(e) => setAssignee(e.target.value)}>
                                {meta.people.map((p) => <option key={p.userId} value={p.userId}>{p.userId === me.id ? `Me (${p.name})` : p.name}</option>)}
                            </select>
                        </div>
                    </div>

                    {pool.length > 0 && (
                        <div className="st-f">
                            <label>Collaborators <i>(optional)</i></label>
                            {pool.length > 8 && <input className="st-in" placeholder="Search people" value={term} onChange={(e) => setTerm(e.target.value)} />}
                            <div className="tk-people">
                                {shown.map((p) => {
                                    const on = f.collaborators.includes(p.userId);
                                    return (
                                        <button key={p.userId} type="button" className={`tk-opt${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(p.userId)}>
                                            <span className="tk-ck">{on && <Check size={12} strokeWidth={3} />}</span>{p.name}
                                        </button>
                                    );
                                })}
                                {!shown.length && <p className="st-hint">No one matches.</p>}
                            </div>
                        </div>
                    )}

                    <div className="st-f">
                        <label>Frequency</label>
                        <div className="tk-freq">
                            {FREQS.map(([k, l]) => (
                                <button key={k} type="button" className={`tk-opt${f.frequency === k ? " on" : ""}`} aria-pressed={f.frequency === k} onClick={() => set("frequency", k)}>{l}</button>
                            ))}
                        </div>
                        {!one && <p className="st-hint">First review: {fmtDay(nextByFreq(f.startDate || today, f.frequency), true)}. The owner chooses each next review date.</p>}
                    </div>

                    <div className="st-two">
                        <div className="st-f">
                            <label htmlFor="tk-start">Start date</label>
                            <input id="tk-start" type="date" className="st-in" min={today} value={f.startDate}
                                onChange={(e) => setF((s) => ({ ...s, startDate: e.target.value, dueDate: s.dueDate && s.dueDate < e.target.value ? "" : s.dueDate }))} />
                        </div>
                        {one && (
                            <div className="st-f">
                                <label htmlFor="tk-due">Due date</label>
                                <input id="tk-due" type="date" className="st-in" min={f.startDate || addDays(today, 0)} value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
                            </div>
                        )}
                    </div>

                    <div className="st-f">
                        <label>Priority</label>
                        <div className="st-seg tk-prio">
                            {PRIORITIES.slice().reverse().map(([k, l]) => (
                                <button key={k} type="button" className={k} aria-pressed={f.priority === k} onClick={() => set("priority", k)}>{l}</button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="st-sh-f">
                    {err && <p className="st-err st-ferr" role="alert">{err}</p>}
                    <button type="button" className="st-btn" disabled={busy} onClick={onClose}>Cancel</button>
                    <button type="button" className="st-btn pri" disabled={busy} onClick={submit}>{busy && <Loader2 size={16} className="st-spin" />}Create task</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}