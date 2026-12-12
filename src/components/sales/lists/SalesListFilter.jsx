// src/components/sales/lists/SalesListFilter.jsx
// Compact list filter. A single "Filter by list" button opens a searchable panel where every group is a wrapped grid
// (no horizontal scrolling). Desktop: popover under the button. Phones: constant-height bottom sheet (thumb friendly)
// that lifts above the on-screen keyboard. Selected lists show as removable chips beside the button (any-of filter).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Tags, Settings2, Plus, ChevronDown, Search, X, Check } from "lucide-react";
import { ListChip, cleanName } from "./ListUi.jsx";

const SEARCH_FROM = 8;     // show the search box once there are this many lists
const MAX_INLINE = 3;      // selected chips shown beside the button before collapsing to "+N"
const PANEL_W = 640;
const DESKTOP_MIN = 640;   // below this width the panel is a bottom sheet
const LEAVE_MS = 200;      // must match the exit animation length in CSS
const SHEET_VH = 0.72;     // sheet height as a share of the viewport
const SHEET_MAX = 560;     // px

export default function SalesListFilter({ groups, lists, value, onChange, onManage, readOnly = false, ready = true }) {
    const [mounted, setMounted] = useState(false);   // panel exists in the DOM
    const [leaving, setLeaving] = useState(false);   // exit animation is playing
    const [term, setTerm] = useState("");
    const [pos, setPos] = useState(null);            // null = bottom-sheet layout (phones)
    const [sheet, setSheet] = useState(null);        // { bottom, height } keyboard-aware sheet geometry
    const btnRef = useRef(null);
    const panelRef = useRef(null);
    const searchRef = useRef(null);
    const leaveT = useRef(0);
    const mountedRef = useRef(false);
    mountedRef.current = mounted;

    const open = mounted && !leaving;

    const on = useMemo(() => new Set(value), [value]);
    const known = useMemo(() => new Set(groups.map((g) => g.id)), [groups]);
    const groupName = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);

    const toggle = (id) => onChange(on.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    const clearGroup = (ids) => onChange(value.filter((v) => !ids.includes(v)));

    const q = cleanName(term).toLowerCase();
    const matches = (l, gName = "") => !q || l.name.toLowerCase().includes(q) || gName.toLowerCase().includes(q);

    const loose = lists.filter((l) => (!l.groupId || !known.has(l.groupId)) && matches(l));
    const segs = groups
        .map((g) => ({ g, all: lists.filter((l) => l.groupId === g.id), items: lists.filter((l) => l.groupId === g.id && matches(l, g.name)) }))
        .filter((s) => s.items.length);
    const visible = [...loose, ...segs.flatMap((s) => s.items)];

    const selected = lists.filter((l) => on.has(l.id)).map((l) => ({ ...l, groupName: groupName.get(l.groupId) || "" }));
    const shown = selected.slice(0, MAX_INLINE);
    const hidden = selected.length - shown.length;

    const openPanel = useCallback(() => {
        clearTimeout(leaveT.current);
        setLeaving(false);
        setMounted(true);
    }, []);

    // Plays the exit animation, then unmounts.
    const close = useCallback(() => {
        if (!mountedRef.current) return;
        setLeaving(true);
        clearTimeout(leaveT.current);
        leaveT.current = setTimeout(() => { setMounted(false); setLeaving(false); setTerm(""); }, LEAVE_MS);
    }, []);

    useEffect(() => () => clearTimeout(leaveT.current), []);

    // Desktop: position the popover under the button (fixed, so no parent overflow can clip it).
    // Phones: pos stays null and the bottom-sheet layout is used.
    const place = useCallback(() => {
        if (window.innerWidth < DESKTOP_MIN || !btnRef.current) { setPos(null); return; }
        const r = btnRef.current.getBoundingClientRect();
        const width = Math.min(PANEL_W, window.innerWidth - 16);
        const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
        const top = r.bottom + 6;
        setPos({ left, top, width, maxHeight: Math.max(240, window.innerHeight - top - 12) });
    }, []);

    useLayoutEffect(() => {
        if (!mounted) return undefined;
        place();
        const onScroll = (e) => { if (!panelRef.current?.contains(e.target)) place(); };   // ignore scrolling inside the panel
        window.addEventListener("resize", place);
        window.addEventListener("scroll", onScroll, true);
        return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", onScroll, true); };
    }, [mounted, place]);

    // Phones: keep the sheet a constant height and lift it above the on-screen keyboard.
    useLayoutEffect(() => {
        if (!mounted || pos) { setSheet(null); return undefined; }
        const vv = window.visualViewport;
        if (!vv) { setSheet(null); return undefined; }
        const update = () => {
            const bottom = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
            const height = Math.round(Math.min(window.innerHeight * SHEET_VH, SHEET_MAX, vv.height - 12));
            setSheet((p) => (p && p.bottom === bottom && p.height === height ? p : { bottom, height }));
        };
        update();
        vv.addEventListener("resize", update);
        vv.addEventListener("scroll", update);
        return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
    }, [mounted, pos]);

    // Lock page scroll behind the phone sheet.
    useEffect(() => {
        if (!mounted || pos) return undefined;
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { document.body.style.overflow = prev; };
    }, [mounted, pos]);

    useEffect(() => {
        if (!mounted) return undefined;
        const down = (e) => {
            if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
            close();
        };
        const key = (e) => { if (e.key === "Escape") { close(); btnRef.current?.focus(); } };
        document.addEventListener("mousedown", down);
        document.addEventListener("keydown", key);
        return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
    }, [mounted, close]);

    // Auto-focus the search box on desktop only. On phones it would open the keyboard immediately.
    useEffect(() => {
        if (open && window.innerWidth >= DESKTOP_MIN) searchRef.current?.focus();
    }, [open]);

    if (!ready) return null;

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

    const opt = (l) => {
        const sel = on.has(l.id);
        return (
            <button key={l.id} type="button" role="checkbox" aria-checked={sel}
                className={`lx-f-opt${sel ? " on" : ""}`} style={{ "--lc": l.color || "#114072" }} title={l.name}
                onClick={() => toggle(l.id)}>
                <span className="lx-f-mark" aria-hidden="true">{sel && <Check size={12} strokeWidth={3} />}</span>
                <i className="lx-dot" aria-hidden="true" />
                <span className="lx-f-name">{l.name}</span>
                <span className="lx-f-count">{l.count}</span>
            </button>
        );
    };

    const panelStyle = pos
        ? { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }
        : (sheet ? { bottom: sheet.bottom, height: sheet.height } : undefined);

    const panel = mounted && createPortal(
        <>
            {!pos && <div className={`lx-f-backdrop${leaving ? " leaving" : ""}`} onMouseDown={close} onTouchStart={close} />}
            <div ref={panelRef} className={`lx-f-panel${pos ? " pop" : " sheet"}${leaving ? " leaving" : ""}`}
                role="dialog" aria-label="Filter by list" style={panelStyle}>
                {!pos && <span className="lx-f-grab" aria-hidden="true" />}
                <div className="lx-f-top">
                    {lists.length >= SEARCH_FROM ? (
                        <div className="lx-f-search">
                            <Search size={15} aria-hidden="true" />
                            <input ref={searchRef} className="lx-in" value={term} maxLength={40} placeholder="Search lists or groups"
                                aria-label="Search lists" enterKeyHint="search"
                                onChange={(e) => setTerm(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter" && visible.length === 1) { toggle(visible[0].id); } }} />
                            {term && <button type="button" className="lx-f-sx" aria-label="Clear search" onClick={() => { setTerm(""); searchRef.current?.focus(); }}><X size={15} /></button>}
                        </div>
                    ) : <strong className="lx-f-title">Filter by list</strong>}
                    <button type="button" className="lx-f-link" disabled={!value.length} onClick={() => onChange([])}>Clear all</button>
                </div>

                <div className="lx-f-body" data-lenis-prevent>
                    {loose.length > 0 && (
                        <section className="lx-f-sec">
                            {segs.length > 0 && <h3><span>Lists</span></h3>}
                            <div className="lx-f-grid">{loose.map(opt)}</div>
                        </section>
                    )}
                    {segs.map(({ g, all, items }) => {
                        const n = all.filter((l) => on.has(l.id)).length;
                        return (
                            <section className="lx-f-sec" key={g.id} aria-label={g.name}>
                                <h3>
                                    <span>{g.name}<small>Pick one</small></span>
                                    {n > 0 && (
                                        <span className="lx-f-gsel">
                                            {n} selected
                                            <button type="button" className="lx-f-link" onClick={() => clearGroup(all.map((l) => l.id))}>Clear</button>
                                        </span>
                                    )}
                                </h3>
                                <div className="lx-f-grid">{items.map(opt)}</div>
                            </section>
                        );
                    })}
                    {q && !visible.length && <p className="lx-hint lx-f-none">No list or group matches “{cleanName(term)}”.</p>}
                </div>

                <div className="lx-f-foot">
                    <span>{value.length ? `${value.length} selected` : "Showing all enquiries"}</span>
                    <button type="button" className="lx-btn pri" onClick={close}>Done</button>
                </div>
            </div>
        </>,
        document.body,
    );

    return (
        <div className="lx-filter lx-f" role="group" aria-label="Filter by list">
            <span className="lx-lead"><Tags size={14} aria-hidden="true" />Lists</span>

            <button ref={btnRef} type="button" className={`lx-f-btn${open || value.length ? " on" : ""}`}
                aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : openPanel())}>
                {value.length ? "Lists" : "Filter by list"}
                {value.length > 0 && <span className="lx-f-badge">{value.length}</span>}
                <ChevronDown size={15} aria-hidden="true" className={open ? "up" : ""} />
            </button>

            {shown.map((l) => <ListChip key={l.id} l={l} on small title={`Remove filter: ${l.groupName ? `${l.groupName} · ` : ""}${l.name}`} onClick={() => toggle(l.id)} />)}
            {hidden > 0 && <button type="button" className="lx-f-more" onClick={openPanel}>+{hidden} more</button>}
            {value.length > 0 && <button type="button" className="lx-f-link" onClick={() => onChange([])}>Clear</button>}

            {!readOnly && (
                <button type="button" className="lx-manage" onClick={onManage} aria-label="Manage lists">
                    <Settings2 size={15} aria-hidden="true" /><span>Manage</span>
                </button>
            )}
            {panel}
        </div>
    );
}