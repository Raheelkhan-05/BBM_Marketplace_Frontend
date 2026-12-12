// src/components/tasks/TaskEditSheet.jsx: owner / admin edits every detail of a task.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { patchTask } from "../../utils/tasksApi.js";
import { FREQS, PRIORITIES, todayYmd } from "./taskFmt.js";
import TaskFiles from "./TaskFiles.jsx";
import "../sales/sales-threads.css";
import "./tasks.css";

export default function TaskEditSheet({ token, task, files = [], meta, onClose, onSaved }) {
    const today = todayYmd();
    const initial = {
        title: task.title, description: task.description, priority: task.priority, typeId: task.typeId || "",
        statusId: task.statusId || "", assignedTo: task.assigneeId, frequency: task.frequency,
        startDate: task.startDate, dueDate: task.dueDate || "", nextReviewAt: task.nextReviewAt || "",
    };
    const [f, setF] = useState(initial);
    const [att, setAtt] = useState({ list: files, uploading: false, failed: false });
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const set = (k, v) => { setF((s) => ({ ...s, [k]: v })); setErr(""); };
    const one = f.frequency === "one_time";

    useEffect(() => {
        const k = (e) => { if (e.key === "Escape" && !busy) onClose(); };
        document.addEventListener("keydown", k);
        return () => document.removeEventListener("keydown", k);
    }, [busy, onClose]);

    const save = async () => {
        if (f.title.trim().length < 2) return setErr("Give the task a title.");
        if (att.uploading) return setErr("Wait for the files to finish uploading.");
        if (att.failed) return setErr("Remove the file that failed to upload.");
        if (one && !f.dueDate) return setErr("Choose the due date.");

        const patch = {};
        Object.keys(initial).forEach((k) => { if (f[k] !== initial[k]) patch[k] = f[k]; });
        if (one) delete patch.nextReviewAt; else delete patch.dueDate;
        if ("typeId" in patch) patch.typeId = patch.typeId || null;
        if ("statusId" in patch) patch.statusId = patch.statusId || null;
        if (att.list.map((a) => a.path).join() !== files.map((a) => a.path).join()) patch.attachments = att.list;
        if (!Object.keys(patch).length) return onClose();

        setBusy(true);
        const res = await patchTask(token, task.id, patch);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't save the changes.");
        onSaved(res);
    };

    const select = (key, label, options) => (
        <div className="st-f">
            <label htmlFor={`te-${key}`}>{label}</label>
            <select id={`te-${key}`} className="st-in" value={f[key]} onChange={(e) => set(key, e.target.value)}>
                {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
        </div>
    );
    const date = (key, label, min) => (
        <div className="st-f">
            <label htmlFor={`te-${key}`}>{label}</label>
            <input id={`te-${key}`} type="date" className="st-in" min={min} value={f[key]} onChange={(e) => set(key, e.target.value)} />
        </div>
    );

    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
            <div className="st-sheet tk-sheet" role="dialog" aria-modal="true" aria-label="Edit task">
                <div className="st-sh-h">
                    <div><h2>Edit task</h2><p>Every change is recorded in the task thread.</p></div>
                    <button type="button" className="st-ib" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
                </div>
                <div className="st-sh-b">
                    <div className="st-f"><label htmlFor="te-title">Title</label>
                        <input id="te-title" className="st-in tk-title-in" maxLength={120} value={f.title} onChange={(e) => set("title", e.target.value)} /></div>
                    <div className="st-f"><label htmlFor="te-desc">Description</label>
                        <textarea id="te-desc" className="st-in" rows={4} maxLength={4000} value={f.description} onChange={(e) => set("description", e.target.value)} /></div>
                    <TaskFiles token={token} initial={files} onChange={setAtt} />
                    <div className="st-two">
                        {select("typeId", "Task type", [["", "No type"], ...meta.types.map((t) => [t.id, t.name])])}
                        {select("statusId", "Status", [["", "No status"], ...meta.statuses.map((s) => [s.id, s.name])])}
                    </div>
                    <div className="st-two">
                        {select("assignedTo", "Assigned to", meta.people.map((p) => [p.userId, p.name]))}
                        {select("frequency", "Frequency", FREQS)}
                    </div>
                    <div className="st-two">
                        {date("startDate", "Start date", today)}
                        {one ? date("dueDate", "Due date", f.startDate) : date("nextReviewAt", "Next review", today)}
                    </div>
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
                    <button type="button" className="st-btn pri" disabled={busy || att.uploading} onClick={save}>{busy && <Loader2 size={16} className="st-spin" />}Save changes</button>
                </div>
            </div>
        </div>,
        document.body,
    );
}