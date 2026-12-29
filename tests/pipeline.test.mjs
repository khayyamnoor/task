import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { COLUMNS, parseListings, toCsv, parseTable } from "../public/lib/csv.js";
import { parseLists, decideAll } from "../public/lib/rules.js";
import { buildEmail, checkDraft } from "../public/lib/email.js";
import { readPage, writeDraft } from "../public/lib/basic.js";
import { isPublicIp, checkUrl, robotsAllows, toText, findLinks } from "../server/website.js";
import { make500 } from "../public/sample/make500.js";
import { toListings, parseKeywords, buildQuery } from "../public/lib/osm.js";
import sample from "../public/sample/lists.js";

const csv = readFileSync(new URL("../public/sample/listings.csv", import.meta.url), "utf8");
const { listings } = parseListings(csv), lists = parseLists(sample);
const read = (ls) => Object.fromEntries(ls.map((l) => [l.id, readPage(l.page_text)]));
const run = (ls, f = read(ls)) => decideAll(ls, f, lists, sample.today);
const sender = { name: "Mark Dixon", company: "Saas33", email: "mark@example.com", phone: "02 5550 0000" };
const ids = (rs, d) => rs.filter((r) => r.decision === d).map((r) => r.id).join(" ");
const base = { ...listings[1], id: "X1", name: "Test Co", email: "x@test.example" };
const one = (change) => run([{ ...base, ...change }])[0];

test("sample of 20 gets the expected decisions", () => {
  const r = run(listings);
  assert.equal(ids(r, "Contact"), "B02 B08 B10 B14 B20");
  assert.equal(ids(r, "Check first"), "B04 B12 B16");
  assert.equal(r.length, 20);
  assert.match(r[14].reason, /Duplicate of B14/);
  assert.equal(r[17].evidence, "Help@InnerWestLocksmiths.example");
  assert.match(r[19].warning, /AI assistants/);
  assert.equal(r[19].to, "quotes@reliableremovals.example");
});
test("every sample email passes the checks, with full contact details", () => {
  const f = read(listings);
  for (const r of run(listings).filter((r) => r.decision === "Contact")) {
    const l = listings.find((l) => l.id === r.id), d = writeDraft(l, f[l.id]);
    assert.deepEqual(checkDraft(d, l, f[l.id], sender), [], l.id);
  }
});
test("friendly wording is not mistaken for a no", () => {
  assert.equal(one({ page_text: "No job too small, call for bookings." }).decision, "Contact");
  assert.equal(one({ page_text: "Call us. Please do not email us offers." }).decision, "Do not contact");
});
test("ordinary website wording is not a false alarm", () => {
  const f = readPage("Two simple AI tools for small businesses.\nNo spam, and you can opt out any time.");
  assert.equal(f.instruction_to_ai, null); assert.equal(f.opt_out, null);
});
test("limits: 20 staff and day 91 pass; 21 staff and day 90 do not", () => {
  assert.equal(one({ staff: "20" }).decision, "Contact");
  assert.equal(one({ staff: "21" }).decision, "Do not contact");
  const on = (d) => decideAll([base], read([base]), parseLists({ contacted: `X@test.example on ${d}` }), sample.today)[0].decision;
  assert.equal(on("30/09/2026"), "Do not contact"); assert.equal(on("29/09/2026"), "Contact");
});
test("anything missing or unclear goes to check first", () => {
  for (const c of [{ staff: "" }, { suburb: "Atlantis" }, { suburb: "Gosford" }, { do_not_contact: "" }, { email_checked: "" }, { page_text: "Nice shop." }]) assert.equal(one(c).decision, "Check first", JSON.stringify(c));
  assert.equal(run([base], {})[0].decision, "Check first");
  assert.equal(run([base], { X1: { ...readPage(base.page_text), takes_phone: "Invented quote" } })[0].decision, "Check first");
});
test("unreadable list lines are an error, never skipped", () => {
  assert.throws(() => parseLists({ suppression: "Bob from the cafe" }));
  assert.throws(() => parseLists({ contacted: "a@b.example on 31/02/2026" }));
});
test("bad drafts are rejected", () => {
  const f = readPage(base.page_text), good = writeDraft(base, f), bad = (c) => checkDraft({ ...good, ...c }, base, f, sender).length > 0;
  assert.equal(bad({}), false);
  assert.ok(bad({ message: good.message + " We offer a discount." }) && bad({ page_detail: "Not there" }) && bad({ message: good.message + " word".repeat(40) }));
});
test("email html escapes page text and carries the stop button", () => {
  const m = buildEmail("Hi <img src=x>", sender);
  assert.ok(!m.html.includes("<img") && m.html.includes("mailto:mark@example.com?subject=STOP") && m.text.endsWith("Reply stop and we won't email again."));
});
test("spreadsheet paste without headings works, and csv output is safe", () => {
  const tsv = "email_checked\tdo_not_contact\tpage_text\n" + listings.map((l) => COLUMNS.map((c) => l[c]).join("\t")).join("\n");
  const p = parseListings(tsv); assert.equal(p.listings.length, 20); assert.equal(p.skipped.length, 1);
  assert.deepEqual(parseTable(toCsv([{ a: '=1,"x"\ny' }], ["a"]).slice(1), ",")[1], ["'=1,\"x\"\ny"]);
});
test("website reader refuses private addresses and odd urls", () => {
  for (const ip of ["127.0.0.1", "10.1.1.1", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.0.1", "::1"]) assert.equal(isPublicIp(ip), false, ip);
  assert.equal(isPublicIp("8.8.8.8"), true);
  for (const u of ["http://127.0.0.1", "http://2130706433", "http://[::1]/", "http://localhost", "ftp://a.com", "https://a.com:8080", "https://u:p@a.com"]) assert.throws(() => checkUrl(u), u);
  assert.equal(checkUrl("shop.com.au").href, "https://shop.com.au/");
});
test("website reader follows robots.txt, cleans text and finds contact and about pages", () => {
  const r = "User-agent: other\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/ok";
  assert.deepEqual(["/", "/private/x", "/private/ok"].map((p) => robotsAllows(r, p)), [true, false, true]);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/"), false);
  const h = `<head><title>x</title></head><script>bad()</script><p>We don&#39;t take <b>phone</b> bookings.</p><a href="/contact-us#x">C</a><a href="https://else.com/about">A</a>`;
  assert.deepEqual(toText(h).slice(0, 1), ["We don't take phone bookings."]);
  assert.deepEqual(findLinks(h, new URL("https://a.com/")).map(String), ["https://a.com/contact-us"]);
});
test("website column is optional, and an unread website means check first", () => {
  const p = parseListings(csv.split("\n").map((l, i) => l.trim() && l.trim() + (i ? ",shop.example" : ",website")).join("\n"));
  assert.equal(p.listings[1].website, "shop.example");
  assert.equal(one({ website: "shop.example", site_error: "The website was not found." }).decision, "Check first");
});
test("500 listings: right totals", () => {
  const { listings: big, lists: own } = make500(listings, sample.today);
  const r = decideAll(big, read(big), parseLists(own), own.today), n = (d) => r.filter((x) => x.decision === d).length;
  assert.deepEqual([r.length, n("Contact"), n("Check first"), n("Do not contact")], [500, 125, 75, 300]);
});
test("OpenStreetMap rows are never marked contact without a person's check", () => {
  const ls = toListings([{ type: "node", id: 1, tags: { name: "A", craft: "plumber", phone: "1" } }, { type: "way", id: 2, tags: { name: "B, Co", shop: "car_repair", "contact:email": "b@b.example", website: "b.example", "addr:suburb": "Bondi" } }], 500);
  assert.deepEqual([ls[0].id, ls[0].email, ls[0].trade], ["OSM-w2", "b@b.example", "car repair"]);
  assert.ok(run(ls).every((r) => r.decision === "Check first"));
});
test("keywords become a safe OpenStreetMap search", () => {
  assert.deepEqual(parseKeywords("Plumbers, dentist ,, plumbers"), ["plumbers", "dentist"]);
  assert.match(buildQuery(["plumbers", "air conditioning"]), /\(plumb\|hvac\|air\[ _\]condition\)/);
  for (const bad of ["ab", Array.from({ length: 11 }, (_, i) => `word${i}`).join(",")]) assert.throws(() => parseKeywords(bad));
  assert.ok(!/["\\\]\[(){}.*|^$~]/.test(parseKeywords('plumb"][name~".*"](x)|^$\\').join("")));
});
test("the brief's own table, with a type heading, reads correctly", () => {
  const p = parseListings([COLUMNS.map((c) => (c === "trade" ? "type" : c)).join("\t"), ...listings.map((l) => COLUMNS.map((c) => l[c]).join("\t"))].join("\n"));
  assert.equal(p.skipped.length, 0); assert.deepEqual(p.listings, listings);
});
test("hand-in file keeps every original value and adds the five answer columns", () => {
  const t = parseTable(readFileSync(new URL("../results/sample-results.csv", import.meta.url), "utf8").slice(1), ",");
  assert.deepEqual(t[0], ["id", "name", "suburb", "type", "staff", "email", "email_checked", "do_not_contact", "page_text", "decision", "reason", "evidence", "subject", "body"]);
  assert.deepEqual(t.slice(1).map((r) => r.slice(0, 9)), listings.map((l) => COLUMNS.map((c) => l[c])));
  const mails = t.slice(1).filter((r) => r[13]);
  assert.equal(mails.length, 5); for (const r of mails) assert.ok(r[13].split(/\s+/).length < 90);
});
test("AI endpoint: locked without a password, and sends a valid request", async () => {
  let sent;
  const facts = { id: "B02", takes_phone: "Bookings by phone only, 7am to 4pm weekdays.", no_phone: null, opt_out: null, closed: null, outside_decision_maker: null, instruction_to_ai: null };
  const srv = createServer(async (q, s) => { let b = ""; for await (const c of q) b += c; sent = JSON.parse(b); s.setHeader("content-type", "application/json");
    s.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: JSON.stringify({ results: [facts, { ...facts, id: "other" }] }) }] })); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${srv.address().port}`, ANTHROPIC_API_KEY: "test", APP_PASSWORD: "pw" });
  const { POST } = await import("../api/ai.js");
  const { id, name, trade, page_text } = listings[1];
  const call = (pw) => POST(new Request("http://x/api/ai", { method: "POST", headers: { "x-app-password": pw }, body: JSON.stringify({ task: "read", listings: [{ id, name, trade, page_text }] }) }));
  assert.equal((await call("nope")).status, 401); assert.equal(sent, undefined);
  const ok = await call("pw"); assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).results, [facts]);
  assert.equal(sent.model, "claude-opus-5-6"); assert.equal(sent.output_config.format.type, "json_schema");
  srv.close();
});
