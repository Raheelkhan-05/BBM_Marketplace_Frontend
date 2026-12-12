// src/components/tasks/TaskCatalogManager.jsx
// ADMIN ONLY: create / rename / recolour / delete the company's task types and task statuses.
import { useRef, useEffect, useState } from "react";
import { AlertTriangle, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Sheet, Swatches, PALETTE, cleanName, sameName } from "../sales/lists/ListUi.jsx";
import { createCatalog, patchCatalog, deleteCatalog } from "../../utils/tasksApi.js";
import "../sales/sales-lists.css";

function Form({ initial, items, busy, error, onSave, onCancel }) {
    const [name, setName] = useState(initial.name || "");
    const [color, setColor] = useState(initial.color || PALETTE[0]);
    const ref = useRef(null);
    useEffect(() => { ref.current?.focus(); }, []);
    const clean = cleanName(name);
    const dup = !!clean && items.some((x) => x.id !== initial.id && sameName(x.name, clean));
    const submit = () => { if (clean && !dup && !busy) onSave({ name: clean, color }); };
    return (
        <div className="lx-form">
            <input ref={ref} className="lx-in" value={name} maxLength={40} aria-label="Name" placeholder="Name"
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); if (e.key === "Escape") onCancel(); }} />
            {dup && <div className="lx-alert warn"><AlertTriangle size={16} /><span>“{clean}” already exists.</span></div>}
            <Swatches value={color} onChange={setColor} />
            {error && <div className="lx-alert err" role="alert"><AlertTriangle size={16} /><span>{error}</span></div>}
            <div className="lx-form-a">
                <button type="button" className="lx-btn" onClick={onCancel} disabled={busy}>Cancel</button>
                <button type="button" className="lx-btn pri" onClick={submit} disabled={!clean || dup || busy}>{busy && <Loader2 size={15} className="lx-spin" />}Save</button>
            </div>
        </div>
    );
}

export default function TaskCatalogManager({ token, meta, initialTab = "types", onClose }) {
    const [tab, setTab] = useState(initialTab);
    const [edit, setEdit] = useState(null);   // {} = new, { id } = existing
    const [del, setDel] = useState(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const items = tab === "types" ? meta.types : meta.statuses;
    const noun = tab === "types" ? "type" : "status";

    const stop = () => { setEdit(null); setErr(""); };
    const save = async (v) => {
        setBusy(true); setErr("");
        const res = edit.id ? await patchCatalog(token, tab, edit.id, v) : await createCatalog(token, tab, v);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't save.");
        await meta.refresh(); stop();
    };
    const remove = async () => {
        setBusy(true);
        const res = await deleteCatalog(token, tab, del);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't delete.");
        await meta.refresh(); setDel(null); setErr("");
    };

    return (
        <Sheet className="lx-manager" onClose={onClose} title="Task types & statuses"
            subtitle="Everyone in your company uses these. Only admins can change them."
            footer={<div className="lx-foot-r"><button type="button" className="lx-btn pri" onClick={() => { setEdit({}); setErr(""); }}><Plus size={15} />New {noun}</button></div>}>
            <div className="lx-tabs" role="tablist">
                {[["types", "Types"], ["statuses", "Statuses"]].map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); stop(); setDel(null); }}>{l}</button>
                ))}
            </div>
            <p className="lx-hint">
                {tab === "types"
                    ? "A type says what kind of task it is (e.g. Follow-up, Payment, Meeting). The person creating a task picks one."
                    : "A status is set by hand on a task by its owner (e.g. Waiting on customer, In review). Nothing is changed automatically."}
            </p>

            {edit && !edit.id && <Form initial={{}} items={items} busy={busy} error={err} onSave={save} onCancel={stop} />}
            {!items.length && !edit && <div className="lx-blank"><b>No {noun}s yet</b><span>Tap “New {noun}” to create the first one.</span></div>}

            <div className="lx-msec">
                <ul>
                    {items.map((it) => (
                        <li key={it.id}>
                            {edit?.id === it.id ? (
                                <Form initial={it} items={items} busy={busy} error={err} onSave={save} onCancel={stop} />
                            ) : (
                                <>
                                    <div className="lx-mrow" style={{ "--lc": it.color }}>
                                        <i className="lx-dot" aria-hidden="true" />
                                        <span className="lx-mrow-n">{it.name}</span>
                                        <span className="lx-mrow-a">
                                            <button type="button" aria-label={`Edit ${it.name}`} onClick={() => { setEdit({ id: it.id }); setDel(null); setErr(""); }}><Pencil size={15} /></button>
                                            <button type="button" aria-label={`Delete ${it.name}`} onClick={() => setDel(it.id)}><Trash2 size={15} /></button>
                                        </span>
                                    </div>
                                    {del === it.id && (
                                        <div className="lx-askbox" role="alertdialog">
                                            <p><AlertTriangle size={15} />Delete “{it.name}” for the whole company? Tasks using it stay, but lose this {noun}.</p>
                                            {err && <p>{err}</p>}
                                            <div>
                                                <button type="button" className="lx-btn" onClick={() => setDel(null)}>Keep</button>
                                                <button type="button" className="lx-btn bad" disabled={busy} onClick={remove}>{busy && <Loader2 size={15} className="lx-spin" />}Delete</button>
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            </div>
        </Sheet>
    );
}