// Health of the world's infrastructure.
import { db, dbHost } from "@/lib/engine/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sql = await db();
    const worlds = await sql`select id, status, clock_paused, pause_reason, clock_speed, last_tick_real, tick_count from worlds order by id`;
    const usage = await sql`select world_id, day, calls, failures, input_tokens, output_tokens, cost_usd from llm_usage order by day desc limit 10`;
    const ticks = await sql`select world_id, real_at, ms, decisions, note from tick_log order by id desc limit 8`;
    return Response.json({ ok: true, db: dbHost(), worlds, usage, ticks, model: process.env.KAJU_MODEL ?? "alibaba/qwen3.7-flash", budgetUsd: Number(process.env.KAJU_DAILY_BUDGET_USD ?? "0.16") });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
