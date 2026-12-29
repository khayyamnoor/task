import { parseListings, toCsv, COLUMNS, outputTable } from "./lib/csv.js";
import { parseLists, decideAll } from "./lib/rules.js";
import { buildEmail, checkDraft } from "./lib/email.js";
import { readPage, writeDraft } from "./lib/basic.js";
import { fetchBusinesses } from "./lib/osm.js";
import { make500 } from "./sample/make500.js";
import sampleLists from "./sample/lists.js";
import sampleDrafts from "./sample/drafts.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const SAVED = ["suppression", "contacted", "clients", "s_name", "s_company", "s_email", "s_phone"];
let results = [], original = [], samples = [];
// Each tab is its own page with its own link, such as #contact.
const PAGES = {
  listings: { tab: "Listings" },
  contact: { tab: "Contact", decision: "Contact", note: "Good to contact. Read each email before you send it." },
  "check-first": { tab: "Check first", decision: "Check first", note: "A person needs to confirm something before anyone is contacted." },
  "do-not-contact": { tab: "Do not contact", decision: "Do not contact", note: "Leave these alone. Each one shows the rule that ruled it out." },
  csv: { tab: "CSV file", note: "Your original columns, then the decision, reason, evidence, subject and body. Scroll sideways to see them all." },
  how: { tab: "How it works" },
};
const LISTS = ["suppression", "contacted", "clients"];
let startPage = Object.hasOwn(PAGES, location.hash.slice(1)) ? location.hash.slice(1) : null; // keeps a shared tab link working
let demoLists = sampleLists; // lists put there by a demo button, so safe to replace

const localToday = () => { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
$("today").value = localToday();
for (const id of SAVED) { const v = localStorage.getItem(id); if (v !== null) $(id).value = v; }
const checkServer = () => fetch("/api/ai").then((r) => r.json()).then(({ ai, sites }) => {
  $("siteBox").hidden = !sites;
  if (!ai) return;
  const o = $("mode").options[1]; o.disabled = false; o.textContent = "AI (Claude)"; $("mode").value = "ai"; showPassword();
}).catch(() => {});
const showPassword = () => { $("pwBox").hidden = $("mode").value !== "ai" && !$("sites").checked; };
$("mode").onchange = $("sites").onchange = showPassword;

const ownLists = () => LISTS.some((k) => $(k).value.trim() && $(k).value !== demoLists[k] && $(k).value !== sampleLists[k]);
function load(listings, lists) {
  if (lists) {
    if (ownLists() && !confirm("This replaces your suppression, contacted and client lists with demo ones. Continue?")) return false;
    demoLists = lists; for (const [k, v] of Object.entries(lists)) $(k).value = v;
  }
  $("listings").value = toCsv(listings, [...COLUMNS, "website"]).slice(1); results = []; render();
  return true;
}
const sortNow = () => $("form").requestSubmit();
$("sample").onclick = () => load(samples, sampleLists) && sortNow();
$("test500").onclick = () => { const t = make500(samples, sampleLists.today); if (load(t.listings, t.lists)) sortNow(); };
$("keywords").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("osm").click(); } };
$("osm").onclick = async () => {
  $("osm").disabled = true; say("Finding businesses on OpenStreetMap...");
  try {
    const found = await fetchBusinesses($("keywords").value, 500); load(found);
    // Demo lists are cleared; the person's own lists always stay and are applied.
    if (!ownLists()) for (const k of LISTS) $(k).value = "";
    $("today").value = localToday(); say(`Found ${found.length} businesses: ${found.filter((l) => l.website).length} with a website, ${found.filter((l) => l.email).length} with an email. Now click Sort the leads.`);
  } catch (e) { say(e.message, true); }
  $("osm").disabled = false;
};
$("file").onchange = async (e) => { const f = e.target.files[0]; if (f) { $("listings").value = await f.text(); $("today").value = localToday(); results = []; render(); say(`${f.name} is loaded. Check the lists below, then click Sort the leads.`); } e.target.value = ""; };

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
  e.preventDefault(); $("go").disabled = true;
  try {
    const { listings, skipped } = parseListings($("listings").value);
    const given = listings.map((l) => ({ ...l })); // kept as provided, before any website text is added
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
    results = decideAll(listings, facts, lists, $("today").value); original = given;
    const byId = new Map(listings.map((l) => [l.id, l])), chosen = results.filter((r) => r.decision === "Contact");
    let drafts = {};
    if (ai && chosen.length) {
      // Text aimed at AI tools is removed before the page goes back for drafting.
      const clean = chosen.map((r) => { const l = byId.get(r.id), bad = facts[r.id].instruction_to_ai; return { ...l, page_text: bad ? l.page_text.replace(bad, "").trim() : l.page_text }; });
      const r = await ask("/api/ai", clean, visit ? 5 : 10, "Writing emails", forAi("draft")); drafts = r.out; if (r.failed) notes.push(`Some emails were not written. ${r.failed}`);
    }
    let usedSamples = false;
    for (const r of chosen) {
      const l = byId.get(r.id), isSample = samples.some((s) => s.id === l.id && s.name === l.name && s.page_text === l.page_text);
      const d = ai ? drafts[r.id] : (isSample && sampleDrafts[r.id]) || writeDraft(l, facts[r.id]);
      if (!ai && isSample) usedSamples = true;
      r.problems = checkDraft(d, l, facts[r.id], sender);
      if (!r.problems.length) { const m = buildEmail(d.message, sender); Object.assign(r, { pain_point: d.pain_point, subject: d.subject, body: m.text, html: m.html, words: m.words }); }
    }
    if (usedSamples) notes.push("Claude wrote these sample emails in advance. Other listings get set wording in Basic mode.");
    if (!sender.email) notes.push("Add your reply email to put the Stop button in the emails.");
    if (skipped.length) notes.push(`${skipped.length} line(s) were skipped because they do not have all the columns. First: "${skipped[0]}"`);
    $("notice").textContent = notes.join(" "); $("notice").hidden = !notes.length;
    say(`Done. ${listings.length} listings sorted.`);
    openPage(startPage ?? (chosen.length ? "contact" : "check-first")); startPage = null;
  } catch (err) { results = []; render(); say(err.message, true); }
  $("go").disabled = false;
};

const count = (d) => results.filter((r) => r.decision === d).length;
const page = () => { const h = location.hash.slice(1); return h === "how" || (results.length && Object.hasOwn(PAGES, h)) ? h : "listings"; };
function render() {
  const now = page(), { tab, decision, note } = PAGES[now];
  $("tabs").replaceChildren(...Object.entries(PAGES).filter(([k]) => k === "listings" || k === "how" || results.length).map(([k, p]) => {
    const a = el("a", p.decision ? `${p.tab} (${count(p.decision)})` : p.tab); a.href = `#${k}`; if (k === now) a.setAttribute("aria-current", "page"); return a;
  }));
  $("form").hidden = now !== "listings"; $("how").hidden = now !== "how"; $("results").hidden = now === "listings" || now === "how";
  $("rows").hidden = !decision; $("preview").hidden = now !== "csv";
  $("pageTitle").textContent = tab; $("pageNote").textContent = note ?? "";
  $("download").textContent = `Download CSV (all ${results.length} rows)`;
  const group = results.filter((r) => r.decision === decision);
  $("rows").replaceChildren(...(decision && !group.length ? [el("p", "No listings in this group.")] : group.map(card)));
  $("preview").replaceChildren(...(now === "csv" ? [sheet(file())] : []));
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
function openPage(name) { if (location.hash === `#${name}`) render(); else location.hash = name; }

// The rows exactly as they go into the file. The preview and the download both use this.
const file = () => outputTable(original, results);
function sheet({ rows, columns }) {
  const t = el("table"), head = el("tr"), body = el("tbody"), top = el("thead");
  head.append(...columns.map((c) => { const h = el("th", c); h.scope = "col"; return h; })); top.append(head);
  body.append(...rows.map((r) => { const tr = el("tr"); tr.append(...columns.map((c) => el("td", r[c], c))); return tr; }));
  t.append(top, body); return t;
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
  const { rows, columns } = file();
  const a = el("a"); a.href = URL.createObjectURL(new Blob([toCsv(rows, columns)], { type: "text/csv" }));
  a.download = "lead-decisions.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// First visit: show the 20 samples already sorted. Someone's own saved lists are left alone.
samples = parseListings(await fetch("/sample/listings.csv").then((r) => r.text())).listings;
render();
if (!ownLists()) { load(samples, sampleLists); sortNow(); } else startPage = null;
await checkServer();
