// Visits the websites in a small batch of listings and returns their words.
import { z } from "zod";
import { json, passwordOk } from "../server/auth.js";
import { readWebsite } from "../server/website.js";
const Body = z.object({ listings: z.array(z.object({ id: z.string().min(1).max(50), website: z.string().min(1).max(500) })).min(1).max(4) });
const KNOWN = /^The (website|web address|page) /;

export async function POST(request) {
  if (!process.env.APP_PASSWORD) return json({ error: "Website visits are not set up. Add APP_PASSWORD in Vercel." }, 503);
  if (!passwordOk(request)) return json({ error: "Wrong password." }, 401);
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ error: "The web addresses could not be read." }, 400);
  const results = await Promise.all(body.data.listings.map(async ({ id, website }) => {
    try { return { id, ...(await readWebsite(website)) }; }
    catch (e) { return { id, error: KNOWN.test(e.message) ? e.message : "The website could not be opened." }; }
  }));
  return json({ results });
}
