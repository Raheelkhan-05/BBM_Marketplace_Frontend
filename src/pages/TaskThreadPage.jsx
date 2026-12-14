// src/pages/TaskThreadPage.jsx
// One task: details card, actions, and a live chat-style thread (notes, files, voice, @tags, replies, system messages).
//   <TaskThreadPage listPath="/sales/tasks" />            salesperson
//   <TaskThreadPage listPath="/sell/dashboard/tasks" />   admin + team members
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
    ArrowLeft, ArrowDown, Loader2, Paperclip, X, FileText, AlertCircle, CheckCircle2, Undo2, CalendarClock,
    Pencil, Play, Repeat, ClipboardCheck, RotateCcw,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import useTaskMeta from "../hooks/useTaskMeta.js";
import useTasksLive from "../hooks/useTasksLive.js";
import useMentions from "../hooks/useMentions.js";
import useTouchDevice, { isSendKey, sendHint } from "../hooks/useEnterToSend.js";
import { fetchTask, patchTask, taskAction, postTaskEntry, markTaskRead, uploadTaskFile } from "../utils/tasksApi.js";
import { ALLOWED_FILES, FILE_ACCEPT, MAX_FILE_BYTES, MAX_FILES, clock, dayLabel, dateTime } from "../components/sales/salesThreadFmt.js";
import { OtherBubble, BodyText, ParticipantStack, MentionList, TypingLine } from "../components/team/chat/ChatBits.jsx";
import { AttachmentList, isImage, readImageSize } from "../components/team/chat/ChatMedia.jsx";
import ImageViewer from "../components/team/chat/ImageViewer.jsx";
import { VoiceRecordingBar, SendOrMic, useVoiceRecorder } from "../components/team/chat/VoiceNote.jsx";
import { ReplyBar, ReplyHover, ReplyQuote, SwipeRow, snippetOf } from "../components/team/chat/ReplyBits.jsx";
import useTaskTyping from "../hooks/useTaskTyping.js";
import { Chip, PriorityPill, useToast } from "../components/tasks/TaskBits.jsx";
import { ConfirmDialog, ReviewDialog } from "../components/tasks/TaskDialogs.jsx";
import TaskEditSheet from "../components/tasks/TaskEditSheet.jsx";
import TaskPeopleSheet from "../components/tasks/TaskPeopleSheet.jsx";
import { FREQ_LABEL, fmtDay, isOverdue, reviewDue } from "../components/tasks/taskFmt.js";
import "../components/sales/sales-threads.css";
import "../components/sales/sales-threads.polish.css";
import "../components/sales/sales-chat.css";
import "../components/team/monitor/monitor-lists.css";
import "../components/tasks/tasks.css";

const COMPOSER_MAX = 136;

const byTime = (a, b) => (Number(!!a.local) - Number(!!b.local))
    || (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);
const merge = (prev, inc) => {
    if (!inc?.length) return prev;
    const m = new Map(prev.map((e) => [e.id, e]));
    let changed = false;
    inc.forEach((e) => {
        const o = m.get(e.id);
        const n = o?.clientKey && !e.clientKey ? { ...e, clientKey: o.clientKey } : e;
        if (o && JSON.stringify(o) === JSON.stringify(n)) return;
        m.set(e.id, n); changed = true;
    });
    return changed ? [...m.values()].sort(byTime) : prev;
};
const sig = (e) => `${e.authorId}|${e.body || ""}|${(e.attachments || []).map((a) => a.path).join(",")}`;
const mergeIncoming = (prev, inc) => {
    const known = new Set(prev.map((e) => e.id));
    const have = new Set((inc || []).filter((e) => e.kind === "note" && !known.has(e.id)).map(sig));
    return merge(prev.filter((e) => !(e.local && !e.failed && have.has(sig(e)))), inc);
};

const jump = (y) => {
    try { if (window.lenis?.scrollTo) { window.lenis.scrollTo(y, { immediate: true, force: true }); return; } } catch { /* fall back */ }
    window.scrollTo(0, y);
};
const toBottom = () => jump(document.documentElement.scrollHeight);
const distFromBottom = () => document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
const smoothToBottom = () => {
    const y = document.documentElement.scrollHeight - window.innerHeight;
    try { if (window.lenis?.scrollTo) { window.lenis.scrollTo(y, { duration: 0.5 }); return; } } catch { /* fall back */ }
    window.scrollTo({ top: y, behavior: "smooth" });
};

const STATE = { open: ["open", "Open"], submitted: ["submitted", "Submitted"], completed: ["won", "Completed"] };

const Entry = memo(function Entry({ e, meId, who, names, meName, onResend, onDiscard, onReply, onOpenImage }) {
    if (e.kind === "system") return (
        <div className="tk-sys">
            <p>{e.body}<time dateTime={e.createdAt}>{clock(e.createdAt)}</time></p>
        </div>
    );
    const mine = e.authorId === meId;
    const canReply = !e.local && !e.failed;
    const row = (node) => <SwipeRow id={e.id} disabled={!canReply} onReply={() => onReply(e)}>{node}</SwipeRow>;
    const content = (
        <>
            <ReplyQuote r={e.replyTo} who={who} meId={meId} />
            {e.body && <p className="st-body"><BodyText body={e.body} names={names} meName={mine ? "" : meName} /></p>}
            {e.attachments?.length > 0 && <AttachmentList attachments={e.attachments} onOpenImage={onOpenImage} sending={!!e.local && !e.failed} />}
            {canReply && <ReplyHover onClick={() => onReply(e)} />}
        </>
    );
    if (!mine) return row(<OtherBubble name={who(e.authorId, e.authorName)} id={e.authorId} time={clock(e.createdAt)}>{content}</OtherBubble>);
    return row(
        <div className={`st-msg${e.clientKey ? " pop" : ""}`}>
            <div className={`st-bub${e.failed ? " failed" : ""}`}>
                {content}
                <time dateTime={e.createdAt}>{clock(e.createdAt)}</time>
                {e.failed && (
                    <div className="st-fail" role="alert"><AlertCircle size={13} /><span>Not sent</span>
                        <button type="button" onClick={() => onResend(e.id)}>Retry</button>
                        <button type="button" onClick={() => onDiscard(e.id)}>Delete</button>
                    </div>
                )}
            </div>
        </div>,
    );
});

export default function TaskThreadPage({ listPath = "/sales/tasks" }) {
    const { taskId: id } = useParams();
    const { token } = useAuth();
    const loc = useLocation();
    const back = loc.state?.from || listPath;
    const meta = useTaskMeta(token);
    const [say, toast] = useToast();

    const [task, setTask] = useState(null);
    const [parts, setParts] = useState([]);
    const [perms, setPerms] = useState(null);
    const [meId, setMeId] = useState("");
    const [entries, setEntries] = useState([]);
    const [hasOlder, setHasOlder] = useState(false);
    const [state, setState] = useState("loading");     // loading | ready | missing | error
    const [msg, setMsg] = useState("");
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [far, setFar] = useState(false);

    const [text, setText] = useState("");
    const [files, setFiles] = useState([]);
    const [note, setNote] = useState("");
    const [replyTo, setReplyTo] = useState(null);

    const [busy, setBusy] = useState(false);
    const [ask, setAsk] = useState(null);
    const [reviewOpen, setReviewOpen] = useState(false);
    const [editing, setEditing] = useState(false);
    const [peopleOpen, setPeopleOpen] = useState(false);
    const [viewer, setViewer] = useState(null);

    const [docs, setDocs] = useState({ list: [], at: 0 });

    const typing = useTaskTyping(id, meId);

    const stickRef = useRef(false), anchorRef = useRef(null), firstRef = useRef(true), settledRef = useRef(false);
    const entriesRef = useRef([]); entriesRef.current = entries;
    const queueRef = useRef(Promise.resolve());
    const taRef = useRef(null), fileRef = useRef(null), pageRef = useRef(null), loadT = useRef(0);
    const voiceRef = useRef(new Map());

    const load = useCallback(async () => {
        const r = await fetchTask(token, id, { limit: 30 });
        if (!r.success) {
            if (r.status === 404) { setState("missing"); return; }
            if (!firstRef.current) return;
            setMsg(r.message || "Couldn't load this task."); setState("error"); return;
        }
        if (!firstRef.current && distFromBottom() < 260) stickRef.current = true;
        setTask(r.task); setParts(r.participants || []); setPerms(r.perms); setMeId(r.me || "");
        setDocs((prev) => {
            const list = r.attachments || [];
            const same = prev.list.map((a) => a.path).join() === list.map((a) => a.path).join();
            return same && Date.now() - prev.at < 45 * 60000 ? prev : { list, at: Date.now() };
        });
        setEntries((prev) => mergeIncoming(prev, r.entries || []));
        if (firstRef.current) setHasOlder(!!r.hasOlder);
        firstRef.current = false;
        setState("ready");
    }, [token, id]);

    useEffect(() => {
        firstRef.current = true; settledRef.current = false;
        setState("loading"); setEntries([]); setReplyTo(null); setTask(null);
        setDocs({ list: [], at: 0 });
        if (token) load();
    }, [load, token]);

    // live: new messages appear at once from the event itself, details refresh right after
    useTasksLive((p) => {
        if (p?.taskId && p.taskId !== id) return;
        if (p?.entries?.length) {
            if (distFromBottom() < 260) stickRef.current = true;
            setEntries((prev) => mergeIncoming(prev, p.entries));
        }
        clearTimeout(loadT.current);
        loadT.current = setTimeout(load, p ? 250 : 0);
    }, { enabled: !!token, debounce: 0, interval: 25000 });
    useEffect(() => () => clearTimeout(loadT.current), []);

    // reading = the thread is open and visible
    const inTask = parts.some((p) => p.userId === meId);
    useEffect(() => {
        if (state !== "ready" || !inTask) return undefined;
        const fire = () => { if (document.visibilityState === "visible") markTaskRead(token, id); };
        const t = setTimeout(fire, 400);
        const beat = setInterval(fire, 20000);
        document.addEventListener("visibilitychange", fire); window.addEventListener("focus", fire);
        return () => { clearTimeout(t); clearInterval(beat); document.removeEventListener("visibilitychange", fire); window.removeEventListener("focus", fire); };
    }, [state, inTask, entries.length, token, id]);

    useLayoutEffect(() => {
        if (state !== "ready") return;
        const a = anchorRef.current;
        if (a) { anchorRef.current = null; jump(a.y + (document.documentElement.scrollHeight - a.h)); return; }
        if (!settledRef.current) { settledRef.current = true; toBottom(); requestAnimationFrame(toBottom); setTimeout(toBottom, 250); return; }
        if (stickRef.current) { stickRef.current = false; smoothToBottom(); }
    }, [entries, state]);

    useLayoutEffect(() => {
        const el = pageRef.current; if (!el) return undefined;
        const fit = () => { const top = el.getBoundingClientRect().top + window.scrollY; el.style.setProperty("--st-min", `calc(100dvh - ${Math.max(Math.round(top), 0)}px)`); };
        fit(); window.addEventListener("resize", fit);
        return () => window.removeEventListener("resize", fit);
    }, [state]);

    useEffect(() => {
        if (state !== "ready") return undefined;
        let raf = 0;
        const check = () => { raf = 0; setFar(distFromBottom() > 420); };
        const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
        window.addEventListener("scroll", onScroll, { passive: true }); check();
        return () => { window.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
    }, [state]);

    const loadOlder = async () => {
        const first = entriesRef.current.find((e) => !e.local);
        if (!first || loadingOlder) return;
        setLoadingOlder(true);
        const r = await fetchTask(token, id, { before: first.createdAt, beforeId: first.id, limit: 30 });
        setLoadingOlder(false);
        if (!r.success) return;
        anchorRef.current = { h: document.documentElement.scrollHeight, y: window.scrollY };
        setEntries((prev) => merge(prev, r.entries || []));
        setHasOlder(!!r.hasOlder);
    };

    /* ----- people ----- */
    const nameMap = useMemo(() => new Map([...meta.people.map((p) => [p.userId, p.name]), ...parts.map((p) => [p.userId, p.name])]), [meta.people, parts]);
    const who = useCallback((uid, fb) => nameMap.get(uid) || fb || "Teammate", [nameMap]);
    const names = useMemo(() => parts.map((p) => p.name), [parts]);
    const meName = nameMap.get(meId) || "";
    const others = useMemo(() => parts.filter((p) => p.userId !== meId).map((p) => ({ ...p, role: meta.people.find((x) => x.userId === p.userId)?.role })), [parts, meId, meta.people]);
    const mn = useMentions({ people: others, text, setText, taRef });

    /* ----- viewer ----- */
    const openImage = useCallback((path, el) => {
        const items = [];
        for (const e of entriesRef.current) {
            if (e.kind === "system") continue;
            for (const a of e.attachments || []) {
                if (!isImage(a) || !a.url) continue;
                items.push({ path: a.path, url: a.url, name: a.name, size: a.size, type: a.type, createdAt: e.createdAt, body: e.body || "", entryId: e.id, sender: e.authorId === meId ? "You" : who(e.authorId, e.authorName) });
            }
        }
        const start = items.findIndex((x) => x.path === path);
        if (start < 0) return;
        const r = el?.getBoundingClientRect?.();
        setViewer({ items, start, origin: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null });
    }, [meId, who]);

    const openDocImage = (path) => {
        const items = docs.list.filter((a) => isImage(a) && a.url)
            .map((a) => ({ ...a, createdAt: task.createdAt, body: "", entryId: "description", sender: task.createdByName }));
        const start = items.findIndex((x) => x.path === path);
        if (start >= 0) setViewer({ items, start, origin: null });
    };

    /* ----- composer ----- */
    const addFiles = (list) => {
        const picked = Array.from(list || []);
        const room = MAX_FILES - files.length;
        if (picked.length > room) setNote(`You can attach up to ${MAX_FILES} files.`);
        picked.slice(0, Math.max(room, 0)).forEach((file) => {
            if (!ALLOWED_FILES.test(file.name)) return setNote(`${file.name}: this file type isn't supported.`);
            if (file.size > MAX_FILE_BYTES) return setNote(`${file.name} is larger than 15 MB.`);
            const fid = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const preview = /^image\/(jpe?g|png|webp|gif)$/i.test(file.type) ? URL.createObjectURL(file) : null;
            const dimsP = isImage(file) ? readImageSize(file) : Promise.resolve(null);
            setFiles((p) => [...p, { id: fid, name: file.name, size: file.size, status: "uploading", preview }]);
            uploadTaskFile(token, id, file).then(async (r) => {
                const dims = r.success ? await dimsP : null;
                setFiles((p) => p.map((f) => (f.id !== fid ? f : r.success ? { ...f, status: "done", attachment: dims ? { ...r.attachment, ...dims } : r.attachment } : { ...f, status: "error", error: r.message })));
            });
        });
    };
    const uploading = files.some((f) => f.status === "uploading");
    const ready = files.filter((f) => f.status === "done");
    const hasContent = text.trim().length > 0 || ready.length > 0;
    const canSend = !uploading && hasContent;

    const settle = (tmpId, entry) => setEntries((prev) => {
        const rest = prev.filter((e) => e.id !== tmpId);
        return rest.some((e) => e.id === entry.id) ? rest : merge(rest, [{ ...entry, clientKey: tmpId }]);
    });
    const post = useCallback((tmpId, payload) => {
        queueRef.current = queueRef.current.then(async () => {
            const r = await postTaskEntry(token, id, payload);
            if (!r.success) { setEntries((prev) => prev.map((e) => (e.id === tmpId ? { ...e, failed: true, error: r.message } : e))); return; }
            settle(tmpId, r.entry);
        }).catch(() => { /* never break the queue */ });
    }, [token, id]);

    const postVoice = useCallback((tmpId) => {
        queueRef.current = queueRef.current.then(async () => {
            const v = voiceRef.current.get(tmpId); if (!v) return;
            const fail = (m) => setEntries((prev) => prev.map((e) => (e.id === tmpId ? { ...e, failed: true, error: m } : e)));
            const up = await uploadTaskFile(token, id, v.file);
            if (!up.success) return fail(up.message);
            const r = await postTaskEntry(token, id, { body: "", mentions: [], replyTo: v.replyTo || undefined, attachments: [{ ...up.attachment, duration: v.duration }] });
            if (!r.success) return fail(r.message);
            voiceRef.current.delete(tmpId);
            settle(tmpId, r.entry);
        }).catch(() => { /* never break the queue */ });
    }, [token, id]);

    const send = () => {
        if (!canSend) return;
        const body = text.trim();
        const now = new Date().toISOString();
        const tmpId = `tmp-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const rp = replyTo;
        const payload = { body, attachments: ready.map((f) => f.attachment), mentions: mn.collect(text), replyTo: rp?.id || undefined };
        const tmp = {
            id: tmpId, clientKey: tmpId, local: true, kind: "note", authorId: meId, authorName: meName, body, createdAt: now, payload, replyTo: rp,
            attachments: ready.map((f) => ({ ...f.attachment, url: f.preview || null })),
        };
        stickRef.current = true;
        setEntries((prev) => merge(prev, [tmp]));
        post(tmpId, payload);
        setReplyTo(null); setText(""); setFiles([]); setNote(""); mn.reset();
        taRef.current?.focus();
        typing.emitTyping(false);
    };

    const sendVoice = useCallback(({ blob, type, duration }) => {
        const now = new Date().toISOString();
        const tmpId = `tmp-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type });
        const rp = replyTo;
        voiceRef.current.set(tmpId, { file, duration, replyTo: rp?.id || null });
        const tmp = {
            id: tmpId, clientKey: tmpId, local: true, kind: "note", authorId: meId, authorName: meName, body: "", createdAt: now, replyTo: rp,
            attachments: [{ path: tmpId, name: file.name, type, size: file.size, duration, url: URL.createObjectURL(blob) }],
        };
        stickRef.current = true;
        setEntries((prev) => merge(prev, [tmp]));
        setReplyTo(null);
        postVoice(tmpId);
    }, [postVoice, meId, meName, replyTo]);

    const rec = useVoiceRecorder({ onDone: sendVoice, onError: setNote });
    const touch = useTouchDevice();

    useEffect(() => { if (replyTo) taRef.current?.focus(); }, [replyTo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    useLayoutEffect(() => {
        const t = taRef.current; if (!t) return;
        t.style.height = "auto";
        t.style.height = `${Math.min(t.scrollHeight, COMPOSER_MAX)}px`;
        t.style.overflowY = t.scrollHeight > COMPOSER_MAX ? "auto" : "hidden";
    }, [text, state, rec.state]);

    const resend = useCallback((tid) => {
        setEntries((prev) => prev.map((x) => (x.id === tid ? { ...x, failed: false, error: undefined } : x)));
        if (voiceRef.current.has(tid)) return postVoice(tid);
        const e = entriesRef.current.find((x) => x.id === tid);
        if (e?.payload) post(tid, e.payload);
    }, [post, postVoice]);
    const discard = useCallback((tid) => { voiceRef.current.delete(tid); setEntries((prev) => prev.filter((x) => x.id !== tid)); }, []);
    const onReply = useCallback((e) => setReplyTo(snippetOf(e, e.authorId)), []);

    const onKey = (e) => {
        if (mn.onKeyDown(e)) return;
        if (e.key === "Escape" && replyTo) { e.preventDefault(); setReplyTo(null); return; }
        if (!isSendKey(e, touch)) return;
        e.preventDefault(); send();
    };

    /* ----- task actions ----- */
    const applyResult = (r) => {
        setTask(r.task); setPerms(r.perms);
        if (r.entries?.length) { stickRef.current = true; setEntries((p) => mergeIncoming(p, r.entries)); }
        load();
    };
    const run = async (action, extra = {}) => {
        setBusy(true);
        const r = await taskAction(token, id, { action, ...extra });
        setBusy(false);
        if (!r.success) { say(r.message || "Couldn't update the task."); return; }
        setAsk(null); setReviewOpen(false);
        applyResult(r); say(r.message || "Done.");
    };
    const setStatus = async (statusId) => {
        const r = await patchTask(token, id, { statusId: statusId || null });
        if (!r.success) return say(r.message || "Couldn't change the status.");
        applyResult(r); say("Status updated.");
    };

    /* ----- render ----- */
    if (state === "loading") return <div className="gd st-page"><div className="st-sk tall" style={{ marginTop: 22 }} /><div className="st-sk tall" /><div className="st-sk tall" /></div>;
    if (state !== "ready" || !task || !perms) {
        return (
            <div className="gd st-page"><div className="st-empty-card" style={{ marginTop: 22 }}>
                <b>{state === "missing" ? "This task isn't available" : msg}</b>
                {state === "missing" ? "It may have been removed, or you aren't part of it." : ""}
                <Link to={back} className="st-btn">Back to tasks</Link>
                {state === "error" && <button type="button" className="st-btn" onClick={() => { setState("loading"); load(); }}>Try again</button>}
            </div></div>
        );
    }

    const [stK, stL] = STATE[task.state] || STATE.open;
    const type = meta.typeById.get(task.typeId), status = meta.statusById.get(task.statusId);
    const recurring = task.frequency !== "one_time";
    const over = isOverdue(task), rev = reviewDue(task);
    const completed = task.state === "completed";
    const assignee = parts.find((p) => p.userId === task.assigneeId);
    let lastDay = "";

    return (
        <div className="gd st-page ml-thread tk-thread" ref={pageRef}>
            <header className="st-head">
                <Link to={back} className="st-ib" aria-label="Back to tasks"><ArrowLeft size={18} /></Link>
                <div className="st-head-t">
                    <h1>{task.title}</h1>
                    <p className="sub">Created by <b>{task.createdByName}</b> · {dateTime(task.createdAt)}</p>
                </div>
                <ParticipantStack people={parts} onClick={() => setPeopleOpen(true)} />
                <span className={`st-state ${stK}`}>{stL}</span>
            </header>

            <section className="tk-card">
                <div className="tk-chips" style={{ marginTop: 0 }}>
                    <PriorityPill p={task.priority} />
                    <Chip item={type} title="Task type" />
                    <Chip item={status} title="Status" />
                    {recurring && <span className="tk-freq-b"><Repeat size={12} aria-hidden="true" />{FREQ_LABEL[task.frequency]}</span>}
                </div>
                {task.description && <p className="tk-desc">{task.description}</p>}

                {docs.list.length > 0 && (
                    <div style={{ marginTop: 10, maxWidth: 420 }}>
                        <AttachmentList attachments={docs.list} onOpenImage={openDocImage} />
                    </div>
                )}

                <dl className="tk-grid">
                    <div><dt>Assigned to</dt><dd>{task.assigneeName}{task.selfAssigned ? " (owner)" : ""}
                        <small>{task.assigneeAcceptedAt ? `Started ${dateTime(task.assigneeAcceptedAt)}` : "Pending acceptance"}</small></dd></div>
                    <div><dt>Starts</dt><dd>{fmtDay(task.startDate, true)}</dd></div>
                    {recurring
                        ? <div><dt>Next review</dt><dd className={rev ? "bad" : ""}>{task.nextReviewAt ? fmtDay(task.nextReviewAt, true) : "Not set"}{rev && <small>Review due</small>}</dd></div>
                        : <div><dt>Due</dt><dd className={over ? "bad" : ""}>{fmtDay(task.dueDate, true)}{over && <small>Overdue</small>}</dd></div>}
                    <div><dt>Status</dt><dd>
                        {perms.canSetStatus && !completed ? (
                            <select className="st-in tk-status-sel" aria-label="Task status" value={task.statusId || ""} onChange={(e) => setStatus(e.target.value)}>
                                <option value="">{meta.statuses.length ? "No status" : "No statuses yet"}</option>
                                {meta.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        ) : (status?.name || "Not set")}
                    </dd></div>
                </dl>

                <div className="tk-actions">
                    {perms.canSubmit && <button type="button" className="st-btn pri" onClick={() => setAsk({ title: "Submit this task?", text: `${task.createdByName} will be asked to review it and mark it completed.`, confirmLabel: "Submit for review", tone: "pri", icon: <ClipboardCheck size={26} />, action: "submit" })}><ClipboardCheck size={15} />Submit for review</button>}
                    {perms.canComplete && task.state === "open" && <button type="button" className="st-btn ok" onClick={() => setAsk({ title: "Mark as completed?", text: recurring ? "This ends the repeating task. You can reopen it later." : "The task will be closed. You can reopen it later.", confirmLabel: "Mark completed", tone: "ok", icon: <CheckCircle2 size={26} />, action: "complete" })}><CheckCircle2 size={15} />{recurring ? "End & complete" : "Mark completed"}</button>}
                    {perms.canSetReview && <button type="button" className="st-btn" onClick={() => setReviewOpen(true)}><CalendarClock size={15} />Set next review</button>}
                    {perms.canManage && !completed && <button type="button" className="st-btn" onClick={() => setEditing(true)}><Pencil size={15} />Edit</button>}
                </div>
            </section>

            {perms.canAccept && (
                <div className="tk-banner info" role="status">
                    <span>{perms.isAssignee ? "This task was assigned to you. Accept it to start working on it." : "You were added to this task as a collaborator."}</span>
                    <button type="button" className="st-btn pri" disabled={busy} onClick={() => run("accept")}>{busy ? <Loader2 size={15} className="st-spin" /> : <Play size={15} />}{perms.isAssignee ? "Accept & start" : "Accept"}</button>
                </div>
            )}
            {!perms.canAccept && perms.isOwner && !perms.isAssignee && task.state === "open" && !task.assigneeAcceptedAt && (
                <div className="tk-banner" role="status"><span>Waiting for {task.assigneeName} to accept this task.</span></div>
            )}
            {task.state === "submitted" && perms.isOwner && (
                <div className="tk-banner" role="status">
                    <span>{assignee?.name || task.assigneeName} submitted this task{task.submittedAt ? ` on ${dateTime(task.submittedAt)}` : ""}. Review it, then complete it or send it back.</span>
                    <button type="button" className="st-btn ok" disabled={busy} onClick={() => run("complete")}><CheckCircle2 size={15} />Approve & complete</button>
                    <button type="button" className="st-btn" disabled={busy} onClick={() => setAsk({ title: "Send back for more work?", text: `${task.assigneeName} will be notified and the task becomes open again.`, confirmLabel: "Send back", tone: "bad", icon: <Undo2 size={26} />, action: "send_back" })}><Undo2 size={15} />Send back</button>
                </div>
            )}
            {task.state === "submitted" && !perms.isOwner && <div className="tk-banner info" role="status"><span>Submitted. Waiting for {task.createdByName} to review it.</span></div>}
            {rev && perms.canSetReview && (
                <div className="tk-banner bad" role="status"><span>This task is due for review. Add an update, then choose the next review date.</span>
                    <button type="button" className="st-btn pri" onClick={() => setReviewOpen(true)}><CalendarClock size={15} />Set next review</button></div>
            )}

            <div className="st-log">
                {hasOlder && (
                    <div className="st-older">
                        <button type="button" className="st-btn" onClick={loadOlder} disabled={loadingOlder}>{loadingOlder && <Loader2 size={14} className="st-spin" />}Show earlier messages</button>
                    </div>
                )}
                {entries.map((e) => {
                    const d = dayLabel(e.createdAt); const head = d !== lastDay; lastDay = d;
                    return (
                        <div key={e.clientKey || e.id}>
                            {head && <div className="st-day"><span>{d}</span></div>}
                            <Entry e={e} meId={meId} who={who} names={names} meName={meName} onResend={resend} onDiscard={discard} onReply={onReply} onOpenImage={openImage} />
                        </div>
                    );
                })}
            </div>

            <div className="st-dock">
                <TypingLine names={typing.names} />
                <button type="button" className={`st-jump${far ? " show" : ""}`} onClick={smoothToBottom} aria-label="Jump to the latest message" aria-hidden={!far} tabIndex={far ? 0 : -1}>
                    <ArrowDown size={16} />Latest
                </button>
                {completed ? (
                    <div className="st-closedbar won">
                        <span><CheckCircle2 size={17} />This task is completed.</span>
                        {perms.canReopen && <button type="button" className="st-btn" disabled={busy} onClick={() => run("reopen")}>{busy ? <Loader2 size={16} className="st-spin" /> : <RotateCcw size={15} />}Reopen</button>}
                    </div>
                ) : !perms.canPost ? (
                    <p className="sc-closed">{perms.canAccept ? "Accept this task to write in the thread." : "You can read this task but not write in it."}</p>
                ) : (
                    <div className="st-compose">
                        {files.length > 0 && (
                            <div className="st-pend">{files.map((f) => (
                                <span key={f.id} className={`st-chip ${f.status}`} title={f.error || ""}>
                                    {f.status === "uploading" ? <Loader2 size={13} className="st-spin" /> : f.status === "error" ? <AlertCircle size={13} /> : <FileText size={13} />}
                                    <span className="n">{f.name}</span>
                                    <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}><X size={13} /></button>
                                </span>
                            ))}</div>
                        )}
                        <input ref={fileRef} type="file" multiple hidden accept={FILE_ACCEPT} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                        <ReplyBar r={replyTo} who={who} meId={meId} onClose={() => setReplyTo(null)} />
                        <MentionList options={mn.options} idx={mn.idx} onPick={mn.pick} />
                        {rec.state === "recording" ? (
                            <VoiceRecordingBar secs={rec.secs} onCancel={rec.cancel} onSend={rec.stop} />
                        ) : (
                            <div className="st-bar">
                                <button type="button" className="st-plus" aria-label="Attach files" onClick={() => fileRef.current?.click()}><Paperclip size={18} /></button>
                                <textarea ref={taRef} className="st-ta" rows={1} value={text} maxLength={4000} aria-label="Write an update"
                                    placeholder={others.length ? "Write an update… type @ to tag" : "Write an update…"} enterKeyHint={touch ? "enter" : "send"}
                                    onChange={(e) => { typing.emitTyping(!!e.target.value.trim()); setText(e.target.value); mn.detect(e.target.value, e.target.selectionStart); }}
                                    onBlur={() => typing.emitTyping(false)}
                                    onSelect={(e) => mn.detect(e.target.value, e.target.selectionStart)} onKeyDown={onKey}
                                    onPaste={(e) => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files); }} />
                                <SendOrMic canSend={canSend} hasContent={hasContent} rec={rec} onSend={send} />
                            </div>
                        )}
                        {note && <p className="st-err" role="alert">{note}</p>}
                        <small className="st-bar-h">{sendHint(touch, "@ to tag someone")}</small>
                    </div>
                )}
            </div>

            {ask && <ConfirmDialog {...ask} busy={busy} onCancel={() => setAsk(null)} onConfirm={() => run(ask.action)} />}
            {reviewOpen && <ReviewDialog task={task} busy={busy} onCancel={() => setReviewOpen(false)} onSave={(date) => run("review", { date })} />}
            {editing && <TaskEditSheet token={token} files={docs.list} task={task} meta={meta} onClose={() => setEditing(false)} onSaved={(r) => { setEditing(false); applyResult(r); say("Task updated."); }} />}
            {peopleOpen && (
                <TaskPeopleSheet token={token} task={task} people={parts} everyone={meta.people} perms={perms} meId={meId}
                    onClose={() => setPeopleOpen(false)} onChanged={(list) => { setParts(list); load(); }} />
            )}
            {viewer && <ImageViewer items={viewer.items} start={viewer.start} origin={viewer.origin} say={say} onClose={() => setViewer(null)} />}
            {toast}
        </div>
    );
}