import { parseListings, toCsv } from "./lib/csv.js";
import { parseLists, decideAll } from "./lib/rules.js";
import { buildEmail, checkDraft } from "./lib/email.js";
import { readPage, writeDraft } from "./lib/basic.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const SAVED = ["suppression", "contacted", "clients", "s_name", "s_company", "s_email", "s_phone"];
let results = [], filter = "All";

const now = new Date(); $("today").value = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
for (const id of SAVED) { const v = localStorage.getItem(id); if (v !== null) $(id).value = v; }
fetch("/api/ai").then((r) => r.json()).then(({ ai, sites }) => {
  $("siteBox").hidden = !sites;
  if (!ai) return;
  const o = $("mode").options[1]; o.disabled = false; o.textContent = "AI (Claude)"; $("mode").value = "ai"; showPassword();
}).catch(() => {});
const showPassword = () => { $("pwBox").hidden = $("mode").value !== "ai" && !$("sites").checked; };
$("mode").onchange = $("sites").onchange = showPassword;

$("sample").onclick = async () => {
  const [csv, lists] = await Promise.all([fetch("/sample/listings.csv").then((r) => r.text()), import("./sample/lists.js")]);
  $("listings").value = csv; for (const [k, v] of Object.entries(lists.default)) $(k).value = v;
};
$("file").onchange = async (e) => { const f = e.target.files[0]; if (f) $("listings").value = await f.text(); e.target.value = ""; };

function say(text, error) { $("status").textContent = text; $("status").className = error ? "error" : ""; }

const forAi = (task) => (b) => ({ task, listings: b.map(({ id, name, trade, page_text }) => ({ id, name, trade, page_text })) });
async function ask(path, listings, size, label, toBody) {
  const batches = [], out = {}; let done = 0, failed = "";
  for (let i = 0; i < listings.length; i += size) batches.push(listings.slice(i, i + size));
  const worker = async () => {
    for (let b; (b = batches.shift());) {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "x-app-password": $("password").value },
        body: JSON.stringify(toBody(b)) }).catch(() => null);
      const data = await r?.json().catch(() => null);
      if (r?.ok && data) for (const { id, ...rest } of data.results) out[id] = rest;
      else { failed = data?.error ?? "The server did not answer."; if (r?.status === 401 || r?.status === 503) { batches.length = 0; throw new Error(failed); } }
      done += b.length; say(`${label}: ${done} of ${listings.length}`);
    }
  };
  say(`${label}: 0 of ${listings.length}`);
  await Promise.all([worker(), worker(), worker()]);
  return { out, failed };
}

$("form").onsubmit = async (e) => {
  e.preventDefault(); $("go").disabled = true; $("results").hidden = true;
  try {
    const { listings, skipped } = parseListings($("listings").value);
    const lists = parseLists({ suppression: $("suppression").value, contacted: $("contacted").value, clients: $("clients").value });
    for (const id of SAVED) localStorage.setItem(id, $(id).value);
    const sender = { name: $("s_name").value.trim(), company: $("s_company").value.trim(), email: $("s_email").value.trim(), phone: $("s_phone").value.trim() };
    const ai = $("mode").value === "ai", notes = [];
    const withSite = listings.filter((l) => l.website), visit = $("sites").checked && withSite.length > 0;
    if (visit) {
      const { out, failed } = await ask("/api/site", withSite, 4, "Visiting websites", (b) => ({ listings: b.map(({ id, website }) => ({ id, website })) }));
      for (const l of withSite) {
        const s = out[l.id];
        if (s?.text) l.page_text = [l.page_text, s.text].filter(Boolean).join("\n"); else l.site_error = s?.error ?? (failed || "The website could not be opened.");
      }
      const n = withSite.filter((l) => l.site_error).length;
      notes.push(`Visited ${withSite.length - n} of ${withSite.length} websites.${n ? " The rest need a person to look." : ""}`);
    } else if (withSite.length) notes.push("Websites were not visited, so only the page text in your list was used.");
    else if ($("sites").checked) notes.push("No listing has a website column, so nothing was visited.");
    let facts;
    if (ai) { const r = await ask("/api/ai", listings, visit ? 5 : 20, "Reading pages", forAi("read")); facts = r.out; if (r.failed) notes.push(`Some pages were not read, so they are in Check first. ${r.failed}`); }
    else { facts = Object.fromEntries(listings.map((l) => [l.id, readPage(l.page_text)])); notes.push("Basic mode can miss unusual wording. Read each page yourself before contacting anyone."); }
    results = decideAll(listings, facts, lists, $("today").value);
    const byId = new Map(listings.map((l) => [l.id, l])), chosen = results.filter((r) => r.decision === "Contact");
    let drafts = {};
    if (ai && chosen.length) {
      // Text aimed at AI tools is removed before the page goes back for drafting.
      const clean = chosen.map((r) => { const l = byId.get(r.id), bad = facts[r.id].instruction_to_ai; return { ...l, page_text: bad ? l.page_text.replace(bad, "").trim() : l.page_text }; });
      const r = await ask("/api/ai", clean, visit ? 5 : 10, "Writing emails", forAi("draft")); drafts = r.out; if (r.failed) notes.push(`Some emails were not written. ${r.failed}`);
    }
    for (const r of chosen) {
      const l = byId.get(r.id), d = ai ? drafts[r.id] : writeDraft(l, facts[r.id]);
      r.problems = checkDraft(d, l, facts[r.id], sender);
      if (!r.problems.length) { const m = buildEmail(d.message, sender); Object.assign(r, { pain_point: d.pain_point, subject: d.subject, body: m.text, html: m.html, words: m.words }); }
    }
    if (!sender.email) notes.push("Add your reply email to put the Stop button in the emails.");
    if (skipped.length) notes.push(`${skipped.length} line(s) were skipped because they do not have all the columns. First: "${skipped[0]}"`);
    $("notice").textContent = notes.join(" "); $("notice").hidden = !notes.length;
    filter = "All"; $("results").hidden = false; render(); say(`Done. ${listings.length} listings sorted.`);
  } catch (err) { say(err.message, true); }
  $("go").disabled = false;
};

function render() {
  const count = (d) => results.filter((r) => d === "All" || r.decision === d).length;
  $("filters").replaceChildren(...["All", "Contact", "Check first", "Do not contact"].map((d) => {
    const b = el("button", `${d} (${count(d)})`); b.type = "button"; b.setAttribute("aria-pressed", d === filter); b.onclick = () => { filter = d; render(); }; return b;
  }));
  $("rows").replaceChildren(...results.filter((r) => filter === "All" || r.decision === filter).map(card));
}

function card(r) {
  const c = el("article", "", `row ${r.decision.split(" ")[0]}`), top = el("div", "", "top");
  top.append(el("b", r.name), el("span", `${r.id} · ${r.trade}`, "id"), el("span", r.decision, "tag"));
  c.append(top, el("p", r.reason), el("p", `Evidence: ${r.evidence}`, "evidence"));
  if (r.other.length) c.append(el("p", `Also: ${r.other.map((o) => o.reason).join(" ")}`, "evidence"));
  if (r.warning) c.append(el("p", r.warning, "warn"));
  if (r.problems?.length) c.append(el("p", `Email needs writing by hand. ${r.problems.join(" ")}`, "warn"));
  if (r.body) {
    const m = el("div", "", "mail"), dl = el("dl");
    for (const [k, v] of [["Pain point", r.pain_point], ["To", r.to], ["Subject", r.subject], ["Words", String(r.words)]]) dl.append(el("dt", k), el("dd", v));
    const p = el("div", "", "preview"); p.innerHTML = r.html; // buildEmail escapes every value
    const copy = el("button", "Copy email"); copy.type = "button";
    copy.onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([r.body], { type: "text/plain" }), "text/html": new Blob([r.html], { type: "text/html" }) })]); copy.textContent = "Copied"; }
      catch { copy.textContent = "Could not copy"; }
      setTimeout(() => { copy.textContent = "Copy email"; }, 1500);
    };
    m.append(dl, p, copy); c.append(m);
  }
  return c;
}

$("download").onclick = () => {
  const rows = results.map((r) => ({ ...r, reason: r.problems?.length ? `${r.reason} Email needs writing by hand.` : r.reason }));
  const a = el("a"); a.href = URL.createObjectURL(new Blob([toCsv(rows, ["id", "decision", "reason", "evidence", "to", "pain_point", "subject", "body"])], { type: "text/csv" }));
  a.download = "lead-decisions.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
