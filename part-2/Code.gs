/**
 * Harbour City Plumbing: enquiry form, lead list and follow-up emails.
 * Lives inside a Google Sheet. Setup steps are in README.md.
 */
const CONFIG = {
  BUSINESS: 'Harbour City Plumbing',
  // true: the day 2 and day 5 emails go after 2 and 5 MINUTES. false: real days.
  TEST_MODE: true,
  OWNER_EMAIL: '', // blank = the Google account that runs this script
};

const HEADERS = ['Lead ID', 'Created', 'Name', 'Mobile', 'Email', 'What they need', 'Status', 'Emails sent', 'Last email', 'Next email due',
  'Enquiries', 'Last enquiry', 'Why it stopped', 'Owner alerted', 'Problem', 'Thread IDs', 'Message IDs', 'Stop code'];
const LOG_HEADERS = ['Time', 'Lead ID', 'Name', 'Mobile', 'Email', 'What they need', 'New or repeat'];
const FOLLOWING = 'Following up';
// Times are kept as text in the script's time zone. Real date cells shifted by hours when Sheets saved and reloaded them.
const TIME_FORMAT = 'yyyy-MM-dd HH:mm:ss';
const TIME_COLUMNS = ['Created', 'Last email', 'Next email due', 'Last enquiry', 'Owner alerted'];

function unit_() { return CONFIG.TEST_MODE ? 60 * 1000 : 24 * 60 * 60 * 1000; }
function waits_() { return [0, 2 * unit_(), 5 * unit_()]; } // counted from the first enquiry
function owner_() { return CONFIG.OWNER_EMAIL || Session.getEffectiveUser().getEmail(); }

// ---------- Setup ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Follow-ups').addItem('Set up / apply changes', 'setup').addItem('Check now', 'tick').addToUi();
}

/** Safe to run again. Run it after changing TEST_MODE. */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', book.getId());
  [['Leads', HEADERS], ['Enquiries', LOG_HEADERS]].forEach(([name, headers]) => {
    const s = book.getSheetByName(name) || book.insertSheet(name);
    if (s.getLastRow() === 0) { s.appendRow(headers); s.setFrozenRows(1); }
  });
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'tick').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(CONFIG.TEST_MODE ? 1 : 10).create();
}

// ---------- Web pages ----------

function doGet(e) {
  rememberUrl_();
  const code = e && e.parameter && e.parameter.stop;
  const page = HtmlService.createTemplateFromFile('Form');
  page.stopCode = code ? String(code).slice(0, 60) : '';
  page.business = CONFIG.BUSINESS;
  return page.evaluate().setTitle(CONFIG.BUSINESS).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Lets another website send enquiries here as JSON. */
function doPost(e) {
  let out;
  try { rememberUrl_(); out = submitEnquiry(JSON.parse(e.postData.contents)); }
  catch (err) { out = { ok: false, message: 'Sorry, that did not work. Please try again.' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function rememberUrl_() {
  const url = ScriptApp.getService().getUrl();
  if (url && /\/exec$/.test(url)) PropertiesService.getScriptProperties().setProperty('FORM_URL', url);
}

// ---------- New enquiries ----------

function submitEnquiry(input) {
  const v = clean_(input || {});
  if (v.trap) return { ok: true }; // hidden box filled in: a bot
  if (v.problem) return { ok: false, message: v.problem };
  return locked_(() => {
    const now = new Date(), found = leads_().find((l) => same_(l, v));
    const id = found ? found['Lead ID'] : Utilities.getUuid().slice(0, 8);
    sheet_('Enquiries').appendRow([now, id, v.name, v.mobile, v.email, v.need, found ? 'Repeat' : 'New'].map(cell_));
    if (found) {
      // Same person: keep one lead and leave the follow-up exactly where it is.
      found.Enquiries = Number(found.Enquiries) + 1; found['Last enquiry'] = now;
      save_(found); attempt_(found, () => alert_(found, v, true));
      return { ok: true };
    }
    const lead = { 'Lead ID': id, Created: now, Name: v.name, Mobile: v.mobile, Email: v.email, 'What they need': v.need, Status: FOLLOWING, 'Emails sent': 0,
      'Last email': '', 'Next email due': now, Enquiries: 1, 'Last enquiry': now, 'Why it stopped': '', 'Owner alerted': '', Problem: '', 'Thread IDs': '', 'Message IDs': '', 'Stop code': Utilities.getUuid() };
    save_(lead); // saved before any email, so an email problem never loses a lead
    attempt_(lead, () => { alert_(lead, v, false); lead['Owner alerted'] = new Date(); });
    attempt_(lead, () => sendNext_(lead));
    return { ok: true };
  });
}

function clean_(i) {
  const text = (x, max) => String(x == null ? '' : x).replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);
  const v = { name: text(i.name, 80).replace(/\s+/g, ' '), mobile: normMobile_(text(i.mobile, 30)), email: text(i.email, 120).toLowerCase(), need: text(i.need, 1000), trap: text(i.website, 100) };
  if (!v.name) v.problem = 'Please add your name.';
  else if (!/^0[2-578]\d{8}$/.test(v.mobile)) v.problem = 'Please add a valid Australian phone number.';
  else if (!/^[^\s@<>",;:()]+@[^\s@<>",;:()]+\.[a-z]{2,}$/.test(v.email)) v.problem = 'Please add a valid email address.';
  else if (!v.need) v.problem = 'Please tell us what you need.';
  return v;
}
function normMobile_(m) { return String(m).replace(/\D/g, '').replace(/^(00)?61(?=\d{9}$)/, '0'); }
function same_(lead, v) { return String(lead.Email).toLowerCase() === v.email || normMobile_(lead.Mobile) === v.mobile; }

// ---------- Emails ----------

function alert_(lead, v, repeat) {
  const url = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getUrl();
  GmailApp.sendEmail(owner_(), (repeat ? 'Repeat enquiry: ' : 'New enquiry: ') + v.name,
    (repeat ? 'This person is already a lead (' + lead.Status + '). No new lead was made and their follow-up was not restarted.\n\n' : '') +
    'Name: ' + v.name + '\nMobile: ' + v.mobile + '\nEmail: ' + v.email + '\n\nWhat they need:\n' + v.need + '\n\nAll leads: ' + url,
    { name: CONFIG.BUSINESS + ' leads', replyTo: v.email });
}

/** The person's own words are not repeated in these emails, so the form cannot be used to send someone else's message. */
function emailText_(lead, n) {
  const first = String(lead.Name).split(' ')[0].replace(/[^\p{L}'-]/gu, '').slice(0, 30) || 'there';
  return [
    { subject: 'We got your enquiry', body: 'Hi ' + first + ',\n\nThanks for getting in touch with ' + CONFIG.BUSINESS + '. Your enquiry has come through, and we will call you on ' + lead.Mobile + '.\n\nIf you want to add anything, or there is a good time to call, just reply to this email.' },
    { subject: 'Do you still need a plumber?', body: 'Hi ' + first + ',\n\nJust checking in on your enquiry. Do you still need a hand?\n\nReply with a good time to call and we will take it from there.' },
    { subject: 'Last check on your enquiry', body: 'Hi ' + first + ',\n\nThis is our last email about your enquiry. If you still need a plumber, reply here and we will sort out a time.\n\nIf it is already fixed, there is nothing you need to do.' },
  ][n];
}

function sendNext_(lead) {
  const n = Number(lead['Emails sent']), mail = emailText_(lead, n), url = PropertiesService.getScriptProperties().getProperty('FORM_URL');
  const link = url ? url + '?stop=' + lead['Stop code'] : '';
  const end = '\n\n' + CONFIG.BUSINESS + '\n\nReply STOP and we won\'t email again';
  const html = '<div style="font:15px/1.5 Arial,sans-serif;color:#222">' + escape_(mail.body + '\n\n' + CONFIG.BUSINESS).replace(/\n/g, '<br>') +
    '<p style="font-size:13px;color:#555">Reply STOP and we won\'t email again' + (link ? ', or <a href="' + escape_(link) + '">stop these emails</a>' : '') + '.</p></div>';
  const sent = GmailApp.createDraft(lead.Email, mail.subject, mail.body + end + (link ? ', or use this link: ' + link : '.'), { htmlBody: html, name: CONFIG.BUSINESS }).send();
  const now = new Date(), waits = waits_();
  lead['Emails sent'] = n + 1; lead['Last email'] = now; lead.Problem = '';
  lead['Thread IDs'] = add_(lead['Thread IDs'], sent.getThread().getId()); lead['Message IDs'] = add_(lead['Message IDs'], sent.getId());
  if (n + 1 < waits.length) {
    // Never closer together than planned, even if a check ran late.
    lead['Next email due'] = new Date(Math.max(new Date(lead.Created).getTime() + waits[n + 1], now.getTime() + (waits[n + 1] - waits[n]) - (n ? 0 : unit_() / 2)));
  } else stop_(lead, 'Finished', 'All 3 emails sent');
  save_(lead);
}

// ---------- The regular check ----------

function tick() {
  leads_().filter((l) => l.Status === FOLLOWING).forEach(({ 'Lead ID': id }) => locked_(() => {
    const lead = leads_().find((l) => l['Lead ID'] === id); // read again: it may have changed
    if (!lead || lead.Status !== FOLLOWING) return;
    attempt_(lead, () => {
      if (!lead['Owner alerted']) { alert_(lead, { name: lead.Name, mobile: lead.Mobile, email: lead.Email, need: lead['What they need'] }, false); lead['Owner alerted'] = new Date(); save_(lead); }
      const reply = findReply_(lead); // always looked for right before sending
      if (reply) { stop_(lead, reply.status, reply.why); save_(lead); return; }
      if (new Date(lead['Next email due']).getTime() <= Date.now()) sendNext_(lead);
    });
  }));
}

/** Any message in our conversations that we did not send, or any newer email from their address. */
function findReply_(lead) {
  const ours = String(lead['Message IDs']).split(',').filter(Boolean);
  let messages = [];
  String(lead['Thread IDs']).split(',').filter(Boolean).forEach((id) => { const t = GmailApp.getThreadById(id); if (t) messages = messages.concat(t.getMessages()); });
  if (String(lead.Email).toLowerCase() !== owner_().toLowerCase()) {
    const since = Math.floor(new Date(lead.Created).getTime() / 1000);
    GmailApp.search('from:"' + lead.Email + '" after:' + since, 0, 5).forEach((t) => {
      messages = messages.concat(t.getMessages().filter((m) => m.getFrom().toLowerCase().indexOf(String(lead.Email).toLowerCase()) >= 0 && m.getDate().getTime() >= since * 1000));
    });
  }
  for (const m of messages) {
    if (ours.indexOf(m.getId()) >= 0 || m.isDraft()) continue;
    if (/mailer-daemon|postmaster/i.test(m.getFrom())) return { status: 'Email failed', why: 'Their email address did not accept our email' };
    if (/^auto-/i.test(m.getHeader('Auto-Submitted') || '')) continue; // out-of-office message, not a person
    const first = (m.getPlainBody() || '').trim().split('\n')[0].trim();
    return /^(please )?(stop|unsubscribe|opt out)\b/i.test(first) ? { status: 'Opted out', why: 'Replied STOP' } : { status: 'Replied', why: 'They replied' };
  }
  return null;
}

/** Called by the button on the stop page. Opening the link alone does nothing, because mail scanners open links. */
function optOut(code) {
  return locked_(() => {
    const lead = code && leads_().find((l) => l['Stop code'] === String(code));
    if (!lead) return false;
    if (lead.Status !== 'Opted out') { stop_(lead, 'Opted out', 'Used the stop link'); save_(lead); }
    return true;
  });
}

function stop_(lead, status, why) { lead.Status = status; lead['Why it stopped'] = why; lead['Next email due'] = ''; }

// ---------- Helpers ----------

function sheet_(name) { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')).getSheetByName(name); }
function leads_() {
  const rows = sheet_('Leads').getDataRange().getValues(), heads = rows.shift();
  return rows.map((r, i) => Object.assign(Object.fromEntries(heads.map((h, c) => [h, time_(h, r[c])])), { row: i + 2 })).filter((l) => l['Lead ID']);
}
function save_(lead) {
  const s = sheet_('Leads'), values = HEADERS.map((h) => cell_(lead[h]));
  if (lead.row) s.getRange(lead.row, 1, 1, HEADERS.length).setValues([values]);
  else { s.appendRow(values); lead.row = s.getLastRow(); }
  SpreadsheetApp.flush();
}
function time_(column, x) { return TIME_COLUMNS.indexOf(column) >= 0 && typeof x === 'string' && x ? Utilities.parseDate(x, Session.getScriptTimeZone(), TIME_FORMAT) : x; }
/** Text and times are stored as text: keeps the 0 in 04..., and stops a typed formula from running. */
function cell_(x) {
  if (x instanceof Date) x = Utilities.formatDate(x, Session.getScriptTimeZone(), TIME_FORMAT);
  return typeof x === 'string' && x ? "'" + x : x;
}
function add_(list, id) { const l = String(list).split(',').filter(Boolean); if (l.indexOf(id) < 0) l.push(id); return l.join(','); }
function escape_(s) { return String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'); }
function attempt_(lead, fn) { try { fn(); } catch (err) { lead.Problem = String(err.message || err).slice(0, 200); save_(lead); } } // the next check tries again
function locked_(fn) { const lock = LockService.getScriptLock(); lock.waitLock(25000); try { return fn(); } finally { lock.releaseLock(); } }
