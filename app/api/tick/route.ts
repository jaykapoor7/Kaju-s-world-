// The heartbeat endpoint, called by the cloud scheduler (Supabase pg_cron)
// every minute, independent of any visitor.
import { gatewayLlm } from "@/lib/engine/llm";
import { tickWorld } from "@/lib/engine/tick";
import { isScheduler, deny } from "@/lib/server/auth";
import { getStore, WORLD_IDS } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(req: Request) {
  if (!isScheduler(req)) return deny();
  const store = getStore();
  const reports = [];
  for (const id of WORLD_IDS) {
    try {
      reports.push(await tickWorld(store, id, { llm: gatewayLlm, maxMs: 45000 }));
    } catch (e) {
      reports.push({ world: id, ran: false, note: `error: ${(e as Error).message}` });
    }
  }
  return Response.json({ ok: true, reports });
}

export const POST = run;
export const GET = run;
