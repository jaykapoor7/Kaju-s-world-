// The permanent chronicle of a world.
import { db } from "@/lib/engine/db";
import { worldParam } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const wid = worldParam(req);
  const u = new URL(req.url);
  const min = Math.max(1, Math.min(5, Number(u.searchParams.get("min") ?? 2)));
  const before = Number(u.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  const sql = await db();
  const events = await sql`select id, sim, real_at, type, actors, x, z, summary, significance, data from events where world_id = ${wid} and significance >= ${min} and sim < ${before} order by sim desc, id desc limit 200`;
  const snapshots = await sql`select sim from snapshots where world_id = ${wid} order by sim`;
  return Response.json({ events: events.map((e) => ({ ...e, id: Number(e.id) })), snapshots: snapshots.map((s) => s.sim) }, { headers: { "cache-control": "no-store" } });
}
