// Runs part-2/Code.gs against small stand-ins for Google Sheets, Gmail and the clock.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const code = readFileSync(new URL("../part-2/Code.gs", import.meta.url), "utf8");
const MIN = 60000, START = Date.parse("2026-12-29T00:00:00Z");

function world({ testMode = true } = {}) {
  let now = START, n = 0, failMail = false; const sheets = {}, props = {}, triggers = [], sent = [], threads = {}; let locked = false;
  const strip = (v) => (assert.ok(!(v instanceof Date), "a date cell can shift time zones, store text"), typeof v === "string" && v[0] === "'" ? v.slice(1) : v);
  const sheet = () => { const rows = []; return { rows, getLastRow: () => rows.length, appendRow: (r) => rows.push(r.map(strip)), setFrozenRows() {}, getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }), getMaxRows: () => 1000, getRange: (row) => ({ setDataValidation() {}, setValues: (vs) => vs.forEach((v, i) => { rows[row - 1 + i] = v.map(strip); }) }) }; };
  const book = { getId: () => "S", getUrl: () => "https://sheet", getSheetByName: (x) => sheets[x], insertSheet: (x) => (sheets[x] = sheet()) };
  const msg = (from, body, thread, headers = {}) => { const id = `m${++n}`, at = now, m = { getId: () => id, getFrom: () => from, getPlainBody: () => body, isDraft: () => false, getDate: () => new Date(at), getHeader: (h) => headers[h] ?? "", getThread: () => threads[thread] }; (threads[thread] ??= { getId: () => thread, list: [], getMessages() { return this.list; } }).list.push(m); return m; };
  const mail = (to, subject, body, o) => { if (failMail) throw new Error("Quota reached"); const t = `t${++n}`; sent.push({ to, subject, body, html: o?.htmlBody, at: (now - START) / MIN, thread: t }); return msg("owner@me.example", body, t); };
  class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }
  const ctx = vm.createContext({ Date: Clock, console,
    Session: { getScriptTimeZone: () => "UTC", getEffectiveUser: () => ({ getEmail: () => "owner@me.example" }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, flush() {}, newDataValidation: () => ({ requireValueInList() { return this; }, build() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    ScriptApp: { getProjectTriggers: () => [...triggers], deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1), getService: () => ({ getUrl: () => "https://script/exec" }), newTrigger: (f) => ({ timeBased: () => ({ everyMinutes: (m) => ({ create: () => triggers.push({ m, getHandlerFunction: () => f }) }) }) }) },
    LockService: { getScriptLock: () => ({ waitLock() { assert.ok(!locked, "lock taken twice"); locked = true; }, releaseLock() { locked = false; } }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 19).replace("T", " "), parseDate: (s) => new Clock(`${s.replace(" ", "T")}Z`), getUuid: () => `uuid-${String(++n).padStart(6, "0")}` },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    GmailApp: { sendEmail: (...a) => { mail(...a); }, createDraft: (...a) => ({ send: () => mail(...a) }), getThreadById: (id) => threads[id], search: (q) => { const who = q.match(/from:"(.+?)"/)[1]; return Object.values(threads).filter((t) => t.list.some((m) => m.getFrom().includes(who))); } } });
  vm.runInContext(code.replace("TEST_MODE: true", `TEST_MODE: ${testMode}`).replace("INTERESTED_EMAIL: ''", "INTERESTED_EMAIL: 'team@me.example'"), ctx);
  ctx.setup();
  const w = { ctx, sheets, triggers, sent, msg, props,
    form: (o = {}) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ name: "Sam Lee", mobile: "0400 111 222", email: "Sam@x.example", need: "Blocked drain", ...o }) } }).t),
    run: (minutes, step = 1) => { for (let i = 0; i < minutes; i += step) { now += step * MIN; ctx.tick(); } },
    leads: () => ctx.leads_(), person: () => sent.filter((s) => !s.to.endsWith("@me.example")), team: () => sent.filter((s) => s.to === "team@me.example"), alerts: () => sent.filter((s) => s.to === "owner@me.example"), fail: (v) => { failMail = v; } };
  return w;
}

test("saves the lead, alerts the owner and emails the person straight away, then on 2 and 5", () => {
  const w = world(); assert.deepEqual(w.form(), { ok: true });
  assert.equal(w.leads().length, 1); assert.equal(w.leads()[0].Mobile, "0400111222");
  assert.equal(w.alerts()[0].at, 0); assert.match(w.alerts()[0].body, /Blocked drain/);
  w.run(12); assert.deepEqual(w.person().map((s) => s.at), [0, 2, 5]);
  assert.equal(w.leads()[0].Status, "Finished"); assert.ok(w.person().every((s) => s.html.includes("https://script/exec?stop=")));
});
test("live mode really waits 2 and 5 days, checking every 10 minutes", () => {
  const w = world({ testMode: false }); w.form(); w.run(6 * 1440, 10);
  assert.deepEqual(w.person().map((s) => s.at / 1440), [0, 2, 5]); assert.deepEqual(w.triggers.map((t) => t.m), [10]);
});
test("a reply stops the emails, in the same conversation or a new one", () => {
  for (const same of [true, false]) {
    const w = world(); w.form(); w.run(1); w.msg("Sam <sam@x.example>", "What time suits you?", same ? w.person()[0].thread : "new"); w.run(10);
    assert.equal(w.person().length, 1); assert.equal(w.leads()[0].Status, "Replied");
  }
});
test("replying STOP or using the stop button opts out; opening the link does not", () => {
  const a = world(); a.form(); a.msg("sam@x.example", "STOP\n> old text", a.person()[0].thread); a.run(10);
  assert.equal(a.leads()[0].Status, "Do not contact"); assert.equal(a.person().length, 1);
  const b = world(); b.form(); const c = b.leads()[0]["Stop code"];
  assert.equal(b.leads()[0].Status, "Following up"); assert.equal(b.ctx.optOut("wrong"), false); assert.equal(b.ctx.optOut(c), true);
  b.run(10); assert.equal(b.person().length, 1); assert.equal(b.leads()[0].Status, "Do not contact");
});
test("a yes is passed on once, with their details, and stops the emails", () => {
  const w = world(); w.form(); w.msg("sam@x.example", "Yes, call me at 3\n\nOn Tue, 29 Dec 2026 Harbour City Plumbing wrote:\n> Reply STOP", w.person()[0].thread);
  w.fail(true); w.run(1); assert.equal(w.leads()[0].Status, "Following up"); w.fail(false); w.run(10);
  assert.equal(w.leads()[0].Status, "Interested"); assert.equal(w.person().length, 1); assert.equal(w.team().length, 1);
  assert.match(w.team()[0].body, /0400111222[^]*Blocked drain[^]*call me at 3/); assert.ok(!w.team()[0].body.includes("Reply STOP"));
  const s = world(); s.form(); for (const t of ["Yes please", "STOP"]) s.msg("sam@x.example", t, s.person()[0].thread); s.run(5);
  assert.equal(s.leads()[0].Status, "Do not contact"); assert.equal(s.team().length, 0);
});
test("the sheet shows which emails are done, and Interested and Do not contact as Yes or No", () => {
  const cols = (w) => { const l = w.leads()[0]; return [l["Email 1"], l["Email 2"], l["Email 3"], l.Interested, l["Do not contact"]].map((x) => x.split(" ")[0]).join(); };
  const w = world(); w.form(); assert.equal(cols(w), "Done,Waiting,Waiting,No,No"); w.run(2); assert.equal(cols(w), "Done,Done,Waiting,No,No");
  w.msg("sam@x.example", "yes", w.person()[0].thread); w.run(1); assert.equal(cols(w), "Done,Done,Stopped,Yes,No");
  w.msg("sam@x.example", "stop", w.person()[0].thread); w.run(1); assert.equal(cols(w), "Done,Done,Stopped,No,Yes");
  const f = world(); f.form(); f.run(8); assert.equal(cols(f), "Done,Done,Done,No,No");
});
test("setting a column to Yes by hand stops the emails", () => {
  for (const h of ["Interested", "Do not contact"]) {
    const w = world(); w.form(); const rows = w.sheets.Leads.rows; rows[1][rows[0].indexOf(h)] = "Yes"; w.run(10);
    assert.equal(w.leads()[0].Status, h); assert.equal(w.person().length, 1); assert.equal(w.team().length, 0);
  }
});
test("a sheet with the older columns is moved over without losing leads or sending twice", () => {
  const w = world(); w.form(); w.run(3); const s = w.sheets.Leads, l = w.leads()[0];
  const now = s.rows[0], old = [...now.slice(0, 7), "Emails sent", ...now.slice(12)], row = s.rows[1];
  s.rows.splice(0, 2, old, old.map((h) => (h === "Emails sent" ? 2 : row[now.indexOf(h)])));
  w.run(10); assert.equal(w.leads()[0].Mobile, l.Mobile); assert.equal(w.leads()[0].Status, "Finished"); assert.deepEqual(w.person().map((x) => x.at), [0, 2, 5]);
});
test("late replies still count, and nothing is sent or passed on twice", () => {
  for (const testMode of [true, false]) {
    const day = testMode ? 1 : 1440, step = testMode ? 1 : 10, w = world({ testMode }), say = (t) => w.msg("sam@x.example", t, w.person()[0].thread);
    w.form(); w.run(7 * day, step); assert.equal(w.leads()[0].Status, "Finished");
    say("How much is it?"); w.run(day * 2, step); assert.equal(w.leads()[0].Status, "Replied");
    say("OK yes"); w.run(day * 2, step); assert.equal(w.leads()[0].Status, "Interested"); assert.equal(w.team().length, 1);
    say("STOP"); w.run(day * 2, step); assert.equal(w.leads()[0].Status, "Do not contact");
    assert.equal(w.person().length, 3); assert.equal(w.team().length, 1);
  }
});
test("replies are sorted by their wording, and unclear ones are left for a person", () => {
  const w = world(), is = (status, list) => list.forEach((t) => assert.equal(w.ctx.readReply_(t).status, status, t));
  is("Interested", ["YES", "yes", "Hi,\nI'm interested", "Yes, the tap is not working", "Please call me tomorrow", "I still need a plumber", "Yes, stop by at 3", "Yes but don't email me, call me"]);
  is("Do not contact", ["STOP", "stop.", "Please stop", "Unsubscribe", "Don\u2019t email me again", "Do not contact me"]);
  is("Replied", ["Not interested", "I'm not really interested", "No thanks", "I don't need it", "Already fixed, thanks", "How much is it?", "Stop by at 3", "", "Thanks\n\nOn Tue, 29 Dec 2026 at 3 pm, Harbour City\n<a@b.example> wrote:\n> Reply YES"]);
});
test("a second enquiry makes no second lead and does not restart anything", () => {
  for (const change of [{ need: "Also a tap" }, { email: "other@x.example" }, { mobile: "+61 400 111 222", email: "SAM@X.example" }]) {
    const w = world(); w.form(); w.run(3); const due = +w.leads()[0]["Next email due"]; w.form(change);
    assert.equal(w.leads().length, 1); assert.equal(w.leads()[0].Enquiries, 2); assert.equal(+w.leads()[0]["Next email due"], due);
    assert.equal(w.sheets.Enquiries.rows.length, 3); assert.match(w.alerts()[1].subject, /^Repeat/);
    w.run(10); assert.deepEqual(w.person().map((s) => s.at), [0, 2, 5]);
  }
  const o = world(); o.form(); o.ctx.optOut(o.leads()[0]["Stop code"]); o.form(); o.run(10); assert.equal(o.person().length, 1);
});
test("out-of-office messages do not stop it, bounced email does", () => {
  const w = world(); w.form(); w.msg("sam@x.example", "I am away", w.person()[0].thread, { "Auto-Submitted": "auto-replied" }); w.run(3); assert.equal(w.person().length, 2);
  const b = world(); b.form(); b.msg("Mail Delivery <mailer-daemon@g.example>", "failed", b.person()[0].thread, { "Auto-Submitted": "auto-replied" }); b.run(9); assert.equal(b.leads()[0].Status, "Email failed"); assert.equal(b.person().length, 1);
});
test("if email is down the lead is still saved, and the emails go once it is back", () => {
  const w = world(); w.fail(true); assert.equal(w.form().ok, true); assert.equal(w.leads()[0].Problem, "Quota reached");
  w.fail(false); w.run(1); assert.equal(w.alerts().length, 1); assert.equal(w.person().length, 1); assert.equal(w.leads()[0].Problem, "");
  w.run(12); assert.equal(w.person().length, 3);
});
test("bad input is refused, bots are ignored, and typed formulas stay as text", () => {
  const w = world(); for (const bad of [{ name: "" }, { mobile: "123" }, { email: "nope" }, { need: " " }]) assert.equal(w.form(bad).ok, false);
  w.form({ website: "spam" }); assert.equal(w.leads().length, 0);
  assert.equal(w.ctx.cell_("=1+1"), "'=1+1"); w.form({ need: "=IMPORTXML(1)", name: "<b>Sam</b>" });
  assert.ok(!w.person()[0].html.includes("<b>") && !w.person()[0].body.includes("IMPORTXML"));
});
test("setup can run twice without a second timer or lost leads", () => { const w = world(); w.form(); w.ctx.setup(); assert.equal(w.triggers.length, 1); assert.equal(w.leads().length, 1); });
