// Local copy of what Vercel does: serves public/ and api/ai.js. Run with: npm run dev
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as ai from "../api/ai.js";
import * as site from "../api/site.js";
const api = { "/api/ai": ai, "/api/site": site };
const root = fileURLToPath(new URL("../public", import.meta.url)), port = process.env.PORT || 3000;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".csv": "text/csv", ".txt": "text/plain" };
createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (Object.hasOwn(api, url.pathname)) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const fn = api[url.pathname][req.method];
    const r = fn ? await fn(new Request(url, { method: req.method, headers: req.headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined })) : new Response(null, { status: 405 });
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const file = normalize(join(root, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)));
  if (!file.startsWith(root + sep)) { res.writeHead(404); return res.end(); }
  try { const b = await readFile(file); res.writeHead(200, { "Content-Type": `${types[extname(file)] ?? "application/octet-stream"}; charset=utf-8` }); res.end(b); }
  catch { res.writeHead(404); res.end("Not found"); }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
