export function parseTable(text, sep) {
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new Error("The listings have a quote mark that is never closed.");
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const COLUMNS = ["id", "name", "suburb", "trade", "staff", "email", "email_checked", "do_not_contact", "page_text"];
const ADDED = ["decision", "reason", "evidence", "subject", "body"];

/** The output file: every column from the original listing, unchanged, then what we added. */
export function outputTable(listings, results) {
  const given = [...COLUMNS.map((c) => (c === "trade" ? "type" : c)), ...(listings.some((l) => l.website) ? ["website"] : [])];
  const byId = new Map(listings.map((l) => [l.id, l]));
  const rows = results.map((r) => {
    const l = byId.get(r.id), reason = r.problems?.length ? `${r.reason} Email needs writing by hand.` : r.reason;
    return { ...l, type: l.trade, decision: r.decision, reason, evidence: r.evidence, subject: r.subject, body: r.body };
  });
  return { columns: [...given, ...ADDED], rows };
}

/** Reads CSV or a paste from a spreadsheet, with or without a heading row. */
export function parseListings(text) {
  text = text.replace(/^\uFEFF/, "");
  const table = parseTable(text, text.includes("\t") ? "\t" : ",");
  if (!table.length) throw new Error("Add some listings first.");
  const head = table[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_")).map((h) => (h === "type" ? "trade" : h));
  const hasHead = COLUMNS.every((c) => head.includes(c));
  const order = hasHead ? COLUMNS.map((c) => head.indexOf(c)) : COLUMNS.map((_, i) => i);
  const site = hasHead ? head.indexOf("website") : -1; // optional column
  const width = hasHead ? head.length : COLUMNS.length;
  const listings = [], skipped = [];
  table.slice(hasHead ? 1 : 0).forEach((r) => {
    if (r.length !== width || r[order[0]].trim().toLowerCase() === "id") return skipped.push(r.join(" ").slice(0, 80));
    const l = Object.fromEntries(COLUMNS.map((c, i) => [c, r[order[i]].trim()]));
    l.website = site >= 0 ? r[site].trim() : "";
    listings.push(l);
  });
  if (!listings.length) throw new Error(`No listings found. Each row needs these columns: ${COLUMNS.join(", ")}.`);
  const ids = new Set();
  for (const l of listings) {
    if (!l.id || ids.has(l.id)) throw new Error(`Every listing needs its own ID. Problem: "${l.id || "(blank)"}".`);
    ids.add(l.id);
  }
  return { listings, skipped };
}

export function toCsv(rows, cols) {
  const safe = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  return "\uFEFF" + [cols.map(safe).join(","), ...rows.map((r) => cols.map((c) => safe(r[c])).join(","))].join("\r\n");
}
