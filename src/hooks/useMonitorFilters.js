// src/hooks/useMonitorFilters.js
// Filters shared by the monitor list pages. Kept in the URL (?actor=&range=&from=&to=&q=&st=&heat=&lists=) so a view can be shared.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PRESET_KEYS, rangeFor } from "../components/team/monitor/monitorHelpers.js";

const HEAT_KEYS = ["hot", "warm", "cold", "dead", "none"];

export default function useMonitorFilters(defaultPreset = "7d") {
    const [sp, setSp] = useSearchParams();
    const spRef = useRef(sp); spRef.current = sp;

    const [preset, setPreset] = useState(() => (PRESET_KEYS.includes(sp.get("range")) ? sp.get("range") : defaultPreset));
    const [custom, setCustom] = useState(() => ({ from: sp.get("from") || "", to: sp.get("to") || "" }));
    const [qInput, setQInput] = useState(() => sp.get("q") || "");
    const [q, setQ] = useState(() => (sp.get("q") || "").trim());
    const [actorId, setActor] = useState(() => sp.get("actor") || "");
    const [status, setStatus] = useState(() => sp.get("st") || "");
    const [heat, setHeat] = useState(() => (HEAT_KEYS.includes(sp.get("heat")) ? sp.get("heat") : ""));
    const [lists, setLists] = useState(() => (sp.get("lists") || "").split(",").filter(Boolean));

    // lists are company-wide, so the list filter stays when the employee changes
    const setActorId = useCallback((v) => { setActor(v); }, []);

    useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);

    const listsKey = lists.join(",");
    useEffect(() => {
        const n = new URLSearchParams();
        if (actorId) n.set("actor", actorId);
        if (status) n.set("st", status);
        if (heat) n.set("heat", heat);
        if (listsKey) n.set("lists", listsKey);
        if (preset !== defaultPreset) n.set("range", preset);
        if (preset === "custom") { if (custom.from) n.set("from", custom.from); if (custom.to) n.set("to", custom.to); }
        if (q) n.set("q", q);
        if (n.toString() !== spRef.current.toString()) setSp(n, { replace: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [actorId, status, heat, listsKey, preset, custom, q]);

    const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);
    const params = useMemo(
        () => ({ actorId, q, status, heat, lists: listsKey, from: range.from, to: range.to }),
        [actorId, q, status, heat, listsKey, range.from, range.to],
    );
    const filtered = !!(actorId || q || status || heat || listsKey || preset !== defaultPreset);
    const reset = () => { setActor(""); setStatus(""); setHeat(""); setLists([]); setQInput(""); setQ(""); setPreset(defaultPreset); };

    return { preset, setPreset, custom, setCustom, qInput, setQInput, q, actorId, setActorId, status, setStatus, heat, setHeat, lists, setLists, range, params, filtered, reset };
}