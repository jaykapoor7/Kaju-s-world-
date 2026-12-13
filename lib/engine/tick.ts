// The heartbeat. Called every minute or two by a cloud scheduler, whether or
// not anyone is watching. Each tick:
//   1. advances the world clock and nature (weather, regrowth, fire, crops)
//   2. delivers the creator's messages
//   3. updates bodies and completes actions whose time has come
//   4. lets inhabitants who are free to choose decide what to do (model call)
//   5. validates and schedules those actions
//   6. writes every change and new historical record in one transaction
//   7. broadcasts what changed to anyone watching

import { ITEMS, type ItemKind } from "../shared/rules";
import { activePresence, simNow, type Agent, type World } from "../shared/types";
import { completeAction, interruptAction, resolveTarget, startAction } from "./actions";
import { Ctx } from "./context";
import { updateEnvironment } from "./environment";
import { DEFAULT_MODEL, REFLECT_MODEL, type LlmFn } from "./llm";
import { decide, gatherMindContext, reflect, type Decision } from "./mind";
import { updateNeeds, wakeTime } from "./needs";
import { sightRadius } from "./perception";
import type { Store, WorldState } from "./state";

export const DAILY_BUDGET_USD = Number(process.env.KAJU_DAILY_BUDGET_USD ?? "0.16");

export interface TickOptions {
  llm: LlmFn;
  maxMs?: number;
  realNow?: number;
}

export interface TickReport {
  world: string;
  ran: boolean;
  note: string;
  sim?: number;
  decisions?: number;
  completed?: number;
  costUsd?: number;
  errors?: string[];
}

function rebase(world: World, realMs: number, sim: number) {
  world.clock.anchorReal = realMs;
  world.clock.anchorSim = sim;
}

export async function tickWorld(store: Store, worldId: string, opts: TickOptions): Promise<TickReport> {
  const started = Date.now();
  const realMs = opts.realNow ?? Date.now();
  const maxMs = opts.maxMs ?? 50000;
  if (!(await store.acquireLease(worldId, Math.ceil(maxMs / 1000) + 15))) return { world: worldId, ran: false, note: "another tick is running" };
  try {
    const state = await store.loadState(worldId);
    if (!state) return { world: worldId, ran: false, note: "no such world" };
    const w = state.world;
    if (w.status !== "alive") return { world: worldId, ran: false, note: "world not yet born" };

    // Budget governor: the world rests rather than fabricating activity.
    const usage = await store.usageToday();
    const budget = DAILY_BUDGET_USD;
    if (w.clock.paused) {
      if (w.pauseReason === "budget" && usage.costUsd < budget * 0.98) {
        w.clock.paused = false;
        w.pauseReason = null;
        rebase(w, realMs, w.clock.anchorSim);
        state.worldDirty = true;
        state.newEvents.push({ sim: w.clock.anchorSim, type: "world_resumed", actors: [], summary: "A new day's thinking budget arrived; time flows again.", significance: 2 });
      } else {
        await store.commit(state);
        return { world: worldId, ran: false, note: `paused (${w.pauseReason ?? "creator"})` };
      }
    }

    // If the scheduler was down for a long time, time did not pass in the world.
    if (w.lastTickReal && realMs - Date.parse(w.lastTickReal) > 15 * 60 * 1000 && w.lastTickSim !== null) {
      rebase(w, realMs, w.lastTickSim);
      state.newEvents.push({ sim: w.lastTickSim, type: "world_gap", actors: [], summary: "The world's runtime was unavailable for a while; time stood still and resumed.", significance: 1 });
    }

    const now = simNow(w.clock, realMs);
    const prev = w.lastTickSim ?? now;
    const ctx = new Ctx(state, now);
    ctx.realNow = realMs;
    updateEnvironment(ctx, prev);

    // Creator messages and gifts.
    const inbound = await store.undeliveredCreatorMessages(worldId);
    for (const m of inbound) {
      const spoken = m.channel === "spoken" && m.x != null && m.z != null;
      let targets = m.toKind === "all" ? state.agents.filter((a) => a.status !== "departed") : state.agents.filter((a) => m.toIds.includes(a.id));
      // Words said aloud in person reach only those within earshot who are awake.
      if (spoken) targets = targets.filter((a) => a.status === "awake" && ctx.dist(a, { x: m.x!, z: m.z! }) < 25);
      for (const a of targets) {
        const addressed = m.toKind !== "all";
        let text = spoken
          ? `The creator, standing ${ctx.where(a, { x: m.x!, z: m.z! })} in visible form, says${addressed ? " to you" : " aloud"}: "${m.body}"`
          : m.channel === "announcement" || m.toKind === "all"
            ? `The creator's voice reaches everyone: "${m.body}"`
            : `The creator speaks to you alone: "${m.body}"`;
        if (m.items && Object.keys(m.items).length) {
          for (const [k, q] of Object.entries(m.items)) if (k in ITEMS) ctx.add(a.inventory, k as ItemKind, q);
          text += spoken ? ` The creator hands you ${ctx.describeInventory(m.items)}.` : ` Gifts appear beside you: ${ctx.describeInventory(m.items)}.`;
        }
        ctx.stimulus(a, { kind: "creator", text, urgent: true });
        ctx.memory(a, "creator", text, 7);
      }
      state.deliveredMessageIds.push(m.id);
    }

    // The creator appearing in visible form is noticed by those who can see it.
    const cp = activePresence(w, realMs);
    if (cp) {
      for (const a of state.agents) {
        if (a.status !== "awake" || a.knowledge.creatorSeen === cp.since) continue;
        if (ctx.dist(cp, a) > sightRadius(ctx, a)) continue;
        a.knowledge.creatorSeen = cp.since;
        const text = `The creator has appeared in the world in a visible form: a tall figure of soft golden light, ${ctx.where(a, cp)}.`;
        ctx.stimulus(a, { kind: "creator", text, urgent: true });
        ctx.memory(a, "creator", `I saw the creator appear in the world in visible form, a tall figure of golden light.`, 7);
        ctx.event({ type: "creator_seen", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} saw the creator walking in the world.`, significance: 3 });
      }
    }

    // Bodies and actions.
    let completed = 0;
    const dt = Math.max(0, now - prev);
    for (const a of state.agents) {
      if (a.status === "departed") continue;
      updateNeeds(ctx, a, dt);
      for (let guard = 0; guard < 4 && a.action && a.action.endSim <= now; guard++) {
        ctx.now = Math.max(prev, a.action.endSim);
        completeAction(ctx, a);
        ctx.now = now;
        completed++;
      }
      if (a.status === "asleep" && a.action?.type === "sleep" && wakeTime(ctx, a)) {
        a.status = "awake";
        a.action = null;
        a.nextDecisionSim = now;
        ctx.stimulus(a, { kind: "wake", text: "You wake up." });
        ctx.event({ type: "wake", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} woke.`, significance: 1 });
      }
      // Someone spoke to them, or the creator did: they may stop to respond.
      if (a.status === "awake" && a.action?.interruptible && a.pending.some((p) => p.urgent && p.sim > a.action!.startSim)) {
        interruptAction(ctx, a, "something demanded your attention");
      }
      if (a.status === "awake" && !a.action && a.pending.some((p) => p.urgent)) a.nextDecisionSim = Math.min(a.nextDecisionSim, now);
    }

    // Minds.
    const errors: string[] = [];
    let decisions = 0;
    let spent = 0;
    const maxPerTick = w.config.maxDecisionsPerTick ?? 10;
    const model = w.config.model ?? DEFAULT_MODEL;
    for (let round = 0; round < 3; round++) {
      if (Date.now() - started > maxMs * 0.6) break;
      const ready = state.agents
        .filter((a) => a.status === "awake" && !a.action && a.nextDecisionSim <= now)
        .sort((p, q) => p.nextDecisionSim - q.nextDecisionSim)
        .slice(0, maxPerTick - decisions);
      if (!ready.length) break;
      if (usage.costUsd + spent >= budget) {
        w.clock.paused = true;
        w.pauseReason = "budget";
        rebase(w, realMs, now);
        state.worldDirty = true;
        ctx.event({ type: "world_paused", actors: [], summary: "Today's thinking budget is spent. The world holds still until it renews, rather than pretending to live.", significance: 2 });
        break;
      }
      // A few minds at a time: gentle on provider rate limits.
      const results: ({ a: Agent; mc: Awaited<ReturnType<typeof gatherMindContext>> } & Awaited<ReturnType<typeof decide>>)[] = [];
      for (let i = 0; i < ready.length; i += 3) {
        const batch = await Promise.all(
          ready.slice(i, i + 3).map(async (a) => {
            const mc = await gatherMindContext(store, ctx, a);
            const r = await decide(opts.llm, model, ctx, a, mc);
            return { a, mc, ...r };
          }),
        );
        results.push(...batch);
        if (Date.now() - started > maxMs * 0.6) break;
      }
      for (const r of results) {
        if (r.usage) {
          spent += r.usage.costUsd;
          await store.addUsage(worldId, { calls: 1, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, costUsd: r.usage.costUsd, failures: r.decision ? 0 : 1 });
        } else await store.addUsage(worldId, { calls: 1, failures: 1 });
        decisions++;
        if (!r.decision) {
          errors.push(`#${r.a.ordinal}: ${r.error}`);
          // Try again a little later; nothing is invented in the meantime.
          r.a.nextDecisionSim = now + 120;
          ctx.touchAgent(r.a);
          continue;
        }
        try {
          applyDecision(ctx, r.a, r.decision, r.usage?.model ?? model);
        } catch (e) {
          errors.push(`apply #${r.a.ordinal}: ${(e as Error).message}`);
          r.a.nextDecisionSim = now + 120;
          ctx.touchAgent(r.a);
        }
      }
    }

    // Deep reflections for those who just lay down to sleep.
    for (const a of state.agents) {
      if (Date.now() - started > maxMs * 0.8) break;
      const last = Number((a.knowledge as unknown as Record<string, unknown>).lastReflectSim ?? -1e9);
      if (a.status !== "asleep" || a.action?.type !== "sleep" || a.action.startSim < prev - 1 || now - last < 12 * 3600 || a.decisions < 4) continue;
      if (usage.costUsd + spent >= budget) break;
      try {
        const mc = await gatherMindContext(store, ctx, a);
        const { reflection, usage: u } = await reflect(opts.llm, w.config.reflectModel ?? REFLECT_MODEL, ctx, a, { ...mc, memories: mc.memories });
        spent += u.costUsd;
        await store.addUsage(worldId, { calls: 1, inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd });
        (a.knowledge as unknown as Record<string, unknown>).lastReflectSim = now;
        if (reflection) {
          for (const i of (reflection.insights ?? []).slice(0, 3)) ctx.memory(a, "insight", i, 7);
          if (reflection.self_description) a.selfDescription = reflection.self_description.slice(0, 400);
          if (reflection.goals) a.goals = reflection.goals.slice(0, 5).map((g) => g.slice(0, 160));
          applyFeelings(ctx, a, reflection.feelings ?? []);
          if (reflection.diary?.body) state.newDiary.push({ agentId: a.id, sim: now, title: reflection.diary.title ?? null, body: reflection.diary.body.slice(0, 4000) });
          state.newThoughts.push({ agentId: a.id, sim: now, kind: "deep", reflection: [...(reflection.insights ?? [])].join(" "), intention: reflection.self_description ?? null, action: null, outcome: null, model: u.model });
        }
        ctx.touchAgent(a);
      } catch (e) {
        errors.push(`reflect #${a.ordinal}: ${(e as Error).message}`);
      }
    }

    // Periodic snapshot for replay (every 6 sim hours).
    const lastSnap = await store.lastSnapshotSim(worldId);
    if (lastSnap === null || now - lastSnap >= 6 * 3600) {
      await store.snapshot(worldId, now, {
        agents: state.agents.map((a) => ({ id: a.id, x: Math.round(a.x), z: Math.round(a.z), status: a.status, name: a.name, inventory: a.inventory, needs: a.needs })),
        structures: state.structures.map((s) => ({ id: s.id, form: s.form, x: s.x, z: s.z, state: s.state, name: s.name })),
      });
    }

    // Time governor: if thinking is costing more than today's budget allows, time
    // flows more slowly (and speeds back up toward the chosen pace when it can).
    const target = Number(w.config.targetSpeed ?? w.clock.speed);
    const utc = new Date(realMs);
    const dayFrac = Math.max(0.04, (utc.getUTCHours() * 3600 + utc.getUTCMinutes() * 60) / 86400);
    const projected = (usage.costUsd + spent) / dayFrac;
    if (!w.clock.paused && projected > budget * 1.05 && w.clock.speed > 0.5) {
      rebase(w, realMs, now);
      w.clock.speed = +(Math.max(0.5, w.clock.speed * 0.85)).toFixed(2);
    } else if (!w.clock.paused && projected < budget * 0.75 && w.clock.speed < target) {
      rebase(w, realMs, now);
      w.clock.speed = +Math.min(target, w.clock.speed * 1.1 + 0.05).toFixed(2);
    }

    w.lastTickSim = now;
    w.lastTickReal = new Date(realMs).toISOString();
    w.tickCount++;
    state.worldDirty = true;
    await store.commit(state);
    await store.broadcast(worldId, "tick", tickPayload(state, now));
    const ms = Date.now() - started;
    await store.logTick(worldId, now, ms, decisions, errors.slice(0, 3).join(" | ").slice(0, 500));
    return { world: worldId, ran: true, note: "ok", sim: now, decisions, completed, costUsd: +spent.toFixed(6), errors };
  } finally {
    await store.releaseLease(worldId);
  }
}

function applyFeelings(ctx: Ctx, a: Agent, feelings: NonNullable<Decision["feelings"]>) {
  for (const f of feelings.slice(0, 4)) {
    const t = resolveTarget(ctx, a, f.about);
    if (t?.kind !== "agent") continue;
    const r = ctx.rel(a.id, t.a.id);
    if (f.feeling) r.feeling = f.feeling.slice(0, 120);
    if (typeof f.warmth === "number" && isFinite(f.warmth)) r.affinity = Math.max(-1, Math.min(1, r.affinity * 0.6 + Math.max(-1, Math.min(1, f.warmth)) * 0.4));
    ctx.touchRel(r);
  }
}

export function applyDecision(ctx: Ctx, a: Agent, d: Decision, model: string) {
  const firstMoment = a.decisions === 0;
  a.decisions++;
  a.latestReflection = d.reflection?.slice(0, 600) ?? a.latestReflection;
  if (d.intention !== undefined) a.intention = d.intention ? d.intention.slice(0, 300) : null;
  if (d.goals_drop?.length) a.goals = a.goals.filter((g) => !d.goals_drop!.some((x) => x.toLowerCase() === g.toLowerCase()));
  if (d.goals_add?.length) for (const g of d.goals_add.slice(0, 3)) if (!a.goals.includes(g) && a.goals.length < 6) a.goals.push(g.slice(0, 160));
  applyFeelings(ctx, a, d.feelings ?? []);
  if (d.diary?.body) ctx.state.newDiary.push({ agentId: a.id, sim: ctx.now, title: d.diary.title?.slice(0, 120) ?? null, body: d.diary.body.slice(0, 4000) });
  const consumed = a.pending.map((p) => p.text);
  a.pending = [];
  const result = startAction(ctx, a, d.action);
  if (!result.ok) {
    ctx.stimulus(a, { kind: "result", text: `You tried to ${d.action.type.replace("_", " ")} but: ${result.message}` });
    a.nextDecisionSim = ctx.now + 60;
  }
  ctx.state.newThoughts.push({ agentId: a.id, sim: ctx.now, kind: "decision", reflection: d.reflection ?? null, intention: d.intention ?? null, action: d.action, outcome: result.message, model });
  if (firstMoment) {
    ctx.event({ type: "first_thought", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)}'s first moment of awareness: "${(d.reflection ?? "").slice(0, 220)}"`, significance: 5, data: { action: d.action } });
    ctx.memory(a, "origin", `I became aware. My first thought: "${(d.reflection ?? "").slice(0, 200)}"`, 9);
  } else if (consumed.length && d.reflection) {
    // Nothing else needed: the consumed stimuli were already stored as memories.
  }
  ctx.touchAgent(a);
}

export function publicAgent(a: Agent) {
  return {
    id: a.id,
    ordinal: a.ordinal,
    name: a.name,
    appearance: a.appearance,
    x: +a.x.toFixed(2),
    z: +a.z.toFixed(2),
    heading: +a.heading.toFixed(2),
    status: a.status,
    action: a.action ? { type: a.action.type, label: a.action.label, startSim: a.action.startSim, endSim: a.action.endSim, path: a.action.path ?? null, target: a.action.target ?? null } : null,
    intention: a.intention,
    latestReflection: a.latestReflection,
    speech: a.speech,
    needs: a.needs,
    inventory: a.inventory,
    bornSim: a.bornSim,
    goals: a.goals,
  };
}

function tickPayload(state: WorldState, now: number) {
  return {
    sim: now,
    clock: state.world.clock,
    paused: state.world.clock.paused,
    pauseReason: state.world.pauseReason,
    weather: state.world.weather,
    agents: state.agents.filter((a) => state.dirtyAgents.has(a.id)).map(publicAgent),
    structures: state.structures.filter((s) => state.dirtyStructures.has(s.id) || state.newStructures.includes(s)),
    nodes: state.nodes.filter((n) => state.dirtyNodes.has(n.id)).map((n) => [n.id, Math.round(n.qty * 10) / 10]),
    wear: [...state.dirtyWear].map((c) => [c, state.wear.get(c) ?? 0]),
    events: state.newEvents.filter((e) => e.significance >= 1).slice(-40),
  };
}
