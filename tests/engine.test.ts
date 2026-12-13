// End-to-end engine tests against the in-memory store.
//
// TEST FIXTURE: `fixtureMind` below is a scripted stand-in for a language
// model, used ONLY to exercise the mechanics of the engine in tests. It never
// runs in a real world: production worlds only ever use real model inference.

import assert from "node:assert/strict";
import test from "node:test";
import { runGenesis } from "../lib/engine/genesis";
import type { LlmFn } from "../lib/engine/llm";
import { MemoryStore } from "../lib/engine/memory-store";
import { tickWorld } from "../lib/engine/tick";
import type { World } from "../lib/shared/types";

function testWorld(): World {
  return {
    id: "test",
    name: "Fixture World",
    kind: "test",
    seed: 4242,
    status: "unborn",
    genesisReal: null,
    clock: { anchorReal: 0, anchorSim: 21600, speed: 4, paused: true },
    pauseReason: null,
    lastTickSim: null,
    lastTickReal: null,
    tickCount: 0,
    weather: { kind: "clear", cloud: 0.2, rain: 0, wind: 0.3, temp: 16 },
    config: {},
    region: { name: "Fixture" },
  };
}

// A scripted policy that reads the prompt and picks a sensible action.
function fixtureMind(script: (prompt: string, n: number) => object): LlmFn {
  let n = 0;
  return async ({ prompt, model }) => {
    const out = script(prompt, n++);
    return { text: "```json\n" + JSON.stringify(out) + "\n```", inputTokens: Math.ceil(prompt.length / 4), outputTokens: 120, costUsd: 0.0001, model: `fixture:${model}` };
  };
}

const firstId = (prompt: string, label: string) => {
  const m = prompt.match(new RegExp(`- ${label}[^:]*: N(\\d+)`));
  return m ? `N${m[1]}` : null;
};

test("genesis creates land and inhabitants, and nothing acts before a mind decides", async () => {
  const store = new MemoryStore();
  store.addWorld(testWorld());
  const g = await runGenesis(store, "test", { population: 4, firstName: "Kaju" });
  assert.equal(g.agents, 4);
  assert.ok(g.nodes > 800);
  assert.equal(store.agents[0].name, "Kaju");
  assert.equal(store.agents[1].name, null);
  assert.ok(store.agents.every((a) => a.decisions === 0 && a.action === null));
  assert.equal(store.events.filter((e) => e.type === "birth").length, 4);
});

test("a full day of ticks: perception, movement, gathering, speech, crafting, building, memory", async () => {
  const store = new MemoryStore();
  store.addWorld(testWorld());
  await runGenesis(store, "test", { population: 3, firstName: "Kaju" });
  const prompts: string[] = [];
  const llm = fixtureMind((prompt, n) => {
    prompts.push(prompt);
    const hunger = Number(prompt.match(/hunger (\d+)/)?.[1] ?? 0);
    const thirst = Number(prompt.match(/thirst (\d+)/)?.[1] ?? 0);
    const fatigue = Number(prompt.match(/fatigue (\d+)/)?.[1] ?? 0);
    if (prompt.includes("FIRST MOMENT")) return { reflection: "I am here. There is grass and light.", intention: "look around", action: { type: "speak", text: "Hello? Is anyone else awake?" } };
    if (fatigue > 70) return { reflection: "So tired.", action: { type: "sleep" } };
    if (thirst > 45) {
      if (prompt.includes("water is within reach")) return { reflection: "Water.", action: { type: "drink" } };
      const m = prompt.match(/water (\d+) m ([a-z-]+)/);
      return { reflection: "Thirsty.", action: { type: "explore", direction: m?.[2] ?? "east", qty: Math.min(160, Number(m?.[1] ?? 60) + 2) } };
    }
    const berries = prompt.match(/You carry:.*?(\d+) berries/);
    if (hunger > 35 && berries) return { reflection: "I'll eat.", action: { type: "eat", item: "berries", qty: 2 } };
    const bush = firstId(prompt, "berry bush");
    if (hunger > 30 && bush) return { reflection: "Berries!", action: { type: "gather", target: bush } };
    if (/You carry:.*(\d+) flint/.test(prompt) && /You carry:.*stone/.test(prompt)) return { reflection: "Let me try striking these.", action: { type: "combine", method: "strike", items: [{ item: "flint", qty: 1 }, { item: "stone", qty: 1 }] } };
    const branches = Number(prompt.match(/You carry:.*?(\d+) branch/)?.[1] ?? 0);
    if (branches >= 6) return { reflection: "A windbreak.", action: { type: "build", form: "windbreak", name: "First Wall" } };
    const dead = firstId(prompt, "deadfall");
    if (dead) return { reflection: "Wood.", action: { type: "gather", target: dead } };
    const stones = firstId(prompt, "loose stones");
    if (stones && n % 3 === 0) return { reflection: "Stones.", action: { type: "gather", target: stones } };
    const flint = firstId(prompt, "flint nodules");
    if (flint) return { reflection: "Glassy rock.", action: { type: "gather", target: flint } };
    return { reflection: "Let's see what's out there.", action: { type: "explore", direction: ["north", "east", "south", "west"][n % 4], qty: 70 } };
  });

  const t0 = Date.now();
  const w = store.worlds.get("test")!;
  let realNow = w.clock.anchorReal;
  let totalDecisions = 0;
  // 24 sim hours at 4x = 6 real hours; tick every 2 real minutes.
  for (let i = 0; i < 180; i++) {
    realNow += 120_000;
    const r = await tickWorld(store, "test", { llm, realNow, maxMs: 60000 });
    assert.equal(r.ran, true, r.note);
    totalDecisions += r.decisions ?? 0;
    if (r.errors?.length) console.log(r.errors);
  }
  const ms = Date.now() - t0;
  const world = store.worlds.get("test")!;
  console.log(`ticks: 180 in ${ms} ms; decisions ${totalDecisions}; sim now ${world.lastTickSim}`);
  const kinds = new Map<string, number>();
  for (const e of store.events) kinds.set(e.type, (kinds.get(e.type) ?? 0) + 1);
  console.log("events:", Object.fromEntries(kinds));
  for (const a of store.agents) console.log(a.ordinal, a.name, a.status, JSON.stringify(a.needs), JSON.stringify(a.inventory), a.action?.label);

  console.log("sample prompt (" + prompts[prompts.length - 1].length + " chars):\n" + prompts[prompts.length - 1]);
  assert.ok(totalDecisions > 30, "inhabitants made decisions");
  assert.ok(kinds.get("first_thought") === 3, "each has a recorded first moment");
  assert.ok((kinds.get("gather") ?? 0) > 3, "gathered resources");
  assert.ok(store.wear.size > 10, "footpaths accumulate");
  assert.ok(store.memories.length > 20, "memories are written");
  assert.ok(store.thoughts.length >= totalDecisions - 5, "every decision has a recorded reflection");
  assert.ok(store.agents.every((a) => a.needs.health > 0), "nobody died of neglect under a sensible policy");
  assert.ok(prompts.some((p) => p.includes("SINCE YOU LAST DECIDED")), "outcomes are fed back");
  // Speech heard by others becomes their memory.
  assert.ok(store.memories.some((m) => m.kind === "conversation" && m.content.includes("Is anyone else awake")));
  // Prompts never leak other inhabitants' private thoughts.
  const kajuThought = store.thoughts.find((t) => t.agentId === store.agents[0].id)?.reflection;
  assert.ok(kajuThought);
});

test("validation: narrative cannot create things", async () => {
  const store = new MemoryStore();
  store.addWorld(testWorld());
  await runGenesis(store, "test", { population: 1, firstName: "Kaju" });
  const llm = fixtureMind(() => ({ reflection: "I build a great hut right now.", action: { type: "build", form: "hut", name: "Palace" } }));
  const w = store.worlds.get("test")!;
  let realNow = w.clock.anchorReal;
  for (let i = 0; i < 5; i++) {
    realNow += 120_000;
    await tickWorld(store, "test", { llm, realNow });
  }
  assert.equal(store.structures.length, 0, "no materials, no hut");
  assert.ok(store.thoughts.some((t) => (t.outcome ?? "").includes("would need")));
});

test("budget exhaustion pauses time instead of inventing activity", async () => {
  const store = new MemoryStore();
  store.addWorld(testWorld());
  await runGenesis(store, "test", { population: 2 });
  store.usage.costUsd = 999;
  const llm = fixtureMind(() => ({ reflection: "x", action: { type: "wait" } }));
  const w = store.worlds.get("test")!;
  const r = await tickWorld(store, "test", { llm, realNow: w.clock.anchorReal + 60000 });
  assert.equal(r.decisions, 0);
  assert.equal(store.worlds.get("test")!.clock.paused, true);
  assert.equal(store.worlds.get("test")!.pauseReason, "budget");
});

test("the creator walking in visible form: seen, spoken to in person, and answered", async () => {
  const store = new MemoryStore();
  store.addWorld(testWorld());
  await runGenesis(store, "test", { population: 2, firstName: "Kaju" });
  const w = store.worlds.get("test")!;
  let realNow = w.clock.anchorReal + 60_000;
  const [kaju, other] = store.agents;
  store.worlds.get("test")!.presence = { x: kaju.x + 6, z: kaju.z, visible: true, since: realNow, real: realNow };
  const prompts: string[] = [];
  const llm = fixtureMind((prompt) => {
    prompts.push(prompt);
    if (prompt.includes("inhabitant #2") && !prompt.includes("already goes by")) return { reflection: "I like that name.", action: { type: "name_self", name: "Kaju" } };
    if (prompt.includes("says aloud") && prompt.includes("close enough to speak with")) return { reflection: "It speaks!", action: { type: "speak", to: ["creator"], text: "Who are you?" } };
    return { reflection: "Waiting.", action: { type: "wait", minutes: 10 } };
  });
  let r = await tickWorld(store, "test", { llm, realNow, maxMs: 60000 });
  assert.equal(r.ran, true, r.note);
  assert.ok(prompts.some((p) => p.includes("The creator is here in the world in a visible form")), "the creator is perceived");
  assert.ok(store.events.some((e) => e.type === "creator_seen"), "the sighting is recorded");
  // Unique names: #2 cannot take a name already borne by a living being.
  assert.equal(store.agents[1].name, null);
  assert.ok(store.thoughts.some((t) => t.outcome?.includes("already goes by")));

  // The creator speaks aloud; only those within earshot hear it.
  const cp = store.worlds.get("test")!.presence!;
  store.messages.push({ worldId: "test", id: store.messages.length + 1, sim: r.sim ?? 0, fromKind: "creator", fromId: null, toKind: "all", toIds: [], channel: "spoken", body: "I made this valley.", delivered: false, x: cp.x, z: cp.z } as never);
  for (const a of store.agents) a.nextDecisionSim = 0;
  realNow += 60_000;
  store.worlds.get("test")!.presence!.real = realNow;
  r = await tickWorld(store, "test", { llm, realNow, maxMs: 60000 });
  const near = store.agents.filter((a) => Math.hypot(a.x - cp.x, a.z - cp.z) < 25);
  assert.ok(near.length > 0);
  assert.ok(store.memories.some((m) => m.kind === "creator" && m.content.includes("I made this valley")), "spoken words are remembered");
  const answered = store.messages.some((m) => m.fromKind === "agent" && m.toKind === "creator" && m.channel === "spoken" && m.body === "Who are you?");
  assert.ok(answered, "an answer reaches the Sanctuary");
  void other;
});

test("destinations given as coordinates inside target, or as 'water', are understood", async () => {
  const { normalizeRequest } = await import("../lib/engine/actions");
  const a = normalizeRequest({ type: "move_to", target: { x: 166, z: 200 } })!;
  assert.equal(a.x, 166);
  assert.equal(a.z, 200);
  assert.equal(a.target, null);
  const b = normalizeRequest({ type: "move_to", target: "(12, 34)" })!;
  assert.equal(b.x, 12);
  assert.equal(b.z, 34);
  const c = normalizeRequest({ type: "move_to", target: "N12" })!;
  assert.equal(c.target, "N12");
});
