// src/components/tasks/TaskPeopleSheet.jsx: who is on the task (owner, assignee, collaborators) and their acceptance.
import { useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, UserPlus, X } from "lucide-react";
import { Avatar } from "../team/chat/ChatBits.jsx";
import { addTaskPerson, removeTaskPerson } from "../../utils/tasksApi.js";
import { dateTime } from "../sales/salesThreadFmt.js";
import "../sales/sales-threads.css";
import "../sales/sales-chat.css";
import "./tasks.css";

const ROLE = { owner: "Owner", assignee: "Assignee", collaborator: "Collaborator" };

export default function TaskPeopleSheet({ token, task, people, everyone, perms, meId, onChanged, onClose }) {
    const [busy, setBusy] = useState("");
    const [err, setErr] = useState("");
    const onTask = new Set(people.map((p) => p.userId));
    const cands = everyone.filter((p) => !onTask.has(p.userId));

    const run = async (uid, fn) => {
        setBusy(uid); setErr("");
        const r = await fn();
        setBusy("");
        if (!r.success) return setErr(r.message || "Something went wrong.");
        onChanged(r.participants, uid);
    };

    return createPortal(
        <div className="st-ov" data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="st-sheet" role="dialog" aria-modal="true" aria-label="People on this task">
                <div className="st-sh-h">
                    <div><h2>People on this task</h2><p>Everyone here can read and write in the thread.</p></div>
                    <button type="button" className="st-ib" aria-label="Close" onClick={onClose}><X size={18} /></button>
                </div>
                <div className="st-sh-b">
                    <ul className="sc-ppl">
                        {people.map((p) => {
                            const collab = p.role === "collaborator";
                            const canRemove = collab && (perms.canManage || p.userId === meId);
                            return (
                                <li key={p.userId}>
                                    <Avatar name={p.name} id={p.userId} size={34} />
                                    <span className="sc-ppl-t">
                                        <b>{p.name}{p.userId === meId ? " (you)" : ""}</b>
                                        <small>
                                            {p.isAssignee && p.isOwner ? "Owner and assignee" : p.isAssignee ? "Assignee" : ROLE[p.role]}
                                            {" · "}{p.acceptedAt ? `Accepted ${dateTime(p.acceptedAt)}` : "Pending acceptance"}
                                        </small>
                                    </span>
                                    {canRemove && (
                                        <button type="button" className="st-lnk" disabled={busy === p.userId} onClick={() => run(p.userId, () => removeTaskPerson(token, task.id, p.userId))}>
                                            {busy === p.userId ? "…" : p.userId === meId ? "Leave" : "Remove"}
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {perms.canAddPeople && (
                        <>
                            <p className="st-sec">Add a collaborator</p>
                            {cands.length === 0 ? <p className="st-hint">Everyone in your company is already on this task.</p> : (
                                <ul className="sc-ppl">
                                    {cands.map((c) => (
                                        <li key={c.userId}>
                                            <Avatar name={c.name} id={c.userId} size={34} />
                                            <span className="sc-ppl-t"><b>{c.name}</b></span>
                                            <button type="button" className="st-btn" disabled={busy === c.userId} onClick={() => run(c.userId, () => addTaskPerson(token, task.id, c.userId))}>
                                                {busy === c.userId ? <Loader2 size={14} className="st-spin" /> : <UserPlus size={14} />}Add
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}
                    {err && <p className="st-err" role="alert" style={{ marginTop: 10 }}>{err}</p>}
                </div>
            </div>
        </div>,
        document.body,
    );
}