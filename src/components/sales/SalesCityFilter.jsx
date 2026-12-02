// Multi-select city filter for the enquiries list.
// value: array of city names ("__none" = enquiries without a city). options: [{ name, count }].
import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, ChevronDown, Search, X, Check } from "lucide-react";
import "./sales-city.css";

export const NO_CITY = "__none";
const key = (s) => String(s).toLowerCase();

export default function SalesCityFilter({ value, onChange, options, noneCount }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState("");
    const wrap = useRef(null);
    const selected = useMemo(() => new Set(value.map(key)), [value]);

    useEffect(() => {
        if (!open) return undefined;
        const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
        const esc = (e) => { if (e.key === "Escape") setOpen(false); };
        document.addEventListener("pointerdown", away);
        document.addEventListener("keydown", esc);
        return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
    }, [open]);

    useEffect(() => { if (!open) setQ(""); }, [open]);

    const term = q.trim().toLowerCase();
    const shown = useMemo(() => (term ? options.filter((o) => o.name.toLowerCase().includes(term)) : options), [options, term]);
    const showNone = !term && noneCount > 0;

    const toggle = (name) => {
        const k = key(name);
        onChange(selected.has(k) ? value.filter((v) => key(v) !== k) : [...value, name]);
    };
    const labelOf = (v) => (v === NO_CITY ? "No city set" : v);
    const countOf = (v) => (v === NO_CITY ? noneCount : options.find((o) => key(o.name) === key(v))?.count);

    return (
        <div className="ct-row" role="group" aria-label="Filter by city">
            <div className="ct-wrap" ref={wrap}>
                <button type="button" className={`sh-chip ct-trig${value.length ? " on" : ""}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
                    <MapPin size={14} aria-hidden="true" />
                    {value.length ? "Cities" : "Any city"}
                    {value.length > 0 && <span className="n">{value.length}</span>}
                    <ChevronDown size={14} className={open ? "up" : ""} aria-hidden="true" />
                </button>

                {open && (
                    <div className="ct-pop" role="dialog" aria-label="Choose cities">
                        <label className="ct-srch">
                            <Search size={15} aria-hidden="true" />
                            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search city" aria-label="Search city" />
                        </label>
                        <ul className="ct-list">
                            {shown.map((o) => (
                                <li key={o.name}>
                                    <label className={`ct-opt${selected.has(key(o.name)) ? " on" : ""}`}>
                                        <input type="checkbox" checked={selected.has(key(o.name))} onChange={() => toggle(o.name)} />
                                        <span className="ct-box" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
                                        <span className="ct-nm">{o.name}</span>
                                        <span className="ct-ct">{o.count}</span>
                                    </label>
                                </li>
                            ))}
                            {showNone && (
                                <li>
                                    <label className={`ct-opt${selected.has(NO_CITY) ? " on" : ""}`}>
                                        <input type="checkbox" checked={selected.has(NO_CITY)} onChange={() => toggle(NO_CITY)} />
                                        <span className="ct-box" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
                                        <span className="ct-nm mute">No city set</span>
                                        <span className="ct-ct">{noneCount}</span>
                                    </label>
                                </li>
                            )}
                            {!shown.length && !showNone && (
                                <li className="ct-empty">
                                    {term ? "No city matches your search." : "No cities yet. Add a city when you create an enquiry or on the Customers page."}
                                </li>
                            )}
                        </ul>
                        <div className="ct-foot">
                            <button type="button" className="ct-lnk" disabled={!value.length} onClick={() => onChange([])}>Clear</button>
                            <button type="button" className="ct-done" onClick={() => setOpen(false)}>Done</button>
                        </div>
                    </div>
                )}
            </div>

            {value.map((v) => (
                <button key={v} type="button" className="sh-chip on ct-sel" onClick={() => toggle(v)} aria-label={`Remove ${labelOf(v)} filter`}>
                    <MapPin size={13} aria-hidden="true" />{labelOf(v)}
                    {countOf(v) != null && <span className="n">{countOf(v)}</span>}
                    <X size={13} aria-hidden="true" />
                </button>
            ))}
            {value.length > 1 && <button type="button" className="ct-lnk" onClick={() => onChange([])}>Clear all</button>}
        </div>
    );
}