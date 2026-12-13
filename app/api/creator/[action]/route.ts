// Creator powers. Every intervention is real, persistent, and recorded in
// the world's history.

import { after } from "next/server";
import { db } from "@/lib/engine/db";
import { tickWorld } from "@/lib/engine/tick";
import { Ctx } from "@/lib/engine/context";
import { findSpawn, newInhabitant, runGenesis } from "@/lib/engine/genesis";
import { gatewayLlm, extractJson, DEFAULT_MODEL } from "@/lib/engine/llm";
import { systemPrompt } from "@/lib/engine/mind";
import { NODES, ITEMS, type NodeKind } from "@/lib/shared/rules";
import { activePresence, simNow, type CreatorPresence, type Weather } from "@/lib/shared/types";
import { REGION_SIZE } from "@/lib/shared/terrain";
import { isCreator, deny } from "@/lib/server/auth";
import { getStore, WORLD_IDS } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function withLease<T>(worldId: string, fn: () => Promise<T>): Promise<T> {
  const store = getStore();
  for (let i = 0; i < 40; i++) {
    if (await store.acquireLease(worldId, 30)) {
      try {
        return await fn();
      } finally {
        await store.releaseLease(worldId);
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("the world is busy; try again in a moment");
}

const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });

// After an intervention, let the world respond now rather than at the next heartbeat.
function nudge(worldId: string) {
  after(async () => {
    try {
      await tickWorld(getStore(), worldId, { llm: gatewayLlm, maxMs: 40000 });
    } catch {}
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action !== "verify" && !isCreator(req)) return deny();
  const body = (await req.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const worldId = String(body.world ?? "genesis");
  if (!(WORLD_IDS as readonly string[]).includes(worldId)) return bad("unknown world");
  const store = getStore();
  const sql = await db();

  try {
    switch (action) {
      case "verify":
        return Response.json({ ok: isCreator(req) });

      case "genesis": {
        const r = await withLease(worldId, () => runGenesis(store, worldId, { population: Number(body.population ?? 10), firstName: body.firstName === undefined ? "Kaju" : body.firstName, speed: Number(body.speed ?? 4) }));
        await sql`update worlds set config = config || ${sql.json({ targetSpeed: Number(body.speed ?? 4) })} where id = ${worldId}`;
        // The creator's first words, if any, are heard by every being as they first become aware.
        const firstWords = String(body.firstWords ?? "").trim().slice(0, 2000);
        if (firstWords) {
          const [w] = await sql`select * from worlds where id = ${worldId}`;
          const sim = simNow({ anchorReal: new Date(w.clock_anchor_real).getTime(), anchorSim: w.clock_anchor_sim, speed: w.clock_speed, paused: w.clock_paused });
          await sql`insert into messages (world_id, sim, from_kind, to_kind, to_ids, channel, body, read_by_creator) values (${worldId}, ${sim}, 'creator', 'all', ${[]}::uuid[], 'announcement', ${firstWords}, true)`;
          await sql`insert into events (world_id, sim, type, summary, significance, data) values (${worldId}, ${sim}, 'creator_message', ${`The creator's first words to everyone: "${firstWords.slice(0, 160)}"`}, 5, ${sql.json({ channel: "announcement" })})`;
        }
        await store.broadcast(worldId, "reload", { reason: "genesis" });
        nudge(worldId);
        return Response.json({ ok: true, agents: r.agents, nodes: r.nodes, spawn: r.spawn });
      }

      case "message": {
        const text = String(body.body ?? "").trim().slice(0, 4000);
        if (!text) return bad("empty message");
        const to: string[] = Array.isArray(body.to) ? body.to.filter((x: unknown) => typeof x === "string") : [];
        const toAll = body.to === "all" || to.length === 0;
        const channel = String(body.channel ?? (toAll ? "announcement" : "direct")).slice(0, 30);
        const items: Record<string, number> = {};
        for (const [k, v] of Object.entries((body.items ?? {}) as Record<string, number>)) if (k in ITEMS && Number(v) > 0) items[k] = Math.min(50, Math.round(Number(v)));
        const [w] = await sql`select * from worlds where id = ${worldId}`;
        const sim = simNow({ anchorReal: new Date(w.clock_anchor_real).getTime(), anchorSim: w.clock_anchor_sim, speed: w.clock_speed, paused: w.clock_paused });
        let at: { x: number; z: number } | null = null;
        if (channel === "spoken") {
          const cp = activePresence({ presence: w.presence });
          if (!cp) return bad("you are not walking in the world in visible form, so no one can hear you speak aloud");
          at = { x: cp.x, z: cp.z };
        }
        const [m] = await sql`insert into messages (world_id, sim, from_kind, to_kind, to_ids, channel, body, items, reply_to, read_by_creator, x, z)
          values (${worldId}, ${sim}, 'creator', ${toAll ? "all" : "agent"}, ${toAll ? [] : to}::uuid[], ${channel}, ${text}, ${Object.keys(items).length ? sql.json(items) : null}, ${body.replyTo ? Number(body.replyTo) : null}, true, ${at?.x ?? null}, ${at?.z ?? null}) returning id`;
        if (body.replyTo) await sql`update messages set read_by_creator = true where id = ${Number(body.replyTo)}`;
        const names = toAll ? "everyone" : (await sql`select coalesce(name, 'Inhabitant #' || ordinal) as n from agents where id = any(${to}::uuid[])`).map((r) => r.n).join(", ");
        await sql`insert into events (world_id, sim, type, actors, x, z, summary, significance, data) values (${worldId}, ${sim}, 'creator_message', ${toAll ? [] : to}::uuid[], ${at?.x ?? null}, ${at?.z ?? null}, ${`The creator ${at ? "said aloud" : "spoke"} to ${at && toAll ? "those nearby" : names}${Object.keys(items).length ? ", with gifts" : ""}: "${text.slice(0, 160)}"`}, ${at ? 3 : 4}, ${sql.json({ channel, items })})`;
        if (w.status === "alive" && !w.clock_paused) nudge(worldId);
        return Response.json({ ok: true, id: Number(m.id), note: w.clock_paused ? "It will reach them when time flows again." : "It reaches them in a moment." });
      }

      case "presence": {
        // The creator walking in the world. Unseen walking needs no call; this is for being seen.
        const [w] = await sql`select presence, status, clock_anchor_real, clock_anchor_sim, clock_speed, clock_paused from worlds where id = ${worldId}`;
        const prev = activePresence({ presence: w.presence });
        if (body.visible === false || body.leave) {
          if (prev) {
            await sql`update worlds set presence = ${sql.json({ ...prev, visible: false, real: Date.now() })} where id = ${worldId}`;
            const sim = simNow({ anchorReal: new Date(w.clock_anchor_real).getTime(), anchorSim: w.clock_anchor_sim, speed: w.clock_speed, paused: w.clock_paused });
            await sql`insert into events (world_id, sim, type, x, z, summary, significance) values (${worldId}, ${sim}, 'creator_presence', ${prev.x}, ${prev.z}, 'The creator faded from sight.', 2)`;
          }
          return Response.json({ ok: true, visible: false });
        }
        const x = Math.min(REGION_SIZE - 2, Math.max(2, Number(body.x)));
        const z = Math.min(REGION_SIZE - 2, Math.max(2, Number(body.z)));
        if (!Number.isFinite(x) || !Number.isFinite(z)) return bad("position needed");
        const p: CreatorPresence = { x, z, visible: true, since: prev?.since ?? Date.now(), real: Date.now() };
        await sql`update worlds set presence = ${sql.json(p as any)} where id = ${worldId}`; // eslint-disable-line @typescript-eslint/no-explicit-any
        if (!prev) {
          const sim = simNow({ anchorReal: new Date(w.clock_anchor_real).getTime(), anchorSim: w.clock_anchor_sim, speed: w.clock_speed, paused: w.clock_paused });
          await sql`insert into events (world_id, sim, type, x, z, summary, significance) values (${worldId}, ${sim}, 'creator_presence', ${x}, ${z}, 'The creator appeared in the world in visible form.', 3)`;
          if (w.status === "alive" && !w.clock_paused) nudge(worldId);
        }
        return Response.json({ ok: true, visible: true, since: p.since });
      }

      case "bless":
      case "carry": {
        const agentId = String(body.agent ?? "");
        return await withLease(worldId, async () => {
          const state = (await store.loadState(worldId))!;
          const ctx = new Ctx(state, simNow(state.world.clock));
          const a = state.agents.find((x) => x.id === agentId && x.status !== "departed");
          if (!a) throw new Error("no such living being");
          const who = ctx.publicName(a);
          if (action === "bless") {
            const kinds: Record<string, [keyof typeof a.needs, string][]> = {
              nourish: [["hunger", "hunger"], ["thirst", "thirst"]],
              rest: [["fatigue", "weariness"]],
              warm: [["cold", "cold"]],
              heal: [["health", "pain"]],
            };
            const kind = String(body.kind ?? "all");
            const list = kind === "all" ? Object.values(kinds).flat() : kinds[kind];
            if (!list) throw new Error("unknown blessing");
            for (const [k] of list) a.needs[k] = k === "health" ? 100 : 0;
            if (a.status === "collapsed") a.status = "awake";
            const words = list.map(([, w]) => w).join(", ");
            const text = `A warmth from beyond the world passes through you. Your ${words} ${list.length > 1 ? "are" : "is"} gone.`;
            ctx.stimulus(a, { kind: "creator", text, urgent: false });
            ctx.memory(a, "creator", `The creator blessed me; my ${words} vanished.`, 7);
            ctx.event({ type: "creator_blessing", actors: [a.id], x: a.x, z: a.z, summary: `The creator blessed ${who}, taking away their ${words}.`, significance: 4 });
          } else {
            const x = Number(body.x);
            const z = Number(body.z);
            if (!(x > 4 && x < REGION_SIZE - 4 && z > 4 && z < REGION_SIZE - 4)) throw new Error("that place is outside the land");
            if (ctx.terrain.isWater(x, z)) throw new Error("that is water; choose dry ground");
            const from = { x: a.x, z: a.z };
            a.x = x;
            a.z = z;
            a.action = null;
            if (a.status === "asleep") a.status = "awake";
            a.nextDecisionSim = ctx.now;
            const text = `The world blurs around you. The creator has lifted you and set you down somewhere else, ${Math.round(ctx.dist(from, a))} m from where you were.`;
            ctx.stimulus(a, { kind: "creator", text, urgent: true });
            ctx.memory(a, "creator", `The creator carried me across the land to a new place.`, 7);
            ctx.event({ type: "creator_carry", actors: [a.id], x, z, summary: `The creator lifted ${who} and set them down elsewhere in the land.`, significance: 4 });
          }
          ctx.touchAgent(a);
          await store.commit(state);
          await store.broadcast(worldId, "reload", { reason: action });
          if (!state.world.clock.paused) nudge(worldId);
          return Response.json({ ok: true });
        });
      }

      case "clock": {
        return await withLease(worldId, async () => {
          const w = (await store.loadWorld(worldId))!;
          const now = simNow(w.clock);
          w.clock.anchorReal = Date.now();
          w.clock.anchorSim = now;
          if (typeof body.paused === "boolean") {
            w.clock.paused = body.paused;
            w.pauseReason = body.paused ? "creator" : null;
          }
          if (typeof body.speed === "number" && body.speed > 0) {
            w.clock.speed = Math.min(60, Math.max(0.25, body.speed));
            w.config.targetSpeed = w.clock.speed;
          }
          if (!w.clock.paused) w.lastTickReal = new Date().toISOString();
          await store.saveWorld(w);
          await sql`insert into events (world_id, sim, type, summary, significance) values (${worldId}, ${now}, 'creator_time', ${w.clock.paused ? "The creator stilled time." : `The creator set time flowing at ${w.clock.speed}× real time.`}, 3)`;
          await store.broadcast(worldId, "clock", { clock: w.clock, pauseReason: w.pauseReason });
          return Response.json({ ok: true, clock: w.clock });
        });
      }

      case "weather": {
        const kinds: Weather["kind"][] = ["clear", "cloudy", "overcast", "rain", "storm", "fog", "snow"];
        if (!kinds.includes(body.kind)) return bad("unknown weather");
        const hours = Math.min(48, Math.max(1, Number(body.hours ?? 6)));
        return await withLease(worldId, async () => {
          const w = (await store.loadWorld(worldId))!;
          const now = simNow(w.clock);
          w.weather = { ...w.weather, kind: body.kind, override: { kind: body.kind, untilSim: now + hours * 3600 } };
          await store.saveWorld(w);
          await sql`insert into events (world_id, sim, type, summary, significance) values (${worldId}, ${now}, 'creator_weather', ${`The creator called ${body.kind} weather over the land for ${hours} hours.`}, 3)`;
          await store.broadcast(worldId, "weather", { weather: w.weather });
          return Response.json({ ok: true });
        });
      }

      case "spawn": {
        return await withLease(worldId, async () => {
          const w = (await store.loadWorld(worldId))!;
          if (w.status !== "alive") throw new Error("the world has not begun");
          const now = simNow(w.clock);
          const [{ n }] = await sql`select coalesce(max(ordinal), 0)::int as n from agents where world_id = ${worldId}`;
          const at = typeof body.x === "number" && typeof body.z === "number" ? { x: body.x, z: body.z } : findSpawn(w.seed);
          const name = body.name ? String(body.name).slice(0, 24) : null;
          const a = newInhabitant(w, n + 1, at, now, name, name ? "creator" : null);
          a.nextDecisionSim = now;
          await sql`insert into agents (id, world_id, ordinal, name, name_origin, appearance, born_sim, x, z, heading, needs, status, knowledge, next_decision_sim)
            values (${a.id}, ${worldId}, ${a.ordinal}, ${a.name}, ${a.nameOrigin}, ${sql.json(a.appearance as any)}, ${now}, ${a.x}, ${a.z}, ${a.heading}, ${sql.json(a.needs as any)}, 'awake', ${sql.json(a.knowledge as any)}, ${now})`; // eslint-disable-line @typescript-eslint/no-explicit-any
          await sql`insert into events (world_id, sim, type, actors, x, z, summary, significance) values (${worldId}, ${now}, 'birth', ${[a.id]}::uuid[], ${a.x}, ${a.z}, ${`The creator brought a new being into existence: ${name ?? `Inhabitant #${a.ordinal}`}.`}, 5)`;
          await store.broadcast(worldId, "reload", { reason: "spawn" });
          return Response.json({ ok: true, id: a.id, ordinal: a.ordinal });
        });
      }

      case "resource":
      case "mystery": {
        const x = Number(body.x);
        const z = Number(body.z);
        if (!(x > 2 && x < 510 && z > 2 && z < 510)) return bad("position outside the land");
        return await withLease(worldId, async () => {
          const state = (await store.loadState(worldId))!;
          const ctx = new Ctx(state, simNow(state.world.clock));
          if (action === "resource") {
            const kind = String(body.kind) as NodeKind;
            if (!(kind in NODES) || kind === "cave") return bad("unknown resource");
            await sql`insert into nodes (world_id, kind, x, z, qty, max_qty, scale, rot) values (${worldId}, ${kind}, ${x}, ${z}, ${NODES[kind].maxQty}, ${NODES[kind].maxQty}, 1, ${Math.random() * 6.28})`;
            await sql`insert into events (world_id, sim, type, x, z, summary, significance) values (${worldId}, ${ctx.now}, 'creator_creation', ${x}, ${z}, ${`The creator caused ${NODES[kind].label} to appear in the land.`}, 3)`;
          } else {
            const desc = String(body.description ?? "a smooth dark stone that hums faintly").slice(0, 300);
            const id = Math.max(0, ...state.structures.map((s) => s.id)) + 1;
            state.structures.push({ id, form: "mystery", name: null, description: desc, x, z, rot: 0, state: "complete", progress: 0, materials: {}, contents: {}, builders: [], owners: [], shared: true, props: { creator: true }, createdSim: ctx.now, updatedSim: ctx.now });
            state.newStructures.push(state.structures[state.structures.length - 1]);
            ctx.event({ type: "mystery", actors: [], x, z, summary: `A strange object appeared in the land: ${desc}`, significance: 4 });
            await store.commit(state);
          }
          await store.broadcast(worldId, "reload", { reason: action });
          return Response.json({ ok: true });
        });
      }

      case "read": {
        const ids: number[] = (body.ids ?? []).map(Number).filter((n: number) => n > 0);
        await sql`update messages set read_by_creator = true where world_id = ${worldId} and id = any(${ids}::bigint[])`;
        return Response.json({ ok: true });
      }

      case "reset-sandbox": {
        if (worldId !== "sandbox") return bad("only the disposable test world can be reset");
        await withLease(worldId, async () => {
          for (const t of ["agreements", "groups", "notes", "ground_wear", "snapshots", "events", "messages", "structures", "nodes", "relationships", "diary", "thoughts", "memories", "agents", "llm_usage"]) await sql.unsafe(`delete from ${t} where world_id = 'sandbox'`);
          await sql`update worlds set status = 'unborn', clock_paused = true, pause_reason = null, last_tick_sim = null, tick_count = 0, config = '{}' where id = 'sandbox'`;
        });
        return Response.json({ ok: true });
      }

      case "llm-test": {
        // A single real inference call with a neutral test scenario, to verify the model connection.
        const t0 = Date.now();
        const r = await gatewayLlm({
          model: String(body.model ?? DEFAULT_MODEL),
          system: systemPrompt(),
          prompt: "TEST SCENARIO (connection check, not a real inhabitant): You stand on grassland at dawn. Water is 30 m east. A berry bush N1 is 10 m north. hunger 30/100; thirst 50/100. What do you do next?",
          maxOutputTokens: 600,
        });
        let parsed: unknown = null;
        try {
          parsed = extractJson(r.text);
        } catch {}
        return Response.json({ ok: true, ms: Date.now() - t0, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costUsd: r.costUsd, parsed, raw: parsed ? undefined : r.text.slice(0, 800) });
      }

      default:
        return bad("unknown power", 404);
    }
  } catch (e) {
    return bad((e as Error).message, 500);
  }
}
