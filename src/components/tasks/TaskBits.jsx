// src/components/tasks/TaskBits.jsx: small shared pieces (chips, priority pill, toast).
import { useCallback, useEffect, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { PRIORITY_LABEL } from "./taskFmt.js";
import "./tasks.css";

export function PriorityPill({ p }) {
    return <span className={`tk-pri ${p}`}><Flag size={12} aria-hidden="true" />{PRIORITY_LABEL[p] || p}</span>;
}

export function Chip({ item, title }) {
    if (!item) return null;
    return <span className="tk-chip" style={{ "--lc": item.color || "#114072" }} title={title}><i className="tk-dot" aria-hidden="true" />{item.name}</span>;
}

export function useToast() {
    const [msg, setMsg] = useState("");
    const t = useRef(0);
    const say = useCallback((m) => { setMsg(m); clearTimeout(t.current); t.current = setTimeout(() => setMsg(""), 2800); }, []);
    useEffect(() => () => clearTimeout(t.current), []);
    return [say, <div key="toast" className={`tk-toast${msg ? " on" : ""}`} role="status">{msg}</div>];
}