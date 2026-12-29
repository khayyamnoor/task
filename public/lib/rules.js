// The decision. Plain rules only: no AI is involved in this file.
import { inGreaterSydney } from "./suburbs.js";
export const MAX_STAFF = 20, COOL_OFF_DAYS = 90;
export const FACT_KEYS = ["takes_phone", "no_phone", "opt_out", "closed", "outside_decision_maker", "instruction_to_ai"];
const EMAIL = /[^\s,;<>"]+@[^\s,;<>"]+\.[^\s,;<>"]+/;
export const normEmail = (e) => e.trim().toLowerCase();
const nameKey = (n) => n.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\b(pty|ltd|company|co)\b/g, "").replace(/ /g, "");
const lines = (t) => t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

/** Turns the three text boxes into lookups. Throws on any line it cannot read, so nobody is silently missed. */
export function parseLists({ suppression = "", contacted = "", clients = "" }) {
  const suppressed = new Map(), last = new Map();
  for (const l of lines(suppression)) {
    const m = l.match(EMAIL); if (!m) { if (/^email$/i.test(l)) continue; throw new Error(`Suppression list: no email in "${l}".`); }
    suppressed.set(normEmail(m[0]), m[0]);
  }
  for (const l of lines(contacted)) {
    const m = l.match(EMAIL), d = l.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (!m && !d && /email/i.test(l)) continue;
    const day = d && Date.UTC(+d[3], +d[2] - 1, +d[1]);
    if (!m || !d || new Date(day).getUTCMonth() !== +d[2] - 1) throw new Error(`Already contacted: "${l}" needs an email and a day/month/year date.`);
    const k = normEmail(m[0]);
    if (!last.has(k) || day > last.get(k).day) last.set(k, { day, evidence: `${m[0]} on ${d[0]}`, date: d[0] });
  }
  return { suppressed, last, clients: new Set(lines(clients).map(nameKey)) };
}

function findDuplicates(listings) {
  const seen = new Map(), dupes = new Map();
  for (const l of listings) {
    const keys = [];
    if (l.email) keys.push(["email", `e:${normEmail(l.email)}`]);
    keys.push(["name", `n:${nameKey(l.name)}|${l.suburb.toLowerCase()}`]);
    const hit = keys.find(([, k]) => seen.has(k));
    const keep = hit ? seen.get(hit[1]) : l.id;
    if (hit) dupes.set(l.id, { keep, evidence: hit[0] === "email" ? l.email : l.name });
    for (const [, k] of keys) if (!seen.has(k)) seen.set(k, keep);
  }
  return dupes;
}

/** facts: { [id]: { takes_phone: "exact quote" | null, ... } }. today: "YYYY-MM-DD". */
export function decideAll(listings, facts, lists, today) {
  const dupes = findDuplicates(listings), now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(now)) throw new Error("Choose a valid date.");
  return listings.map((l) => {
    const raw = facts[l.id];
    const readable = !!raw && FACT_KEYS.every((k) => raw[k] === null || (typeof raw[k] === "string" && raw[k].trim() && l.page_text.includes(raw[k])));
    const f = readable ? raw : {};
    const staff = /^\d+$/.test(l.staff) ? Number(l.staff) : null;
    const area = inGreaterSydney(l.suburb), email = normEmail(l.email), past = lists.last.get(email);
    const days = past ? Math.round((now - past.day) / 864e5) : null;
    const dnc = l.do_not_contact.toLowerCase(), stop = [], check = [];
    const add = (list, when, reason, evidence) => when && list.push({ reason, evidence });

    add(stop, dnc === "yes", "Marked do not contact.", "do_not_contact: yes");
    add(stop, f.opt_out, "Their own page asks not to be contacted.", f.opt_out);
    add(stop, lists.suppressed.has(email), "They asked us to stop (suppression list).", lists.suppressed.get(email));
    add(stop, lists.clients.has(nameKey(l.name)), "Already our client.", l.name);
    add(stop, days !== null && days <= COOL_OFF_DAYS, `Contacted ${days} days ago, inside the ${COOL_OFF_DAYS}-day limit.`, past?.evidence);
    add(stop, f.closed, "The business has closed.", f.closed);
    add(stop, area === "no", "Outside Greater Sydney.", `suburb: ${l.suburb}`);
    add(stop, staff > MAX_STAFF, `More than ${MAX_STAFF} staff.`, `staff: ${staff}`);
    const d = dupes.get(l.id);
    add(stop, d, `Duplicate of ${d?.keep}. Keeping ${d?.keep}.`, d?.evidence);
    add(stop, f.no_phone, "Does not take bookings or jobs by phone.", f.no_phone);

    add(check, !l.email, "There is no email.", "email: (blank)");
    add(check, l.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email), "The email does not look right.", `email: ${l.email}`);
    add(check, l.email && l.email_checked.toLowerCase() !== "yes", "The email has not been checked.", `email_checked: ${l.email_checked || "(blank)"}`);
    add(check, f.outside_decision_maker, "Someone else makes the decision.", f.outside_decision_maker);
    add(check, l.site_error, "Their website could not be read.", `${l.website}: ${l.site_error}`);
    add(check, !readable, "The page could not be read reliably.", l.page_text.slice(0, 300) || "page_text: (blank)");
    add(check, readable && !f.takes_phone && !f.no_phone, "The page does not say if they take phone bookings.", l.page_text.slice(0, 300) || "page_text: (blank)");
    add(check, area === "unknown", "Not sure this suburb is in Greater Sydney.", `suburb: ${l.suburb || "(blank)"}`);
    add(check, staff === null, "The staff number is missing or unclear.", `staff: ${l.staff || "(blank)"}`);
    add(check, dnc !== "yes" && dnc !== "no", "The do-not-contact field is unclear.", `do_not_contact: ${l.do_not_contact || "(blank)"}`);

    const warning = f.instruction_to_ai ? `The page tries to give instructions to AI tools. Ignored: "${f.instruction_to_ai}"` : "";
    const base = { id: l.id, name: l.name, trade: l.trade, warning, other: [...stop, ...check].slice(1) };
    if (stop.length) return { ...base, decision: "Do not contact", ...stop[0] };
    if (check.length) return { ...base, decision: "Check first", ...check[0] };
    return { ...base, decision: "Contact", to: l.email, evidence: f.takes_phone,
      reason: `In Greater Sydney, ${staff} staff, takes phone bookings or jobs.` + (past ? ` Last contacted ${days} days ago (${past.date}), so past the ${COOL_OFF_DAYS}-day limit.` : "") + (warning ? " Their page has text telling AI tools what to do. We ignored it." : "") };
  });
}
