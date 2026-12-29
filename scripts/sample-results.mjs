// Writes results/sample-results.csv, the hand-in file, with the same code the website uses.
import { readFileSync, writeFileSync } from "node:fs";
import { parseListings, toCsv, outputTable } from "../public/lib/csv.js";
import { parseLists, decideAll } from "../public/lib/rules.js";
import { readPage } from "../public/lib/basic.js";
import { buildEmail, checkDraft } from "../public/lib/email.js";
import sample from "../public/sample/lists.js";
import drafts from "../public/sample/drafts.js";
const { listings } = parseListings(readFileSync(new URL("../public/sample/listings.csv", import.meta.url), "utf8"));
const sender = { name: "Mark Dixon", company: "Saas33", phone: "02 8395 5250", email: "" };
const facts = Object.fromEntries(listings.map((l) => [l.id, readPage(l.page_text)]));
const rows = decideAll(listings, facts, parseLists(sample), sample.today).map((r, i) => {
  if (r.decision !== "Contact") return r;
  const problems = checkDraft(drafts[r.id], listings[i], facts[r.id], sender);
  if (problems.length) throw new Error(`${r.id}: ${problems.join(" ")}`);
  return { ...r, subject: drafts[r.id].subject, body: buildEmail(drafts[r.id].message, sender).text };
});
const out = outputTable(listings, rows);
writeFileSync(new URL("../results/sample-results.csv", import.meta.url), toCsv(out.rows, out.columns));
console.log(`${rows.length} rows written`);
