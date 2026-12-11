// src/components/sales/lists/SalesListPicker.jsx
// "Add to list" for one enquiry or a selection. The lists come from the company (made by the admin),
// so this sheet only picks. Every tap saves instantly (optimistic). Lists inside a group behave like radio buttons.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Lock, Minus, Search, X } from "lucide-react";
import { Sheet, cleanName } from "./ListUi.jsx";
import { nextTags } from "../../../hooks/useSalesLists.js";

const SEARCH_FROM = 8;   // show the search box once there are this many lists

export default function SalesListPicker({ targets, skipped = 0, L, onApply, onClose }) {
    const { groups, lists } = L;
    const ids = useMemo(() => targets.map((t) => t.id), [targets]);
    const [tags, setTags] = useState(() => new Map(targets.map((t) => [t.id, t.listIds || []])));
    const [term, setTerm] = useState("");
    const [err, setErr] = useState("");
    const [note, setNote] = useState("");
    const noteT = useRef(0);
    useEffect(() => () => clearTimeout(noteT.current), []);

    const flash = (m) => { setNote(m); clearTimeout(noteT.current); noteT.current = setTimeout(() => setNote(""), 2200); };
    const q = cleanName(term).toLowerCase();
    const match = (l) => !q || l.name.toLowerCase().includes(q);

    const stateOf = (id) => {
        let n = 0;
        tags.forEach((arr) => { if (arr.includes(id)) n += 1; });
        return n === 0 ? "none" : n === ids.length ? "all" : "some";
    };

    // "Replaces 1★": which list of the same group the enquiry(ies) would leave.
    const replaces = (l, st) => {
        if (!l.groupId || st === "all") return "";
        const out = lists.filter((o) => o.groupId === l.groupId && o.id !== l.id && ids.some((id) => (tags.get(id) || []).includes(o.id)));
        return out.length ? `Replaces ${out.map((o) => o.name).join(", ")}` : "";
    };

    const many = ids.length > 1 ? ` (${ids.length} enquiries)` : "";

    const toggle = async (l) => {
        const st = stateOf(l.id);
        const add = st === "all" ? [] : [l.id];
        const remove = st === "all" ? [l.id] : [];
        const moved = replaces(l, st);
        const prev = tags;
        const next = new Map(prev);
        ids.forEach((id) => next.set(id, nextTags(prev.get(id), add, remove, L.get)));
        setTags(next); setErr("");
        const ok = await onApply(ids, add, remove);
        if (!ok) { setTags(prev); setErr("That change couldn't be saved, so it was undone. Please try again."); return; }
        flash(remove.length ? `Removed from “${l.name}”${many}` : `${moved ? "Moved to" : "Added to"} “${l.name}”${many}`);
    };

    const known = new Set(groups.map((g) => g.id));
    const loose = lists.filter((l) => (!l.groupId || !known.has(l.groupId)) && match(l));
    const segs = groups
        .map((g) => ({ g, items: lists.filter((l) => l.groupId === g.id && match(l)) }))
        .filter((s) => s.items.length);
    const one = targets.length === 1 ? targets[0] : null;

    const row = (l, exclusive) => {
        const st = stateOf(l.id);
        const hint = replaces(l, st);
        return (
            <button key={l.id} type="button" role="checkbox" aria-checked={st === "all" ? true : st === "some" ? "mixed" : false}
                className={`lx-opt ${st}${exclusive ? " excl" : ""}`} style={{ "--lc": l.color }} onClick={() => toggle(l)}>
                <span className="lx-mark" aria-hidden="true">
                    {st === "all" ? <Check size={13} strokeWidth={3} /> : st === "some" ? <Minus size={13} strokeWidth={3} /> : null}
                </span>
                <i className="lx-dot" aria-hidden="true" />
                <span className="lx-opt-t"><b>{l.name}</b>{hint && <small>{hint}</small>}</span>
                <span className="lx-opt-c">{l.count}</span>
            </button>
        );
    };

    return (
        <Sheet className="lx-picker" onClose={onClose}
            title={one ? "Add to list" : `Add ${targets.length} enquiries to a list`}
            subtitle={one ? [one.displayName, one.productName].filter(Boolean).join(" · ") : "Tap a list to add them all. Tap again to remove them all."}
            footer={(
                <>
                    {err && <div className="lx-alert err" role="alert"><AlertTriangle size={16} /><span>{err}</span></div>}
                    {!err && note && <div className="lx-alert ok" role="status" aria-live="polite"><CheckCircle2 size={16} /><span>{note}</span></div>}
                    <button type="button" className="lx-btn pri block" onClick={onClose}>Done</button>
                    <p className="lx-help" style={{ justifyContent: "center" }}><Lock size={13} />Lists are set up by your company admin.</p>
                </>
            )}>
            {skipped > 0 && (
                <div className="lx-alert warn"><AlertTriangle size={16} />
                    <span>{skipped} of the selected enquir{skipped === 1 ? "y is" : "ies are"} shared with you. Only the owner can put an enquiry in a list, so {skipped === 1 ? "it was" : "they were"} left out.</span>
                </div>
            )}

            {lists.length >= SEARCH_FROM && (
                <div className="lx-create" style={{ position: "relative" }}>
                    <input className="lx-in" value={term} maxLength={40} placeholder="Search lists" aria-label="Search lists"
                        enterKeyHint="search" style={{ paddingLeft: 34 }} onChange={(e) => setTerm(e.target.value)} />
                    <Search size={16} aria-hidden="true" style={{ position: "absolute", left: 11, top: 13, opacity: 0.55, pointerEvents: "none" }} />
                    {term && (
                        <button type="button" className="lx-x" aria-label="Clear search" onClick={() => setTerm("")}
                            style={{ position: "absolute", right: 4, top: 4 }}><X size={16} /></button>
                    )}
                </div>
            )}

            {!L.ready && !lists.length && <p className="lx-hint">Loading lists…</p>}

            {L.ready && !lists.length && (
                <div className="lx-blank">
                    <b>No lists yet</b>
                    <span>Your company admin creates the lists (like “Follow up” or 1★, 2★, 3★). Once they do, you can add enquiries here.</span>
                </div>
            )}

            {loose.length > 0 && <div className="lx-sec">{segs.length > 0 && <h3>Lists</h3>}{loose.map((l) => row(l, false))}</div>}
            {segs.map(({ g, items }) => (
                <div className="lx-sec" key={g.id}>
                    <h3><span>{g.name}<small>Pick one</small></span></h3>
                    {items.map((l) => row(l, true))}
                </div>
            ))}
            {q && !loose.length && !segs.length && lists.length > 0 && <p className="lx-hint">No list matches “{cleanName(term)}”.</p>}
        </Sheet>
    );
}