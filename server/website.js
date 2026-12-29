// Visits a business website and returns its words. Public web addresses only, and robots.txt is respected.
import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns";
import { BlockList, isIP } from "node:net";

const AGENT = "LeadSorterBot/1.0", MAX_BYTES = 2_000_000, MAX_TEXT = 20_000, TIMEOUT = 8000;
const blocked = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]]) blocked.addSubnet(ip, bits);
export const isPublicIp = (ip) => isIP(ip) === 4 && !blocked.check(ip);

export function checkUrl(value) {
  let u; try { u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { throw new Error("The web address is not valid."); }
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || !u.hostname.includes(".") || isIP(u.hostname) || u.hostname.startsWith("[")) throw new Error("The web address is not allowed.");
  return u;
}
// Used for the real connection, so the address that was checked is the address that is used.
const safeLookup = (host, opts, cb) => lookup(host, { family: 4, all: true }, (err, found) => {
  if (err) return cb(new Error("The website was not found."));
  if (!found.length || !found.every((a) => isPublicIp(a.address))) return cb(new Error("The web address is not allowed."));
  opts.all ? cb(null, found) : cb(null, found[0].address, 4);
});

function getOnce(u) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? https : http).get(u, { lookup: safeLookup, signal: AbortSignal.timeout(TIMEOUT), headers: { "User-Agent": AGENT, Accept: "text/html,text/plain", "Accept-Encoding": "identity" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.destroy(); return resolve({ to: res.headers.location }); }
      const chunks = []; let size = 0;
      res.on("data", (c) => { size += c.length; if (size > MAX_BYTES) { reject(new Error("The page is too large.")); res.destroy(); } else chunks.push(c); });
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, type: res.headers["content-type"] ?? "", encoded: /gzip|br|deflate|zstd/.test(res.headers["content-encoding"] ?? ""), body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", (e) => reject(e.name === "AbortError" || e.name === "TimeoutError" ? new Error("The website took too long.") : e));
  });
}
async function get(u) {
  for (let i = 0; i < 4; i++) { const r = await getOnce(u); if (!r.to) return { ...r, url: u }; u = checkUrl(new URL(r.to, u).href); }
  throw new Error("The website redirects too many times.");
}

export function robotsAllows(txt, path) {
  let mine = false, inAgents = false; const rules = [];
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2];
    if (k === "user-agent") { if (!inAgents) mine = false; inAgents = true; if (v === "*" || /leadsorterbot/i.test(v)) mine = true; }
    else { inAgents = false; if (mine && v && (k === "allow" || k === "disallow")) rules.push([k, v]); }
  }
  const hit = rules.filter(([, v]) => new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path)).sort((a, b) => b[1].length - a[1].length || (a[0] === "allow" ? -1 : 1))[0];
  return !hit || hit[0] === "allow";
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", copy: "©", hellip: "…" };
export function toText(html) {
  const chr = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
  return html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|svg|noscript|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?(p|div|li|ul|ol|h[1-6]|section|article|header|footer|nav|br|tr|td|form|button|main|aside|label|option)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d ? chr(+d) : x ? chr(parseInt(x, 16)) : ENT[n] ?? m))
    .split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}
export function findLinks(html, base) {
  const out = new Map();
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
    let u; try { u = checkUrl(new URL(href.replace(/&amp;/g, "&"), base).href); } catch { continue; }
    const kind = u.pathname.match(/contact|about/i)?.[0].toLowerCase();
    if (kind && u.hostname === base.hostname && u.pathname !== base.pathname && !out.has(kind)) { u.hash = ""; out.set(kind, u); }
  }
  return [...out.values()];
}

/** Home page plus the contact and about pages, as plain lines of text. */
export async function readWebsite(address) {
  const start = checkUrl(address), home = await get(start);
  const robots = await get(new URL("/robots.txt", home.url)).catch(() => null);
  const rules = robots?.status === 200 && !/html/i.test(robots.type) ? robots.body : "";
  const ok = (u) => robotsAllows(rules, u.pathname + u.search);
  if (!ok(home.url)) throw new Error("The website asks robots not to visit.");
  if (home.status !== 200) throw new Error(`The website answered with error ${home.status}.`);
  if (home.encoded || !/html/i.test(home.type)) throw new Error("The website did not return a normal page.");
  const more = await Promise.all(findLinks(home.body, home.url).filter(ok).map((u) => get(u).catch(() => null)));
  const pages = [home, ...more.filter((p) => p?.status === 200 && !p.encoded && /html/i.test(p.type) && p.url.hostname === home.url.hostname)];
  const text = [...new Set(pages.flatMap((p) => toText(p.body)))].join("\n");
  if (text.length < 200) throw new Error("The website shows almost no text to a simple reader.");
  if (text.length > MAX_TEXT) throw new Error("The website has too much text to read in full.");
  return { text, pages: pages.map((p) => p.url.href) };
}
