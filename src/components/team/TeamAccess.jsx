// src/components/team/TeamAccess.jsx: People + Roles & access, with ONE role picker everywhere.
// Also owns the enquiry handover: when removing a salesperson (or changing their role) would orphan
// their enquiries, the server answers TRANSFER_REQUIRED and the admin picks a new owner here.
import { useCallback, useEffect, useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import * as api from "../../utils/api.js";
import { createTeamInvite, resendTeamInvite, revokeTeamInvite, setTeamMemberRole, removeTeamMember } from "../../utils/teamApi.js";
import { PERMISSIONS } from "../../access/access.js";

const BASE = `${api.API_BASE || import.meta.env?.VITE_API_BASE_URL || "/api"}/team`;
const BUILT_IN = [
    ["admin", "Admin", "Full company access. Can invite people, remove non-admins, manage custom roles and see team activity."],
    ["member", "Team member", "Everything in Buy and Sell. Cannot invite or manage people."],
    ["salesperson", "Salesperson", "Sales workspace only: own customers, RFQs, order book and tasks."],
];
const CARD = "rounded-2xl border border-black/10 bg-white p-4";
const INPUT = "h-11 min-w-0 rounded-xl border border-black/15 bg-white px-3 text-[15px] font-semibold";
const BTN = "h-10 rounded-xl px-4 text-[14px] font-bold disabled:opacity-50";
const MAIN = `${BTN} bg-[#0B7285] text-white`;
const DANGER = `${BTN} bg-[#d2462b] text-white`;

export default function PeopleView({ token, data, isAdmin, reload }) {
    const [tab, setTab] = useState("people");
    const [info, setInfo] = useState({ roles: [], assigned: {}, invited: {} });
    const [value, setValue] = useState("");
    const [pick, setPick] = useState("member");
    const [edit, setEdit] = useState(null);
    const [ask, setAsk] = useState(null); // { text, run }
    const [msg, setMsg] = useState("");
    const [link, setLink] = useState("");
    const [busy, setBusy] = useState(false);
    const [handover, setHandover] = useState(null); // { id, type: "remove" | "role", key, count, candidates, message }
    const [transferTo, setTransferTo] = useState("");

    const call = useCallback(async (path, method = "GET", body) => {
        try {
            const res = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
            return await res.json();
        } catch { return { success: false, message: "Network error." }; }
    }, [token]);
    const load = useCallback(async () => {
        if (!isAdmin) return;
        const r = await call("/roles");
        if (r.success) setInfo(r); else setMsg(r.message);
    }, [call, isAdmin]);
    useEffect(() => { load(); }, [load]);

    const act = async (fn) => {
        setBusy(true); setMsg(""); setLink("");
        const r = await fn();
        setBusy(false); setAsk(null);
        // TRANSFER_REQUIRED is not an error: it opens the handover panel instead.
        if (!r.success && r.code !== "TRANSFER_REQUIRED") setMsg(r.message || "Something went wrong.");
        if (r.success) { setHandover(null); setTransferTo(""); }
        await Promise.all([load(), reload()]);
        return r;
    };

    const roleOf = (id) => info.roles.find((r) => r.id === id);
    const keyOf = (m) => (m.role === "member" && info.assigned[m.userId]) || m.role;
    const nameOf = (key) => BUILT_IN.find((b) => b[0] === key)?.[1] || roleOf(key)?.name || "Team member";
    const options = (withAdmin) => (<>
        {BUILT_IN.filter((b) => withAdmin || b[0] !== "admin").map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        {info.roles.length > 0 && <optgroup label="Custom roles">{info.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>}
    </>);

    const openHandover = (m, r, type, key) => {
        setAsk(null); setTransferTo("");
        setHandover({ id: m.userId, type, key, count: r.count, candidates: r.candidates || [], message: r.message });
    };
    const closeHandover = () => { setHandover(null); setTransferTo(""); };

    const invite = async (e) => {
        e.preventDefault();
        const custom = roleOf(pick);
        const r = await act(() => (custom
            ? call("/invites", "POST", { value: value.trim(), role: "member", roleId: custom.id })
            : createTeamInvite(token, value.trim(), pick)));
        if (r.success) { setValue(""); if (!r.delivered) setLink(r.link); }
    };

    // Role change: built-in role first (may need a handover when leaving "salesperson"), then the custom role assignment.
    const runRole = (m, key, to) => act(async () => {
        const custom = roleOf(key);
        const base = custom ? "member" : key;
        if (base !== m.role) {
            const r = await setTeamMemberRole(token, m.userId, base, to);
            if (r.code === "TRANSFER_REQUIRED") { openHandover(m, r, "role", key); return r; }
            if (!r.success) return r;
        }
        return base === "member" ? call("/roles/assign", "PUT", { userId: m.userId, roleId: custom?.id || null }) : { success: true };
    });
    const change = (m, key) => {
        closeHandover();
        setAsk({ text: `Change ${m.name || "this person"} to ${nameOf(key)}?`, run: () => runRole(m, key) });
    };

    const runRemove = (m, to) => act(async () => {
        const r = await removeTeamMember(token, m.userId, to);
        if (r.code === "TRANSFER_REQUIRED") openHandover(m, r, "remove");
        return r;
    });
    const remove = (m) => {
        closeHandover();
        setAsk({ text: `Remove ${m.name || "this person"} from the team?`, run: () => runRemove(m) });
    };

    const toggle = (k) => setEdit((e) => ({ ...e, permissions: e.permissions.includes(k) ? e.permissions.filter((x) => x !== k) : [...e.permissions, k] }));
    const pages = (list) => PERMISSIONS.filter((p) => list.includes(p.key)).map((p) => `${p.area === "buy" ? "Buy" : "Sell"}: ${p.label}`).join(", ");

    return (
        <div className="space-y-4 pt-1 text-[15px]">
            {!isAdmin && data.sellerEnabled && (
                <div className="flex gap-2.5 rounded-2xl bg-[rgba(34,160,107,.12)] p-3 text-[13.5px] font-semibold leading-snug text-[#12794A]">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Your team is now set up as a seller. You can list products, answer enquiries and manage orders from the Sell button.</span>
                </div>
            )}
            {isAdmin && (
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1">
                    {[["people", "People"], ["roles", "Roles & access"]].map(([k, t]) => (
                        <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`${BTN} ${tab === k ? "bg-white shadow" : "text-gray-600"}`}>{t}</button>
                    ))}
                </div>
            )}
            {msg && <p role="alert" className="font-bold text-red-600">{msg}</p>}
            {ask && (
                <div role="alert" className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3">
                    <span className="min-w-0 flex-1 font-bold">{ask.text}</span>
                    <button type="button" className={BTN} onClick={() => setAsk(null)}>Cancel</button>
                    <button type="button" className={MAIN} disabled={busy} onClick={ask.run}>Confirm</button>
                </div>
            )}

            {tab === "people" && (<>
                {isAdmin && data.canInvite && (
                    <form onSubmit={invite} className={`${CARD} grid gap-2`}>
                        <h4 className="text-[17px] font-extrabold">Invite a person</h4>
                        <input className={INPUT} aria-label="Mobile number or email" placeholder="Mobile number or email" value={value} onChange={(e) => setValue(e.target.value)} />
                        <div className="flex gap-2">
                            <select className={`${INPUT} flex-1`} aria-label="Role" value={pick} onChange={(e) => setPick(e.target.value)}>{options(false)}</select>
                            <button type="submit" className={MAIN} disabled={busy || !value.trim()}>Send invite</button>
                        </div>
                        <p className="text-[13.5px] text-gray-600">{BUILT_IN.find((b) => b[0] === pick)?.[2] || pages(roleOf(pick)?.permissions || [])}</p>
                        {link && <p className="break-all text-[13.5px] font-semibold">Couldn't send it. Share this link: {link}</p>}
                    </form>
                )}
                {isAdmin && data.invites.map((i) => (
                    <div key={i.id} className={`${CARD} flex flex-wrap items-center gap-2`}>
                        <div className="min-w-0 flex-1">
                            <b className="block truncate">{i.value}</b>
                            <small className="text-[13px] text-gray-600">Invite {i.status} · {nameOf(info.invited[i.id] || i.role)}</small>
                        </div>
                        <button type="button" className={BTN} disabled={busy} onClick={() => act(async () => { const r = await resendTeamInvite(token, i.id); if (r.success && !r.delivered) setLink(r.link); return r; })}>Resend</button>
                        <button type="button" className={`${BTN} text-red-600`} disabled={busy} onClick={() => act(() => revokeTeamInvite(token, i.id))}>Cancel</button>
                    </div>
                ))}
                <h4 className="text-[17px] font-extrabold">{data.companyName} ({data.members.length})</h4>
                {data.members.map((m) => (
                    <div key={m.userId} className={`${CARD} flex flex-wrap items-center gap-2`}>
                        <div className="min-w-0 flex-1">
                            <b className="block truncate">{m.name || "Unnamed"}{m.isMe ? " (you)" : ""}</b>
                            <small className="block truncate text-[13px] text-gray-600">{m.email || m.phone}</small>
                        </div>
                        {data.canManageRoles && !m.isOwner
                            ? <select className={INPUT} aria-label={`Role of ${m.name}`} value={keyOf(m)} disabled={busy} onChange={(e) => change(m, e.target.value)}>{options(true)}</select>
                            : <span className="rounded-full bg-black/5 px-3 py-1 text-[13px] font-bold">{m.isOwner ? "Owner" : nameOf(keyOf(m))}</span>}
                        {isAdmin && !m.isOwner && (data.canManageRoles || m.role !== "admin") && (
                            <button type="button" className={`${BTN} text-red-600`} disabled={busy} onClick={() => remove(m)}>Remove</button>
                        )}

                        {handover?.id === m.userId && (
                            <div className="w-full basis-full space-y-2 border-t border-black/10 pt-3">
                                <p className="text-[13.5px] font-semibold leading-snug">{handover.message}</p>
                                {handover.candidates.length > 0 && (
                                    <>
                                        <select
                                            className={`${INPUT} w-full`} aria-label="New owner" value={transferTo}
                                            onChange={(e) => setTransferTo(e.target.value)} disabled={busy}
                                        >
                                            <option value="">Choose a salesperson</option>
                                            {handover.candidates.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
                                        </select>
                                        <p className="text-[13px] text-gray-600">
                                            All notes, files and quotations stay in each enquiry. The new owner continues from there.
                                        </p>
                                    </>
                                )}
                                <div className="flex flex-wrap items-center gap-2">
                                    {handover.candidates.length > 0 && (
                                        <button
                                            type="button" disabled={!transferTo || busy}
                                            className={handover.type === "remove" ? DANGER : MAIN}
                                            onClick={() => (handover.type === "remove" ? runRemove(m, transferTo) : runRole(m, handover.key, transferTo))}
                                        >
                                            {busy ? "Saving…" : handover.type === "remove" ? "Move enquiries and remove" : "Move enquiries and change role"}
                                        </button>
                                    )}
                                    <button type="button" className={BTN} disabled={busy} onClick={closeHandover}>Cancel</button>
                                </div>
                            </div>
                        )}
                    </div>
                ))}
            </>)}

            {tab === "roles" && (<>
                <p className="text-[13.5px] text-gray-600">Built-in roles are locked. The owner has everything and is the only one who can change people's roles.</p>
                {BUILT_IN.map(([k, n, d]) => (
                    <div key={k} className={CARD}><b className="flex items-center gap-2">{n}<Lock size={14} aria-label="Cannot be edited" /></b><p className="text-[13.5px] text-gray-600">{d}</p></div>
                ))}
                <div className="flex items-center justify-between">
                    <h4 className="text-[17px] font-extrabold">Custom roles</h4>
                    <button type="button" className={MAIN} onClick={() => setEdit({ name: "", permissions: [] })}>New role</button>
                </div>
                {edit && (
                    <div className={`${CARD} space-y-3`}>
                        <input className={`${INPUT} w-full`} maxLength={30} aria-label="Role name" placeholder="Role name, e.g. Accountant" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                        {["sell", "buy"].map((area) => (
                            <fieldset key={area}>
                                <legend className="mb-1 font-extrabold">{area === "sell" ? "Sell" : "Buy"}</legend>
                                <div className="flex flex-wrap gap-2">
                                    {PERMISSIONS.filter((p) => p.area === area).map((p) => {
                                        const on = edit.permissions.includes(p.key);
                                        return <button key={p.key} type="button" aria-pressed={on} onClick={() => toggle(p.key)} className={`rounded-full border px-3 py-1.5 text-[14px] font-semibold ${on ? "border-[#0B7285] bg-[#0B7285] text-white" : "border-black/15"}`}>{on ? "✓ " : ""}{p.label}</button>;
                                    })}
                                </div>
                            </fieldset>
                        ))}
                        <div className="flex justify-end gap-2">
                            <button type="button" className={BTN} onClick={() => setEdit(null)}>Cancel</button>
                            <button type="button" className={MAIN} disabled={busy} onClick={async () => { const r = await act(() => call("/roles", "POST", edit)); if (r.success) setEdit(null); }}>Save role</button>
                        </div>
                    </div>
                )}
                {info.roles.map((r) => (
                    <div key={r.id} className={CARD}>
                        <div className="flex items-center gap-2">
                            <b className="min-w-0 flex-1 truncate">{r.name}</b>
                            <button type="button" className={BTN} onClick={() => setEdit(r)}>Edit</button>
                            <button type="button" className={`${BTN} text-red-600`} onClick={() => setAsk({ text: `Delete the ${r.name} role? Its pending invites will be cancelled.`, run: () => act(() => call(`/roles/${r.id}`, "DELETE")) })}>Delete</button>
                        </div>
                        <p className="text-[13.5px] text-gray-600">{pages(r.permissions)}</p>
                    </div>
                ))}
            </>)}
        </div>
    );
}