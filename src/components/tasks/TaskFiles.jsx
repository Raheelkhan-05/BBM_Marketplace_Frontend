// src/components/tasks/TaskFiles.jsx: files, photos and voice notes for a task description.
import { useEffect, useRef, useState } from "react";
import { AlertCircle, FileText, Loader2, Paperclip, X } from "lucide-react";
import { VoiceRecordingBar, SendOrMic, useVoiceRecorder } from "../team/chat/VoiceNote.jsx";
import { isImage, readImageSize } from "../team/chat/ChatMedia.jsx";
import { uploadTaskFile } from "../../utils/tasksApi.js";
import "../sales/sales-chat.css";

const ALLOWED = /\.(jpe?g|png|webp|gif|heic|pdf|docx?|xlsx?|csv|txt|pptx?|webm|ogg|m4a|mp3|wav|aac)$/i;
const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.heic,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.webm,.ogg,.m4a,.mp3,.wav,.aac";
const MAX = 10;
const MAX_SIZE = 15 * 1024 * 1024;

export default function TaskFiles({ token, initial = [], onChange }) {
    const [files, setFiles] = useState(() => initial.map(({ url, ...a }) => ({ id: a.path, name: a.name, status: "done", attachment: a })));
    const [note, setNote] = useState("");
    const input = useRef(null);
    const count = useRef(files.length);
    count.current = files.length;

    useEffect(() => {
        onChange({
            list: files.filter((f) => f.status === "done").map((f) => f.attachment),
            uploading: files.some((f) => f.status === "uploading"),
            failed: files.some((f) => f.status === "error"),
        });
    }, [files, onChange]);

    const upload = async (file, extra = {}) => {
        if (count.current >= MAX) return setNote(`You can attach up to ${MAX} files.`);
        if (!ALLOWED.test(file.name)) return setNote(`${file.name}: this file type isn't supported.`);
        if (file.size > MAX_SIZE) return setNote(`${file.name} is larger than 15 MB.`);
        count.current += 1;
        setNote("");
        const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        setFiles((p) => [...p, { id, name: file.name, status: "uploading" }]);
        const dims = isImage(file) ? readImageSize(file).catch(() => null) : null;
        const r = await uploadTaskFile(token, null, file);
        const size = r.success ? await dims : null;
        setFiles((p) => p.map((f) => (f.id !== id ? f
            : r.success ? { ...f, status: "done", attachment: { ...r.attachment, ...size, ...extra } }
                : { ...f, status: "error", error: r.message })));
    };

    const rec = useVoiceRecorder({
        onDone: ({ blob, type, duration }) => {
            const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
            upload(new File([blob], `voice-${Date.now()}.${ext}`, { type }), { duration });
        },
        onError: setNote,
    });

    return (
        <div className="st-f">
            <label>Attachments <i>(optional)</i></label>
            {files.length > 0 && (
                <div className="st-pend">{files.map((f) => (
                    <span key={f.id} className={`st-chip ${f.status}`} title={f.error || f.name}>
                        {f.status === "uploading" ? <Loader2 size={13} className="st-spin" /> : f.status === "error" ? <AlertCircle size={13} /> : <FileText size={13} />}
                        <span className="n">{f.name}</span>
                        <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}><X size={13} /></button>
                    </span>
                ))}</div>
            )}
            <input ref={input} type="file" multiple hidden accept={ACCEPT}
                onChange={(e) => { Array.from(e.target.files || []).forEach((f) => upload(f)); e.target.value = ""; }} />
            {rec.state === "recording" ? (
                <VoiceRecordingBar secs={rec.secs} onCancel={rec.cancel} onSend={rec.stop} />
            ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button type="button" className="st-btn" onClick={() => input.current?.click()}><Paperclip size={16} />Add files or photos</button>
                    <SendOrMic canSend={false} hasContent={false} rec={rec} onSend={() => { }} />
                </div>
            )}
            {note && <p className="st-err" role="alert">{note}</p>}
        </div>
    );
}