// SlotPicker.jsx — step 1: pick a DATE (month calendar), then a START TIME (hours grouped by part of the day),
// then HOW LONG. Everything is India time (IST).
// Unlimited placements (placement.unlimited, e.g. Sponsored product) never show seat counts or "filling fast" wording.
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Minus, Plus } from "lucide-react";
import { fetchAvailability } from "../../../utils/adsApi.js";
import {
    TZ, istDateKey, addDays, addMonths, monthOf, monthGrid, monthLabel,
    fmtHour, fmtDay, fmtDateTime, endIso, money,
} from "./adsHelpers.js";
import { durText } from "./placementCopy.js";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_STATUS = { open: "Available", limited: "Filling fast", full: "Fully booked", blocked: "Closed", closed: "Not available" };
const HOUR_STATUS = { open: "Available", full: "Booked", blocked: "Closed", past: "Over", too_far: "Too far" };

// 24 hours of a day, in four easy blocks (in time order).
const PARTS = [
    { key: "night", label: "Night · 12 am to 6 am", from: 0, to: 6 },
    { key: "morning", label: "Morning · 6 am to 12 pm", from: 6, to: 12 },
    { key: "afternoon", label: "Afternoon · 12 pm to 6 pm", from: 12, to: 18 },
    { key: "evening", label: "Evening · 6 pm to 12 am", from: 18, to: 24 },
];
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false });
const istHour = (iso) => Number(hourFmt.format(new Date(iso))) % 24;

function SecHead({ n, title, hint, right }) {
    return (
        <div className="ps-sec-h">
            <span className="ps-n" aria-hidden="true">{n}</span>
            <div><h3>{title}</h3>{hint ? <p>{hint}</p> : null}</div>
            {right}
        </div>
    );
}

export default function SlotPicker({ token, placement, start, hours, onChange, refreshKey = 0 }) {
    const unlimited = !!placement.unlimited;
    const today = istDateKey();
    const lastDay = addDays(today, placement.maxDaysAhead);
    const startDay = start ? istDateKey(new Date(start)) : null;

    const [month, setMonth] = useState(() => monthOf(startDay || today));
    const [day, setDay] = useState(startDay);
    const [mState, setMState] = useState({ loading: true, days: null, error: null });
    const [dState, setDState] = useState({ loading: false, hours: null, error: null });

    // Month calendar
    useEffect(() => {
        if (!token) return undefined;
        const ac = new AbortController();
        setMState((s) => ({ ...s, loading: true, error: null }));
        fetchAvailability(token, placement.key, { month }, ac.signal).then((res) => {
            if (res.aborted) return;
            if (res.success) setMState({ loading: false, days: res.days || [], error: null });
            else setMState({ loading: false, days: null, error: res.message || "Could not load the dates." });
        });
        return () => ac.abort();
    }, [token, placement.key, month, refreshKey]);

    // Hour grid for the chosen day
    useEffect(() => {
        if (!token || !day) { setDState({ loading: false, hours: null, error: null }); return undefined; }
        const ac = new AbortController();
        setDState((s) => ({ ...s, loading: true, error: null }));
        fetchAvailability(token, placement.key, { day }, ac.signal).then((res) => {
            if (res.aborted) return;
            if (res.success) setDState({ loading: false, hours: res.hours || [], error: null });
            else setDState({ loading: false, hours: null, error: res.message || "Could not load the times." });
        });
        return () => ac.abort();
    }, [token, placement.key, day, refreshKey]);

    const dayMap = useMemo(() => new Map((mState.days || []).map((d) => [String(d.day).slice(0, 10), d])), [mState.days]);
    const cells = useMemo(() => monthGrid(month), [month]);

    const step = placement.minHours >= 24 ? 24 : 1;
    const chips = useMemo(() => {
        const base = [1, 2, 3, 6, 12, 24, 48, 72, 168].filter((v) => v >= placement.minHours && v <= placement.maxHours && v % step === 0);
        return base.includes(placement.minHours) ? base : [placement.minHours, ...base];
    }, [placement.minHours, placement.maxHours, step]);
    const clamp = (n) => Math.min(placement.maxHours, Math.max(placement.minHours, n));

    // hours grouped by part of the day (empty blocks are hidden)
    const parts = useMemo(() => {
        const list = dState.hours || [];
        return PARTS.map((p) => ({ ...p, items: list.filter((h) => { const x = istHour(h.hour_start); return x >= p.from && x < p.to; }) }))
            .filter((p) => p.items.length);
    }, [dState.hours]);

    const pickDay = (key) => { setDay(key); if (start && istDateKey(new Date(start)) !== key) onChange({ start: null, hours }); };
    const pickHour = (h) => { if (h.status === "open") onChange({ start: h.hour_start, hours: clamp(hours || placement.minHours) }); };
    const setHours = (n) => onChange({ start, hours: clamp(n) });

    const startMs = start ? new Date(start).getTime() : null;
    const endMs = start ? startMs + hours * 3600000 : null;

    return (
        <div className="ps-slot">
            {/* 1. date */}
            <section className="ad-card" aria-labelledby="ad-date-h">
                <SecHead
                    n="1" title="Pick a date"
                    hint="Green days are open. The ₹ amount is the lowest price per hour on that day."
                    right={(
                        <div className="ad-cal-nav">
                            <button type="button" className="ad-ib" aria-label="Previous month" disabled={month <= monthOf(today)} onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={18} /></button>
                            <b>{monthLabel(month)}</b>
                            <button type="button" className="ad-ib" aria-label="Next month" disabled={month >= monthOf(lastDay)} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={18} /></button>
                        </div>
                    )}
                />
                <span id="ad-date-h" hidden>Pick a date</span>

                <div className="ad-week" aria-hidden="true">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
                <div className={`ad-cal${mState.loading ? " is-loading" : ""}`} role="grid" aria-busy={mState.loading}>
                    {cells.map((key, i) => {
                        if (!key) return <span key={`pad${i}`} />;
                        const info = dayMap.get(key);
                        const out = key < today || key > lastDay;
                        const status = out ? "closed" : info?.status || (mState.loading ? "open" : "closed");
                        const disabled = out || !info || status === "full" || status === "blocked" || status === "closed";
                        const price = info?.min_rate != null && !disabled ? Math.round(Number(info.min_rate)) : null;
                        // unlimited placements are never "filling fast": show those days as plainly available
                        const shown = unlimited && status === "limited" ? "open" : status;
                        return (
                            <button
                                key={key} type="button" role="gridcell" disabled={disabled}
                                className={`ad-day s-${shown}${day === key ? " sel" : ""}${key === today ? " today" : ""}`}
                                aria-pressed={day === key}
                                aria-label={`${fmtDay(key)}, ${DAY_STATUS[shown] || ""}${price != null ? `, from ${money(price)} per hour` : ""}`}
                                onClick={() => pickDay(key)}
                            >
                                <span>{Number(key.slice(8))}</span>
                                {price != null && <small>₹{price}</small>}
                            </button>
                        );
                    })}
                </div>
                {mState.error && <p className="ad-err" role="alert">{mState.error}</p>}
                <ul className="ad-legend" aria-label="Colours">
                    {unlimited
                        ? <><li><i className="s-open" />Open</li><li><i className="s-full" />Closed</li></>
                        : <><li><i className="s-open" />Open</li><li><i className="s-limited" />Filling fast</li><li><i className="s-full" />Full or closed</li></>}
                </ul>
            </section>

            {/* 2. start time */}
            <section className="ad-card" aria-labelledby="ad-hour-h">
                <SecHead
                    n="2" title="Pick a start time"
                    hint={day ? `${fmtDay(day)} · India time · price is per hour, before GST` : "Pick a date first."}
                />
                <span id="ad-hour-h" hidden>Pick a start time</span>
                {day && (
                    <>
                        {dState.loading && !dState.hours && <div className="ps-hours"><span className="ps-hr-sk" /><span className="ps-hr-sk" /><span className="ps-hr-sk" /><span className="ps-hr-sk" /></div>}
                        {dState.error && <p className="ad-err" role="alert">{dState.error}</p>}
                        {parts.map((p) => (
                            <div key={p.key} className="ps-pgroup">
                                <h4>{p.label}</h4>
                                <div className={`ps-hours${dState.loading ? " is-loading" : ""}`}>
                                    {p.items.map((h) => {
                                        const t = new Date(h.hour_start).getTime();
                                        const inRange = startMs != null && t >= startMs && t < endMs;
                                        const hot = !unlimited && Number(h.occupancy) >= 0.66 && h.status === "open";
                                        const open = h.status === "open";
                                        return (
                                            <button
                                                key={h.hour_start} type="button" disabled={!open}
                                                className={`ps-hr${inRange ? " in" : ""}${t === startMs ? " sel" : ""}${hot ? " hot" : ""}`}
                                                aria-pressed={t === startMs}
                                                aria-label={`${fmtHour(h.hour_start)}, ${HOUR_STATUS[h.status] || ""}${open ? `, ${money(h.rate)} per hour` : ""}`}
                                                title={h.override_reason || undefined}
                                                onClick={() => pickHour(h)}
                                            >
                                                <b>{fmtHour(h.hour_start)}</b>
                                                <small>{open ? money(h.rate) : HOUR_STATUS[h.status]}</small>
                                                {open && !unlimited && placement.lanes > 1 ? <i>{h.free_lanes} left</i> : null}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </>
                )}
            </section>

            {/* 3. how long */}
            <section className="ad-card" aria-labelledby="ad-dur-h">
                <SecHead
                    n="3" title="How long?"
                    hint={`At least ${durText(placement.minHours)}, at most ${durText(placement.maxHours)}.${placement.minHours >= 24 ? " This spot runs in whole days." : ""}`}
                />
                <span id="ad-dur-h" hidden>How long</span>
                <div className="ad-dur">
                    <button type="button" className="ad-ib" aria-label="Shorter" disabled={!start || hours <= placement.minHours} onClick={() => setHours(hours - step)}><Minus size={16} /></button>
                    <output aria-live="polite"><b>{step === 24 ? hours / 24 : hours}</b> {step === 24 ? `day${hours / 24 === 1 ? "" : "s"}` : `hour${hours === 1 ? "" : "s"}`}</output>
                    <button type="button" className="ad-ib" aria-label="Longer" disabled={!start || hours >= placement.maxHours} onClick={() => setHours(hours + step)}><Plus size={16} /></button>
                </div>
                <div className="ad-chips" role="group" aria-label="Quick choices">
                    {chips.map((v) => (
                        <button key={v} type="button" disabled={!start} aria-pressed={hours === v} onClick={() => setHours(v)}>
                            {durText(v)}
                        </button>
                    ))}
                </div>
                {start && (
                    <dl className="ps-when" role="status">
                        <div><dt>Starts</dt><dd>{fmtDateTime(start)}</dd></div>
                        <div><dt>Ends</dt><dd>{fmtDateTime(endIso(start, hours))}</dd></div>
                        <div><dt>Length</dt><dd>{durText(hours)}</dd></div>
                    </dl>
                )}
                {(dState.loading || mState.loading) ? <p className="ad-mute" style={{ marginTop: 10 }}><Loader2 size={14} className="ad-spin" aria-hidden="true" /> Updating…</p> : null}
            </section>
        </div>
    );
}