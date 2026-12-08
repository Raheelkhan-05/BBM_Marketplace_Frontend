// ExtParts.jsx — small shared pieces for the "Grow beyond BBM" screens.
import { ChevronDown } from "lucide-react";
import { qtyText } from "./extHelpers.js";

export function SecHead({ n, title, hint }) {
    return (
        <div className="ps-sec-h">
            <span className="ps-n" aria-hidden="true">{n}</span>
            <div><h3>{title}</h3>{hint ? <p>{hint}</p> : null}</div>
        </div>
    );
}

export function Expander({ icon: Icon, title, children }) {
    return (
        <details className="ps-exp">
            <summary><span>{Icon ? <Icon size={16} aria-hidden="true" /> : null} {title}</span><ChevronDown size={18} className="ps-chev" aria-hidden="true" /></summary>
            <div className="ps-exp-body">{children}</div>
        </details>
    );
}

export function Chip({ on, onClick, children, disabled }) {
    return (
        <button type="button" className="ex-chip" aria-pressed={!!on} disabled={disabled} onClick={onClick}>{children}</button>
    );
}

export function StickyBar({ summary, sub, label, disabled, onClick }) {
    return (
        <div className="ad-sticky">
            <div><b>{summary}</b>{sub && <small>{sub}</small>}</div>
            <button type="button" className="ad-btn primary" disabled={disabled} onClick={onClick}>{label}</button>
        </div>
    );
}

// Two-part bar: how much of the price is ad spend and how much is BBM's service fee.
export function PriceBar({ feeShare }) {
    const fee = Math.min(100, Math.max(0, Number(feeShare) || 0));
    return (
        <div className="ex-bar-wrap">
            <div className="ex-bar" role="img" aria-label={`About ${100 - fee} percent ad budget and ${fee} percent BBM service fee`}>
                <i className="ad" style={{ width: `${100 - fee}%` }} />
                <i className="fee" style={{ width: `${fee}%` }} />
            </div>
            <ul className="ex-legend">
                <li><i className="ad" />Ad budget, paid to Meta or Google · about {100 - fee}%</li>
                <li><i className="fee" />BBM service fee · about {fee}%</li>
            </ul>
        </div>
    );
}

export function QtyChips({ choices, value, label, onChange }) {
    return (
        <div className="ad-chips" role="group" aria-label="Quick choices">
            {choices.map((v) => (
                <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{qtyText(v, label)}</button>
            ))}
        </div>
    );
}