// src/components/sales/lists/ListUi.jsx: shared pieces for the lists feature (self-contained, `lx-` styles only).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export const PALETTE = ["#114072", "#0B7285", "#12794A", "#7A3EB1", "#d2462b", "#b7791f", "#c2410c", "#be185d", "#475569"];

export const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim();
export const sameName = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();

// A coloured list pill. With onClick it is a toggle button, without it a static label.
export function ListChip({ l, on, onClick, count, small, title }) {
    const style = { "--lc": l.color || "#114072" };
    const inner = (<><i className="lx-dot" aria-hidden="true" />{l.name}{count != null && <span className="n">{count}</span>}</>);
    const tip = title || (l.groupName ? `${l.groupName} · ${l.name}` : l.name);
    if (onClick) {
        return <button type="button" className={`lx-chip${on ? " on" : ""}${small ? " sm" : ""}`} style={style} aria-pressed={!!on} title={tip} onClick={onClick}>{inner}</button>;
    }
    return <span className={`lx-chip static${small ? " sm" : ""}`} style={style} title={tip}>{inner}</span>;
}

export function Swatches({ value, onChange }) {
    return (
        <div className="lx-sw" role="group" aria-label="Colour">
            {PALETTE.map((c) => {
                const on = String(value).toLowerCase() === c.toLowerCase();
                return <button key={c} type="button" className={`lx-sw-b${on ? " on" : ""}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={on} onClick={() => onChange(c)} />;
            })}
        </div>
    );
}

// Bottom sheet on phones, centred dialog on larger screens.
export function Sheet({ title, subtitle, onClose, children, footer, className = "" }) {
    const [out, setOut] = useState(false);
    const closing = useRef(false);
    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true; setOut(true); setTimeout(onClose, 150);
    }, [onClose]);
    useEffect(() => {
        const k = (e) => { if (e.key === "Escape") close(); };
        document.addEventListener("keydown", k);
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
    }, [close]);
    return createPortal(
        <div className={`lx-ov${out ? " out" : ""}`} data-lenis-prevent onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className={`lx-sheet ${className}`} role="dialog" aria-modal="true" aria-label={title}>
                <header className="lx-sh-h">
                    <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
                    <button type="button" className="lx-x" aria-label="Close" onClick={close}><X size={18} /></button>
                </header>
                <div className="lx-sh-b" data-lenis-prevent>{children}</div>
                {footer && <footer className="lx-sh-f">{footer}</footer>}
            </div>
        </div>,
        document.body,
    );
}