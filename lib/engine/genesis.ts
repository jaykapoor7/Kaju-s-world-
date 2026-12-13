// Genesis: the land's resources are laid down and the first inhabitants come
// into existence. For the canonical world this only ever happens when the
// creator chooses to begin it.

import { randomUUID } from "crypto";
import { generateAppearance } from "../shared/appearance";
import { generateNodes } from "../shared/landscape";
import { hashString, mulberry32 } from "../shared/rng";
import type { Agent, World } from "../shared/types";
import { terrainFor } from "./context";
import type { Store } from "./state";

export function findSpawn(seed: number): { x: number; z: number } {
  const t = terrainFor(seed);
  const r = mulberry32(seed ^ 0x5eed);
  let best = { x: 256, z: 256, score: -Infinity };
  for (let i = 0; i < 4000; i++) {
    const x = 120 + r() * 280;
    const z = 120 + r() * 280;
    const b = t.biomeAt(x, z);
    if (b !== "grassland" && b !== "meadow") continue;
    const d = t.riverDistance(x, z).d;
    const s = t.slopeAt(x, z);
    const score = -Math.abs(d - 45) - s * 80 - Math.hypot(x - 256, z - 256) * 0.15;
    if (score > best.score) best = { x, z, score };
  }
  return { x: best.x, z: best.z };
}

export function newInhabitant(world: World, ordinal: number, at: { x: number; z: number }, sim: number, name: string | null, nameOrigin: string | null): Agent {
  const r = mulberry32(hashString(`${world.id}:${ordinal}:${world.seed}`));
  const ang = r() * Math.PI * 2;
  const rad = 3 + r() * 14;
  return {
    id: randomUUID(),
    worldId: world.id,
    ordinal,
    name,
    nameOrigin,
    appearance: generateAppearance(hashString(`${world.id}:look:${ordinal}:${world.seed}`)),
    bornSim: sim,
    bornReal: new Date().toISOString(),
    x: +(at.x + Math.cos(ang) * rad).toFixed(2),
    z: +(at.z + Math.sin(ang) * rad).toFixed(2),
    heading: +(r() * Math.PI * 2).toFixed(2),
    needs: { hunger: 12 + Math.round(r() * 8), thirst: 18 + Math.round(r() * 10), fatigue: 4, cold: 10, health: 100 },
    status: "awake",
    action: null,
    intention: null,
    goals: [],
    latestReflection: null,
    selfDescription: null,
    inventory: {},
    explored: [],
    knowledge: { places: [], resources: {}, insights: [] },
    nextDecisionSim: sim + ordinal * 2,
    pending: [],
    decisions: 0,
    speech: null,
  };
}

export async function runGenesis(store: Store, worldId: string, opts: { population?: number; firstName?: string | null; speed?: number }) {
  const world = await store.loadWorld(worldId);
  if (!world) throw new Error("no such world");
  if (world.status === "alive") throw new Error("this world already exists");
  const t = terrainFor(world.seed);
  const nodes = generateNodes(t, world.seed).map((n) => ({ kind: n.kind, x: n.x, z: n.z, qty: n.qty, maxQty: n.qty, scale: n.scale, rot: n.rot, props: {} }));
  const startSim = 6 * 3600 + 20 * 60; // Day 1, 06:20, just after dawn
  const spawn = findSpawn(world.seed);
  const pop = Math.max(1, Math.min(30, opts.population ?? 10));
  const agents: Agent[] = [];
  for (let i = 1; i <= pop; i++) agents.push(newInhabitant(world, i, spawn, startSim, i === 1 ? opts.firstName ?? null : null, i === 1 && opts.firstName ? "creator" : null));
  await store.createWorldContents(worldId, { nodes, agents });
  world.status = "alive";
  world.genesisReal = new Date().toISOString();
  world.clock = { anchorReal: Date.now(), anchorSim: startSim, speed: opts.speed ?? world.clock.speed ?? 4, paused: false };
  world.pauseReason = null;
  world.lastTickSim = startSim;
  world.lastTickReal = new Date().toISOString();
  world.config = { ...world.config, discoveries: [] };
  await store.saveWorld(world);
  return { world, agents: agents.length, nodes: nodes.length, spawn };
}
