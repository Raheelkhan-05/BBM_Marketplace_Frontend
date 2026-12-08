// channelHelpers.js — wording, defaults and checks for the four owned-channel services (seller side).
import { clean, effectiveTarget, emptyBrief, briefIssue, toBriefInput, labelOf } from "./extHelpers.js";

export const CHANNEL_KEYS = ["web_push", "buyer_newsletter", "whatsapp_broadcast", "email_campaign"];
export const isChannel = (s) => CHANNEL_KEYS.includes(s?.key);

export const TIMING = [
    ["asap", "As soon as possible"], ["morning", "Morning (9 am to 12 pm)"],
    ["afternoon", "Afternoon (12 pm to 4 pm)"], ["evening", "Evening (4 pm to 9 pm)"],
];
export const LIMITS = { pushTitle: 50, pushBody: 120, headline: 60, blurb: 200, subject: 80, preheader: 100, emailBody: 1500, cta: 24, waOffer: 150 };

// Must say the same as CONSENT_TEXT in services/extChannels.service.js (the server stores its own copy with the list).
export const CONSENT_TEXT = "I declare that every person on this list has agreed to receive messages from my business, and that I am allowed to share these details with BBM for this campaign. I understand BBM will add an unsubscribe or stop option and delete the list when the campaign ends.";

export const emptyChannel = () => ({
    title: "", body: "", cities: [], categories: [], timing: "asap",
    issueId: "", issueLabel: "", headline: "", blurb: "",
    subject: "", preheader: "", emailBody: "", ctaLabel: "View on BBM",
    waOffer: "", stagingId: "", listInfo: null,
});
export const emptyBriefFor = (service, contact = "") =>
    (isChannel(service) ? { ...emptyBrief(contact), channel: emptyChannel() } : emptyBrief(contact));

// The text the review step and the restricted-word check read as "the offer".
export function withOffer(service, b) {
    const c = b.channel || {};
    const offer = {
        web_push: `${clean(c.title)}. ${clean(c.body)}`,
        buyer_newsletter: `${clean(c.headline)}. ${clean(c.blurb)}`,
        email_campaign: `${clean(c.subject)}. ${clean(c.emailBody)}`.slice(0, 200),
        whatsapp_broadcast: clean(c.waOffer),
    }[service.key] || "";
    return { ...b, offer };
}

// First thing missing, in plain words. null = ready.
export function channelIssue(service, b, qty) {
    const c = b.channel || emptyChannel();
    const target = effectiveTarget(service, b);
    if (target === "product") {
        if (!b.submissionId) return "Choose the product to promote.";
        if (!b.productImageOk) return "This product has no picture. Choose another product.";
    }
    switch (service.key) {
        case "web_push":
            if (clean(c.title).length < 3) return "Write a title for your notification.";
            if (clean(c.body).length < 5) return "Write the message of your notification.";
            break;
        case "buyer_newsletter":
            if (!c.issueId) return "Choose the newsletter issue.";
            if (clean(c.headline).length < 5) return "Write a headline (at least 5 letters).";
            if (clean(c.blurb).length < 10) return "Write a short text (at least 10 letters).";
            break;
        case "email_campaign":
            if (!c.stagingId) return "Upload your contact list and press “Check my list”.";
            if (clean(c.subject).length < 5) return "Write the subject of your email.";
            if (String(c.emailBody || "").trim().length < 20) return "Write your email message (at least 20 letters).";
            break;
        case "whatsapp_broadcast":
            if (!c.stagingId) return "Upload your customer list and press “Check my list”.";
            if (clean(c.waOffer).length < 10) return "Write your offer in one short line.";
            if (c.listInfo && Number(c.listInfo.valid) > Number(qty)) return `Your list has ${c.listInfo.valid} contacts. Go back and choose at least ${c.listInfo.valid} messages.`;
            break;
        default: break;
    }
    const phone = String(b.contact || "").replace(/[^\d+()\- ]/g, "").trim();
    if (!/^[\d+()\- ]{8,20}$/.test(phone)) return "Enter a phone number where our team can reach you.";
    return null;
}
export const briefIssueFor = (service, b, qty) => (isChannel(service) ? channelIssue(service, b, qty) : briefIssue(service, b));

export function toBriefInputFor(service, b) {
    if (!isChannel(service)) return toBriefInput(service, b);
    const c = b.channel || emptyChannel();
    const target = effectiveTarget(service, b);
    return {
        contact: b.contact, notes: b.notes, images: b.images,
        ...(target ? { target } : {}), ...(target === "product" ? { submissionId: b.submissionId } : {}),
        channel: {
            title: c.title, body: c.body, cities: c.cities, categories: c.categories, timing: c.timing,
            issueId: c.issueId, headline: c.headline, blurb: c.blurb,
            subject: c.subject, preheader: c.preheader, emailBody: c.emailBody, ctaLabel: c.ctaLabel,
            stagingId: c.stagingId, waOffer: c.waOffer,
        },
    };
}

// [label, value] rows for the review step
export function channelRows(service, b) {
    const c = b.channel || emptyChannel();
    switch (service.key) {
        case "web_push": return [
            ["Title", c.title], ["Message", c.body],
            ["Buyers", `${c.cities.length ? c.cities.join(", ") : "All cities"} · ${c.categories.length ? c.categories.join(", ") : "all categories"}`],
            ["Best time", labelOf(TIMING, c.timing)],
        ];
        case "buyer_newsletter": return [["Issue", c.issueLabel], ["Headline", c.headline], ["Text", c.blurb]];
        case "email_campaign": return [["Subject", c.subject], ["People", `${c.listInfo?.valid || 0} contacts`]];
        case "whatsapp_broadcast": return [["Your offer", c.waOffer], ["People", `${c.listInfo?.valid || 0} customers`]];
        default: return [];
    }
}