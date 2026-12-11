// src/components/sales/lists/SalesListManager.jsx
// ADMIN ONLY. Manage the company's lists + groups (create, rename, recolour, regroup, delete) and read the history.
// Every salesperson in the company uses these lists to tag the enquiries they own.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, FolderPlus, History, Info, ListChecks, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Sheet, Swatches, PALETTE, cleanName, sameName } from "./ListUi.jsx";
import { clock, dayLabel } from "../salesThreadFmt.js";

function ItemForm({ kind, initial, groups, lists, count = 0, busy, error, onSave, onCancel }) {
    const [name, setName] = useState(initial.name || "");
    const [color, setColor] = useState(initial.color || PALETTE[0]);
    const [groupId, setGroupId] = useState(initial.groupId || "");
    const ref = useRef(null);
    useEffect(() => { ref.current?.focus(); }, []);

    const clean = cleanName(name);
    const pool = kind === "group" ? groups : lists;
    const dup = !!clean && pool.some((x) => x.id !== initial.id && sameName(x.name, clean));
    const regroup = kind === "list" && initial.id && count > 0 && (groupId || "") !== (initial.groupId || "") && !!groupId;
    const submit = () => { if (clean && !dup && !busy) onSave({ name: clean, color, groupId: groupId || null }); };

    return (
        <div className="lx-form">
            <input ref={ref} className="lx-in" value={name} maxLength={40} aria-label="Name"
                placeholder={kind === "group" ? "Group name, e.g. Stars" : "List name, e.g. Follow up"}
                onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); if (e.key === "Escape") onCancel(); }} />
            {dup && <div className="lx-alert warn"><AlertTriangle size={16} /><span>Your company already has a {kind} named “{clean}”.</span></div>}
            <Swatches value={color} onChange={setColor} />
            {kind === "list" && (
                <>
                    <label className="lx-lab" htmlFor="lx-fg">Group <i>(optional)</i></label>
                    <select id="lx-fg" className="lx-in" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                        <option value="">No group</option>
                        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                    <p className="lx-help"><Info size={13} />{groupId
                        ? "An enquiry can be in only one list of this group."
                        : "An enquiry can be in as many ungrouped lists as you like."}</p>
                    {regroup && (
                        <div className="lx-alert warn"><AlertTriangle size={16} />
                            <span>If an enquiry in this list is already in another list of that group, the move is blocked and you'll be told which.</span>
                        </div>
                    )}
                </>
            )}
            {error && <div className="lx-alert err" role="alert"><AlertTriangle size={16} /><span>{error}</span></div>}
            <div className="lx-form-a">
                <button type="button" className="lx-btn" onClick={onCancel} disabled={busy}>Cancel</button>
                <button type="button" className="lx-btn pri" onClick={submit} disabled={!clean || dup || busy}>{busy && <Loader2 size={15} className="lx-spin" />}Save</button>
            </div>
        </div>
    );
}

/* ------------------------------ history ------------------------------ */
const B = ({ children }) => <b>{children}</b>;

function Line({ e }) {
    const m = e.meta || {};
    switch (e.action) {
        case "enquiry_added": return <>added <B>{e.enquiryLabel}</B> to <B>{e.listName}</B></>;
        case "enquiry_removed": return <>removed <B>{e.enquiryLabel}</B> from <B>{e.listName}</B></>;
        case "enquiry_moved": return <>moved <B>{e.enquiryLabel}</B> from <B>{e.fromListName}</B> to <B>{e.listName}</B></>;
        case "list_created": return <>created the list <B>{e.listName}</B>{e.groupName ? <> in <B>{e.groupName}</B></> : null}</>;
        case "list_renamed": return <>renamed the list <B>{m.from}</B> to <B>{m.to}</B></>;
        case "list_recolored": return <>changed the colour of <B>{e.listName}</B></>;
        case "list_moved_group": return <>moved <B>{e.listName}</B> from {m.fromGroup ? <B>{m.fromGroup}</B> : "no group"} to {m.toGroup ? <B>{m.toGroup}</B> : "no group"}</>;
        case "list_deleted": return <>deleted the list <B>{e.listName}</B>{m.enquiries ? <> ({m.enquiries} enquir{m.enquiries === 1 ? "y" : "ies"} untagged)</> : null}</>;
        case "group_created": return <>created the group <B>{e.groupName}</B></>;
        case "group_renamed": return <>renamed the group <B>{m.from}</B> to <B>{m.to}</B></>;
        case "group_deleted": return <>deleted the group <B>{e.groupName}</B>{m.lists ? <> ({m.lists} list{m.lists === 1 ? "" : "s"} kept, now ungrouped)</> : null}</>;
        default: return <>{e.action}</>;
    }
}

// load({ listId, before, limit }) -> { success, events, hasMore, next }
export function SalesListHistory({ load, lists = [], listId = "", onListChange, showActor = false }) {
    const [events, setEvents] = useState([]);
    const [more, setMore] = useState({ has: false, next: null });
    const [loading, setLoading] = useState(true);
    const [err, setErr] = useState("");
    const seq = useRef(0);

    const run = useCallback(async (append, before) => {
        const my = ++seq.current;
        setLoading(true); setErr("");
        const res = await load({ listId, before, limit: 30 });
        if (my !== seq.current) return;
        setLoading(false);
        if (!res.success) return setErr(res.message || "Couldn't load the history.");
        setEvents((p) => (append ? [...p, ...res.events] : res.events));
        setMore({ has: !!res.hasMore, next: res.next });
    }, [load, listId]);
    useEffect(() => { run(false); }, [run]);

    let last = "";
    return (
        <div className="lx-hist">
            {onListChange && (
                <select className="lx-in" value={listId} onChange={(e) => onListChange(e.target.value)} aria-label="Filter history by list">
                    <option value="">All activity</option>
                    {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
            )}
            {err && <div className="lx-alert err" role="alert"><AlertTriangle size={16} /><span>{err}</span></div>}
            {!loading && !err && !events.length && <p className="lx-hint">Nothing recorded yet.</p>}
            <ul>
                {events.map((e) => {
                    const day = dayLabel(e.createdAt); const head = day !== last; last = day;
                    return (
                        <li key={e.id}>
                            {head && <h4>{day}</h4>}
                            <p><time>{clock(e.createdAt)}</time><span>{showActor ? <B>{e.actorName || "Someone"}</B> : <B>You</B>} <Line e={e} /></span></p>
                        </li>
                    );
                })}
            </ul>
            {loading && <p className="lx-hint"><Loader2 size={14} className="lx-spin" /> Loading…</p>}
            {more.has && !loading && <button type="button" className="lx-btn" onClick={() => run(true, more.next)}>Show older</button>}
        </div>
    );
}

/* ------------------------------ manager ------------------------------ */
// loadHistory({ listId, before, limit }) -> { success, events, hasMore, next }
export default function SalesListManager({ L, loadHistory, initialTab = "lists", onClose }) {
    const [tab, setTab] = useState(initialTab);
    const [edit, setEdit] = useState(null);       // { type: "list"|"group", id?, groupId? }
    const [del, setDel] = useState(null);         // { type, id }
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const [histList, setHistList] = useState("");

    const known = new Set(L.groups.map((g) => g.id));
    const loose = L.lists.filter((l) => !l.groupId || !known.has(l.groupId));
    const stop = () => { setEdit(null); setErr(""); };
    const finish = (res) => { setBusy(false); if (!res.success) { setErr(res.message || "Couldn't save."); return; } stop(); };

    const saveList = async (v) => {
        setBusy(true); setErr("");
        finish(edit.id
            ? await L.updateList(edit.id, { name: v.name, color: v.color, groupId: v.groupId })
            : await L.createList({ name: v.name, color: v.color, groupId: v.groupId || edit.groupId || null }));
    };
    const saveGroup = async (v) => {
        setBusy(true); setErr("");
        finish(edit.id ? await L.updateGroup(edit.id, { name: v.name, color: v.color }) : await L.createGroup({ name: v.name, color: v.color }));
    };
    const confirmDelete = async () => {
        setBusy(true);
        const res = del.type === "list" ? await L.removeList(del.id) : await L.removeGroup(del.id);
        setBusy(false);
        if (!res.success) return setErr(res.message || "Couldn't delete.");
        setDel(null); setErr("");
    };

    const askBox = (text) => (
        <div className="lx-askbox" role="alertdialog">
            <p><AlertTriangle size={15} />{text}</p>
            <div>
                <button type="button" className="lx-btn" onClick={() => setDel(null)}>Keep</button>
                <button type="button" className="lx-btn bad" disabled={busy} onClick={confirmDelete}>{busy && <Loader2 size={15} className="lx-spin" />}Delete</button>
            </div>
        </div>
    );

    const listRow = (l) => {
        if (edit?.type === "list" && edit.id === l.id) {
            return (
                <li key={l.id}>
                    <ItemForm kind="list" initial={{ id: l.id, name: l.name, color: l.color, groupId: l.groupId }} count={l.count}
                        groups={L.groups} lists={L.lists} busy={busy} error={err} onSave={saveList} onCancel={stop} />
                </li>
            );
        }
        const asking = del?.type === "list" && del.id === l.id;
        return (
            <li key={l.id}>
                <div className="lx-mrow" style={{ "--lc": l.color }}>
                    <i className="lx-dot" aria-hidden="true" />
                    <span className="lx-mrow-n">{l.name}</span>
                    <span className="lx-opt-c">{l.count}</span>
                    <span className="lx-mrow-a">
                        <button type="button" aria-label={`History of ${l.name}`} onClick={() => { setHistList(l.id); setTab("history"); }}><History size={15} /></button>
                        <button type="button" aria-label={`Edit ${l.name}`} onClick={() => { setEdit({ type: "list", id: l.id }); setDel(null); setErr(""); }}><Pencil size={15} /></button>
                        <button type="button" aria-label={`Delete ${l.name}`} onClick={() => setDel({ type: "list", id: l.id })}><Trash2 size={15} /></button>
                    </span>
                </div>
                {asking && askBox(l.count
                    ? `Delete “${l.name}” for the whole company? ${l.count} enquir${l.count === 1 ? "y" : "ies"} will be taken out of it. The enquiries themselves stay.`
                    : `Delete “${l.name}” for the whole company?`)}
            </li>
        );
    };

    return (
        <Sheet className="lx-manager" onClose={onClose} title="Company lists & groups" subtitle="Everyone in your company uses these lists. Only admins can change them."
            footer={tab === "lists" ? (
                <div className="lx-foot-r">
                    <button type="button" className="lx-btn" onClick={() => { setEdit({ type: "group" }); setErr(""); }}><FolderPlus size={15} />New group</button>
                    <button type="button" className="lx-btn pri" onClick={() => { setEdit({ type: "list" }); setErr(""); }}><Plus size={15} />New list</button>
                </div>
            ) : null}>
            <div className="lx-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === "lists"} className={tab === "lists" ? "on" : ""} onClick={() => setTab("lists")}><ListChecks size={15} />Lists</button>
                <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}><History size={15} />History</button>
            </div>

            {tab === "history" ? (
                <SalesListHistory load={loadHistory} lists={L.lists} listId={histList} onListChange={setHistList} showActor />
            ) : (
                <>
                    <p className="lx-hint">Your salespeople see these lists under “+ Add to list” on their enquiries. Use a <b>group</b> when an enquiry should be in only one of several lists, like 1★, 2★ and 3★ in “Stars”.</p>

                    {edit?.type === "group" && !edit.id && (
                        <ItemForm kind="group" initial={{}} groups={L.groups} lists={L.lists} busy={busy} error={err} onSave={saveGroup} onCancel={stop} />
                    )}
                    {edit?.type === "list" && !edit.id && !edit.groupId && (
                        <ItemForm kind="list" initial={{}} groups={L.groups} lists={L.lists} busy={busy} error={err} onSave={saveList} onCancel={stop} />
                    )}

                    {!L.lists.length && !L.groups.length && !edit && (
                        <div className="lx-blank"><b>No lists yet</b><span>Tap “New list” to create the first one for your team.</span></div>
                    )}

                    {loose.length > 0 && (
                        <div className="lx-msec">
                            {L.groups.length > 0 && <h3>Lists without a group</h3>}
                            <ul>{loose.map(listRow)}</ul>
                        </div>
                    )}

                    {L.groups.map((g) => {
                        const items = L.lists.filter((l) => l.groupId === g.id);
                        const editing = edit?.type === "group" && edit.id === g.id;
                        const asking = del?.type === "group" && del.id === g.id;
                        return (
                            <div className="lx-msec group" key={g.id}>
                                {editing ? (
                                    <ItemForm kind="group" initial={{ id: g.id, name: g.name, color: g.color }} groups={L.groups} lists={L.lists} busy={busy} error={err} onSave={saveGroup} onCancel={stop} />
                                ) : (
                                    <h3>
                                        <span>{g.name}<small>Pick one</small></span>
                                        <span className="lx-mrow-a">
                                            <button type="button" aria-label={`Add a list to ${g.name}`} onClick={() => { setEdit({ type: "list", groupId: g.id }); setErr(""); }}><Plus size={15} /></button>
                                            <button type="button" aria-label={`Edit ${g.name}`} onClick={() => { setEdit({ type: "group", id: g.id }); setDel(null); setErr(""); }}><Pencil size={15} /></button>
                                            <button type="button" aria-label={`Delete ${g.name}`} onClick={() => setDel({ type: "group", id: g.id })}><Trash2 size={15} /></button>
                                        </span>
                                    </h3>
                                )}
                                {asking && askBox(`Delete the group “${g.name}”? ${items.length ? `Its ${items.length} list${items.length === 1 ? "" : "s"} will stay, but ungrouped.` : "It has no lists."}`)}
                                {edit?.type === "list" && !edit.id && edit.groupId === g.id && (
                                    <ItemForm kind="list" initial={{ groupId: g.id }} groups={L.groups} lists={L.lists} busy={busy} error={err} onSave={saveList} onCancel={stop} />
                                )}
                                <ul>{items.map(listRow)}</ul>
                                {!items.length && !editing && <p className="lx-hint">No lists in this group yet.</p>}
                            </div>
                        );
                    })}
                    {err && !edit && <div className="lx-alert err" role="alert"><AlertTriangle size={16} /><span>{err}</span></div>}
                </>
            )}
        </Sheet>
    );
}