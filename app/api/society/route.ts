// Relationships, groups and agreements: the social fabric.
import { db } from "@/lib/engine/db";
import { worldParam } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const wid = worldParam(req);
  const sql = await db();
  const [agents, rels, groups, agreements] = await Promise.all([
    sql`select id, ordinal, name, appearance, status, x, z from agents where world_id = ${wid} order by ordinal`,
    sql`select agent_id, other_id, familiarity, affinity, interactions, feeling, known_name, first_met_sim, last_sim from relationships where world_id = ${wid} and interactions > 0`,
    sql`select * from groups where world_id = ${wid}`,
    sql`select * from agreements where world_id = ${wid} order by sim desc limit 100`,
  ]);
  const u = new URL(req.url);
  const a = u.searchParams.get("a");
  const b = u.searchParams.get("b");
  let history: readonly unknown[] = [];
  if (a && b && /^[0-9a-f-]{36}$/.test(a) && /^[0-9a-f-]{36}$/.test(b))
    history = await sql`select id, sim, type, summary, significance from events where world_id = ${wid} and ${a} = any(actors) and ${b} = any(actors) order by sim desc limit 120`;
  return Response.json({ agents, relationships: rels, groups, agreements, history }, { headers: { "cache-control": "no-store" } });
}
