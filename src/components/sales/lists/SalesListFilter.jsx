// src/components/sales/lists/SalesListFilter.jsx
// One-tap list filter rail under the other filters. Chips are grouped by their group; several can be on at once (any of).
import { Tags, Settings2, Plus } from "lucide-react";
import { ListChip } from "./ListUi.jsx";

export default function SalesListFilter({ groups, lists, value, onChange, onManage, readOnly = false, ready = true }) {
    if (!ready) return null;
    const on = new Set(value);
    const toggle = (id) => onChange(on.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    const known = new Set(groups.map((g) => g.id));
    const loose = lists.filter((l) => !l.groupId || !known.has(l.groupId));
    const segs = groups.map((g) => ({ g, items: lists.filter((l) => l.groupId === g.id) })).filter((s) => s.items.length);

    if (!lists.length) {
        if (readOnly) return null;
        return (
            <div className="lx-filter">
                <button type="button" className="lx-empty" onClick={onManage}>
                    <Plus size={14} aria-hidden="true" />Create your first list to organise enquiries (like “Follow up”)
                </button>
            </div>
        );
    }

    return (
        <div className="lx-filter" role="group" aria-label="Filter by list">
            <span className="lx-lead"><Tags size={14} aria-hidden="true" />Lists</span>
            <div className="lx-rail">
                <button type="button" className={`lx-all${!value.length ? " on" : ""}`} aria-pressed={!value.length} onClick={() => onChange([])}>All</button>
                {loose.map((l) => <ListChip key={l.id} l={l} count={l.count} on={on.has(l.id)} onClick={() => toggle(l.id)} />)}
                {segs.map(({ g, items }) => (
                    <span className="lx-seg" key={g.id} role="group" aria-label={g.name}>
                        <i className="lx-seg-l">{g.name}</i>
                        {items.map((l) => <ListChip key={l.id} l={l} count={l.count} on={on.has(l.id)} onClick={() => toggle(l.id)} />)}
                    </span>
                ))}
            </div>
            {!readOnly && (
                <button type="button" className="lx-manage" onClick={onManage} aria-label="Manage lists">
                    <Settings2 size={15} aria-hidden="true" /><span>Manage</span>
                </button>
            )}
        </div>
    );
}