// The Sanctuary: everything inhabitants chose to send to their creator.
import { db } from "@/lib/engine/db";
import { isCreator, deny } from "@/lib/server/auth";
import { worldParam } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!isCreator(req)) return deny();
  const wid = worldParam(req);
  const sql = await db();
  const inbound = await sql`select m.id, m.sim, m.real_at, m.channel, m.body, m.items, m.read_by_creator, m.from_id, a.name, a.ordinal, a.appearance
    from messages m left join agents a on a.id = m.from_id
    where m.world_id = ${wid} and m.to_kind = 'creator' order by m.id desc limit 200`;
  const outbound = await sql`select id, sim, real_at, to_kind, to_ids, channel, body, items, delivered, reply_to from messages where world_id = ${wid} and from_kind = 'creator' order by id desc limit 100`;
  return Response.json({ inbound: inbound.map((m) => ({ ...m, id: Number(m.id) })), outbound: outbound.map((m) => ({ ...m, id: Number(m.id) })) }, { headers: { "cache-control": "no-store" } });
}
