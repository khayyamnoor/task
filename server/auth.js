import { createHash, timingSafeEqual } from "node:crypto";
const hash = (s) => createHash("sha256").update(s).digest();
export const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const passwordOk = (request) => !!process.env.APP_PASSWORD && timingSafeEqual(hash(request.headers.get("x-app-password") ?? ""), hash(process.env.APP_PASSWORD));
