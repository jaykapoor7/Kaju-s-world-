// Everything the renderer needs to draw a world, in one compact response.
import { db } from "@/lib/engine/db";
import { rowToAgent, rowToStructure, rowToWorld } from "@/lib/engine/pg-store";
import { publicAgent } from "@/lib/engine/tick";
import { worldParam } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const wid = worldParam(req);
  const sql = await db();
  const [w] = await sql`select * from worlds where id = ${wid}`;
  if (!w) return Response.json({ error: "no world" }, { status: 404 });
  const world = rowToWorld(w);
  const [agents, nodes, structures, wear, events, unread, usage] = await Promise.all([
    sql`select * from agents where world_id = ${wid} order by ordinal`,
    sql`select id, kind, x, z, qty, max_qty, scale, rot from nodes where world_id = ${wid}`,
    sql`select * from structures where world_id = ${wid}`,
    sql`select cell, wear from ground_wear where world_id = ${wid} and wear >= 2`,
    sql`select id, sim, type, actors, x, z, summary, significance, real_at from events where world_id = ${wid} and significance >= 2 order by sim desc, id desc limit 80`,
    sql`select count(*)::int as n from messages where world_id = ${wid} and to_kind = 'creator' and read_by_creator = false`,
    sql`select coalesce(sum(cost_usd),0)::float8 as c, coalesce(sum(calls),0)::int as calls from llm_usage where day = (now() at time zone 'utc')::date`,
  ]);
  return Response.json(
    {
      world: { id: world.id, name: world.name, kind: world.kind, seed: world.seed, status: world.status, genesisReal: world.genesisReal, clock: world.clock, pauseReason: world.pauseReason, weather: world.weather, lastTickReal: world.lastTickReal, tickCount: world.tickCount, region: world.region },
      agents: agents.map((r) => publicAgent(rowToAgent(r))),
      nodes: nodes.map((n) => [n.id, n.kind, +n.x.toFixed(2), +n.z.toFixed(2), +n.qty.toFixed(1), n.max_qty, n.scale, n.rot]),
      structures: structures.map(rowToStructure),
      wear: wear.map((r) => [r.cell, r.wear]),
      events: events.reverse().map((e) => ({ ...e, id: Number(e.id) })),
      unread: unread[0].n,
      usage: { costUsd: usage[0].c, calls: usage[0].calls, budgetUsd: Number(process.env.KAJU_DAILY_BUDGET_USD ?? "0.16") },
      realtime: { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      serverTime: Date.now(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
