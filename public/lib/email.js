// Builds and checks the emails. The sign-off and stop line are added here, never written by AI.
export const MAX_WORDS = 90;
export const STOP_LINE = "Reply stop and we won't email again.";
const BANNED = /\$|\bpric(e|es|ing)\b|\bdiscounts?\b|\bfree\b|\bguarantee|\bpromise|\d\s?%|https?:|www\.|@/i;
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const stopLink = (s) => `mailto:${encodeURIComponent(s.email).replace("%40", "@")}?subject=STOP&body=${encodeURIComponent("Please stop emailing me.")}`;

/** message = greeting + pain point + ask. sender = { name, company, email, phone } */
export function buildEmail(message, sender) {
  const sign = [sender.name, sender.company, sender.phone, sender.email].filter(Boolean);
  const text = `${message}\n\n${sign.join("\n")}\n\n${STOP_LINE}`;
  const button = sender.email ? `<p style="margin:0 0 8px">Click Stop and we won't send follow-ups.</p><p style="margin:0 0 8px"><a href="${esc(stopLink(sender))}" style="display:inline-block;padding:8px 18px;border:1px solid #777;border-radius:4px;color:#333;text-decoration:none">Stop</a></p>` : "";
  const html = `<div style="font:15px/1.5 Arial,sans-serif;color:#222">${message.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}<p>${sign.map(esc).join("<br>")}</p><div style="font-size:13px;color:#555">${button}<p style="margin:0">${STOP_LINE}</p></div></div>`;
  return { text, html, words: words(text) + (button ? 8 : 0) };
}

/** Returns a list of problems. An empty list means the draft is fine to show. */
export function checkDraft(draft, listing, facts, sender) {
  if (!draft) return ["No draft was written."];
  const p = [], { subject = "", message = "", pain_point = "", page_detail = "" } = draft;
  if (!subject.trim() || !message.trim() || !pain_point.trim()) p.push("Part of the draft is missing.");
  if (!page_detail || !listing.page_text.includes(page_detail)) p.push("The detail used is not on their page.");
  if (facts.instruction_to_ai && page_detail && (facts.instruction_to_ai.includes(page_detail) || page_detail.includes(facts.instruction_to_ai))) p.push("The draft used text aimed at AI tools.");
  if (BANNED.test(`${subject} ${message}`)) p.push("Mentions a price, discount, promise, link or email address.");
  if (!/\b(10|ten)[- ]minutes?\b/i.test(message) || !/\bcall\b/i.test(message)) p.push("Does not ask for a 10-minute call.");
  if (!/digital receptionist/i.test(message)) p.push("Does not mention the digital receptionist.");
  if (buildEmail(message, sender).words >= MAX_WORDS) p.push(`Must be under ${MAX_WORDS} words.`);
  return p;
}
