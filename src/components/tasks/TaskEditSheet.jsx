// src/components/tasks/TaskEditSheet.jsx: owner / admin edits title, description, priority, type, due date, assignee.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { patchTask } from "../../utils/tasksApi.js";
import { PRIORITIES, todayYmd } from "./taskFmt.js";
import "../sales/sales-threads.css";
import "./tasks.css";

export default function TaskEditSheet({ token, task, meta, onClose, onSaved }) {
    const one = task.frequency === "one_time";
    const [f, setF] = useState({
        title: task.title, description: task.description, priority: task.priority, typeId: task.typeId || "",
        dueDate: task.dueDate || "", assignedTo: task.assigneeId,
    });
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const set = (k, v) => { setF((s) => ({ ...s, [k]: v })); setErr(""); };

    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy) onClose(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, onClose]);

    const save = async () => {
        if (f.title.trim().length < 2) return setErr("Give the task a title.");
        const patch = {};
        if (f.title.trim() !== task.title) patch.title = f.title;
        if (f.description.trim() !== task.description) patch.description = f.description;
        if (f.priority !== task.priority) patch.priority = f.priority;
        if ((f.typeId || "") !== (task.typeId || "")) patch.typeId = f.typeId || null;
        if (one && f.dueDate && f.dueDate !== task.dueDate) patch.dueDate = f.dueDate;
        if (f.assignedTo !== task.assigneeId) patch.assignedTo = f.assignedTo;
        if (!Object.keys(patch).length) return onClose();
        setBusy(true);
        const res = await patchTask(token, task.id, patch);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't save the changes.");
        onSaved(res);
    };

    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
            <div className="st-sheet tk-sheet" role="dialog" aria-modal="true" aria-label="Edit task">
                <div className="st-sh-h">
                    <div><h2>Edit task</h2><p>Changes are logged in the task thread.</p></div>
                    <button type="button" className="st-ib" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
                </div>
                <div className="st-sh-b">
                    <div className="st-f"><label htmlFor="te-t">Title</label>
                        <input id="te-t" className="st-in tk-title-in" maxLength={120} value={f.title} onChange={(e) => set("title", e.target.value)} /></div>
                    <div className="st-f"><label htmlFor="te-d">Description</label>
                        <textarea id="te-d" className="st-in" rows={4} maxLength={4000} value={f.description} onChange={(e) => set("description", e.target.value)} /></div>
                    <div className="st-two">
                        <div className="st-f"><label htmlFor="te-ty">Type</label>
                            <select id="te-ty" className="st-in" value={f.typeId} onChange={(e) => set("typeId", e.target.value)}>
                                <option value="">No type</option>
                                {meta.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </select></div>
                        <div className="st-f"><label htmlFor="te-as">Assigned to</label>
                            <select id="te-as" className="st-in" value={f.assignedTo} onChange={(e) => set("assignedTo", e.target.value)}>
                                {meta.people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
                            </select></div>
                    </div>
                    {one && (
                        <div className="st-f"><label htmlFor="te-due">Due date</label>
                            <input id="te-due" type="date" className="st-in" min={task.startDate > todayYmd() ? task.startDate : task.startDate} value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></div>
                    )}
                    <div className="st-f"><label>Priority</label>
                        <div className="st-seg tk-prio">
                            {PRIORITIES.slice().reverse().map(([k, l]) => (
                                <button key={k} type="button" className={k} aria-pressed={f.priority === k} onClick={() => set("priority", k)}>{l}</button>
                            ))}
                        </div></div>
                </div>
                <div className="st-sh-f">
                    {err && <p className="st-err st-ferr" role="alert">{err}</p>}
                    <button type="button" className="st-btn" disabled={busy} onClick={onClose}>Cancel</button>
                    <button type="button" className="st-btn pri" disabled={busy} onClick={save}>{busy && <Loader2 size={16} className="st-spin" />}Save changes</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}