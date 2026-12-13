// One inhabitant's life, for the Follow panel.
import { db } from "@/lib/engine/db";
import { rowToAgent } from "@/lib/engine/pg-store";
import { publicAgent } from "@/lib/engine/tick";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
  const tab = new URL(req.url).searchParams.get("tab") ?? "now";
  const sql = await db();
  const [row] = await sql`select * from agents where id = ${id}`;
  if (!row) return Response.json({ error: "not found" }, { status: 404 });
  const agent = rowToAgent(row);
  const out: Record<string, unknown> = { agent: { ...publicAgent(agent), selfDescription: agent.selfDescription, knowledge: agent.knowledge, decisions: agent.decisions, explored: agent.explored.length } };
  if (tab === "now" || tab === "reflections") {
    out.thoughts = await sql`select id, sim, kind, reflection, intention, action, outcome, created_at from thoughts where agent_id = ${id} order by sim desc, id desc limit ${tab === "now" ? 6 : 120}`;
  }
  if (tab === "diary") out.diary = await sql`select id, sim, title, body, created_at from diary where agent_id = ${id} order by sim desc limit 100`;
  if (tab === "memories") out.memories = await sql`select id, sim, kind, content, importance from memories where agent_id = ${id} and (importance >= 4 or kind in ('conversation','discovery','creator','insight')) order by sim desc limit 150`;
  if (tab === "relationships") {
    out.relationships = await sql`select r.*, a.name, a.ordinal, a.appearance from relationships r join agents a on a.id = r.other_id where r.agent_id = ${id} order by r.familiarity desc`;
    out.mutual = await sql`select r.agent_id, r.feeling, r.affinity, r.known_name from relationships r where r.other_id = ${id}`;
  }
  if (tab === "possessions") out.structures = await sql`select id, form, name, state, x, z, contents from structures where ${id} = any(owners) or ${id} = any(builders)`;
  if (tab === "life") out.events = await sql`select id, sim, type, summary, significance, x, z from events where ${id} = any(actors) and (significance >= 2 or type in ('gather','craft','experiment','speech')) order by sim desc, id desc limit 200`;
  if (tab === "messages") out.messages = await sql`select id, sim, real_at, from_kind, from_id, to_kind, channel, body, items, delivered from messages where world_id = ${agent.worldId} and ((from_kind = 'agent' and from_id = ${id} and to_kind = 'creator') or (from_kind = 'creator' and (${id} = any(to_ids) or to_kind = 'all'))) order by id desc limit 100`;
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}
