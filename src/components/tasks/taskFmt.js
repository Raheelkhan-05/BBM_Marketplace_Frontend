// src/components/tasks/taskFmt.js
import { istDate } from "../team/monitor/monitorHelpers.js";

export const PRIORITIES = [["high", "High"], ["medium", "Medium"], ["low", "Low"]];
export const PRIORITY_LABEL = Object.fromEntries(PRIORITIES);
export const FREQS = [
    ["one_time", "One time"], ["daily", "Daily"], ["weekly", "Weekly"], ["fortnightly", "Fortnightly"],
    ["monthly", "Monthly"], ["quarterly", "Quarterly"], ["half_yearly", "Half-yearly"], ["yearly", "Yearly"],
];
export const FREQ_LABEL = Object.fromEntries(FREQS);
const STEP = { daily: { d: 1 }, weekly: { d: 7 }, fortnightly: { d: 14 }, monthly: { m: 1 }, quarterly: { m: 3 }, half_yearly: { m: 6 }, yearly: { m: 12 } };

export const todayYmd = () => istDate(Date.now());
export const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function nextByFreq(ymd, freq, times = 1) {
    const s = STEP[freq]; if (!s) return ymd;
    const d = new Date(`${ymd}T00:00:00Z`);
    if (s.d) d.setUTCDate(d.getUTCDate() + s.d * times); else d.setUTCMonth(d.getUTCMonth() + s.m * times);
    return d.toISOString().slice(0, 10);
}
export const fmtDay = (ymd, year = false) => (ymd
    ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" })
    : "");

export const isOverdue = (t) => t.state === "open" && t.frequency === "one_time" && !!t.dueDate && t.dueDate < todayYmd();
export const reviewDue = (t) => t.state === "open" && t.frequency !== "one_time" && !!t.nextReviewAt && t.nextReviewAt <= todayYmd();