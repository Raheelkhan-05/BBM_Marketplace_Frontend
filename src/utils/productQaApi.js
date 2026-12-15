// src/utils/productQaApi.js
import { apiGet, apiPost, apiPatch } from "./api.js";

export const listQuestions = (submissionId, token) => apiGet(`/product-qa/listings/${submissionId}/questions`, token);
export const askQuestion = (token, submissionId, body) => apiPost(`/product-qa/listings/${submissionId}/questions`, token, { body });
export const replyQuestion = (token, questionId, body) => apiPost(`/product-qa/questions/${questionId}/replies`, token, { body });
export const hideQuestion = (token, questionId, payload) => apiPatch(`/product-qa/questions/${questionId}/hide`, token, payload);
export const fetchInbox = (token, { status = "pending", offset = 0 } = {}) =>
    apiGet(`/product-qa/inbox?status=${status}&offset=${offset}`, token);
export const fetchInboxCount = (token) => apiGet("/product-qa/inbox/count", token);

// Every ProductQA on screen asks for its count at mount. Requests made within 40 ms are merged
// into ONE call (max 50 ids per call) and answers are cached for 30 s.
const TTL = 30000;
const cache = new Map();
const waiting = new Map();
let timer = null;

async function flush() {
    timer = null;
    const batch = new Map(waiting);
    waiting.clear();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        let counts = null;
        try {
            const res = await apiGet(`/product-qa/counts?ids=${chunk.join(",")}`);
            if (res?.success) counts = res.counts || {};
        } catch { /* leave counts null */ }
        chunk.forEach((id) => {
            const n = Number(counts?.[id]) || 0;
            if (counts) cache.set(id, { n, t: Date.now() });
            batch.get(id).forEach((resolve) => resolve(n));
        });
    }
}

export function fetchQaCount(id) {
    const hit = cache.get(id);
    if (hit && Date.now() - hit.t < TTL) return Promise.resolve(hit.n);
    return new Promise((resolve) => {
        if (!waiting.has(id)) waiting.set(id, []);
        waiting.get(id).push(resolve);
        if (!timer) timer = setTimeout(flush, 40);
    });
}
export const invalidateQaCount = (id) => cache.delete(id);