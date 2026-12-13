// Creator and scheduler authentication (server only).
import { timingSafeEqual } from "crypto";

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function isCreator(req: Request) {
  const key = process.env.CREATOR_KEY;
  const got = req.headers.get("x-creator-key") ?? "";
  return !!key && !!got && same(got.trim().toLowerCase(), key.trim().toLowerCase());
}

export function isScheduler(req: Request) {
  const secret = process.env.TICK_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  const cron = process.env.CRON_SECRET; // Vercel Cron sends this when configured
  if (secret && same(auth, `Bearer ${secret}`)) return true;
  if (cron && same(auth, `Bearer ${cron}`)) return true;
  return false;
}

export const deny = () => Response.json({ error: "not permitted" }, { status: 401 });
