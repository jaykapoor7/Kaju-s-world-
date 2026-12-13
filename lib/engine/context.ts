// Tick context: the shared toolkit every engine system uses while mutating
// the world during one tick.

import { describeAppearance } from "../shared/appearance";
import { cellOf } from "../shared/pathing";
import { mulberry32, hashString } from "../shared/rng";
import { ITEMS, NODES, type ItemKind } from "../shared/rules";
import { createTerrain, describeDirection, type Terrain } from "../shared/terrain";
import type { Agent, Inventory, Relationship, ResourceNode, Stimulus, Structure, WorldEvent } from "../shared/types";
import { relKey, type WorldState } from "./state";

const terrainCache = new Map<number, Terrain>();
export function terrainFor(seed: number): Terrain {
  let t = terrainCache.get(seed);
  if (!t) {
    t = createTerrain(seed);
    terrainCache.set(seed, t);
  }
  return t;
}

const STOP = new Set("the a an and or of to in on at is it i my me you your we our this that with for from be was were are am have has had not no so but as by they them their there here what which who will would can could just about into very more some any all".split(" "));
export function keywordsOf(...texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const w of t.toLowerCase().split(/[^a-z0-9_#]+/)) if (w.length > 2 && !STOP.has(w)) out.add(w);
  }
  return [...out].slice(0, 24);
}

export class Ctx {
  terrain: Terrain;
  rand: () => number;
  realNow = Date.now(); // real time of this tick, for things measured in real time (the creator's presence)
  constructor(public state: WorldState, public now: number) {
    this.terrain = terrainFor(state.world.seed);
    this.rand = mulberry32(hashString(`${state.world.id}:${Math.floor(now)}`));
  }

  get world() {
    return this.state.world;
  }

  agent(id: string) {
    return this.state.agents.find((a) => a.id === id) ?? null;
  }
  node(id: number) {
    return this.state.nodes.find((n) => n.id === id) ?? null;
  }
  structure(id: number) {
    return this.state.structures.find((s) => s.id === id) ?? null;
  }
  touchAgent(a: Agent) {
    this.state.dirtyAgents.add(a.id);
  }
  touchNode(n: ResourceNode) {
    this.state.dirtyNodes.add(n.id);
  }
  touchStructure(s: Structure) {
    if (s.id > 0) this.state.dirtyStructures.add(s.id);
  }

  dist(a: { x: number; z: number }, b: { x: number; z: number }) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }
  where(from: { x: number; z: number }, to: { x: number; z: number }) {
    const d = this.dist(from, to);
    if (d < 3) return "right here";
    return `${Math.round(d)} m ${describeDirection(to.x - from.x, to.z - from.z)}`;
  }

  // ---- Identity as perceived by others ----
  rel(a: string, b: string): Relationship {
    const k = relKey(a, b);
    let r = this.state.relationships.get(k);
    if (!r) {
      r = { agentId: a, otherId: b, familiarity: 0, affinity: 0, interactions: 0, feeling: null, knownName: null, firstMetSim: this.now, lastSim: this.now };
      this.state.relationships.set(k, r);
      this.state.dirtyRelationships.add(k);
    }
    return r;
  }
  touchRel(r: Relationship) {
    this.state.dirtyRelationships.add(relKey(r.agentId, r.otherId));
  }
  // How `viewer` refers to `other`: by the name they have learned, or by description.
  labelFor(viewer: Agent, other: Agent) {
    const r = this.state.relationships.get(relKey(viewer.id, other.id));
    const known = r?.knownName;
    return known ? `${known} (#${other.ordinal})` : `${describeAppearance(other.appearance)} (#${other.ordinal})`;
  }
  shortLabel(viewer: Agent | null, other: Agent) {
    if (!viewer) return other.name ?? `Inhabitant #${other.ordinal}`;
    const r = this.state.relationships.get(relKey(viewer.id, other.id));
    return r?.knownName ?? `#${other.ordinal}`;
  }
  publicName(a: Agent) {
    return a.name ?? `Inhabitant #${a.ordinal}`;
  }

  // ---- Inventory ----
  count(inv: Inventory, k: ItemKind) {
    return inv[k] ?? 0;
  }
  add(inv: Inventory, k: ItemKind, n: number) {
    inv[k] = (inv[k] ?? 0) + n;
    if ((inv[k] ?? 0) <= 0) delete inv[k];
  }
  take(inv: Inventory, k: ItemKind, n: number) {
    if ((inv[k] ?? 0) < n) return false;
    this.add(inv, k, -n);
    return true;
  }
  carried(inv: Inventory) {
    let w = 0;
    for (const [k, n] of Object.entries(inv)) w += (ITEMS[k as ItemKind]?.weight ?? 1) * (n ?? 0);
    return w;
  }
  capacity(a: Agent) {
    return 22 + (this.count(a.inventory, "basket") > 0 ? 15 : 0);
  }
  describeInventory(inv: Inventory) {
    const parts = Object.entries(inv)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([k, n]) => `${n} ${ITEMS[k as ItemKind]?.label ?? k}`);
    return parts.length ? parts.join(", ") : "nothing";
  }
  hasTool(a: Agent, tools: string[]) {
    for (const [k, n] of Object.entries(a.inventory)) if ((n ?? 0) > 0 && ITEMS[k as ItemKind]?.tool && tools.includes(ITEMS[k as ItemKind].tool!)) return k as ItemKind;
    return null;
  }

  // ---- Environment queries ----
  nearWater(p: { x: number; z: number }, r = 5) {
    for (let a = 0; a < 8; a++) {
      for (const rr of [0, r * 0.5, r]) {
        const x = p.x + Math.cos((a / 8) * Math.PI * 2) * rr;
        const z = p.z + Math.sin((a / 8) * Math.PI * 2) * rr;
        if (this.terrain.isWater(x, z)) return true;
      }
    }
    return this.state.nodes.some((n) => n.kind === "spring" && this.dist(n, p) < r + 2);
  }
  nearestWater(p: { x: number; z: number }, maxR = 120): { x: number; z: number } | null {
    for (let r = 4; r <= maxR; r += 4) {
      for (let a = 0; a < 16; a++) {
        const x = p.x + Math.cos((a / 16) * Math.PI * 2) * r;
        const z = p.z + Math.sin((a / 16) * Math.PI * 2) * r;
        if (x < 0 || z < 0 || x > 512 || z > 512) continue;
        if (this.terrain.isWater(x, z)) return { x, z };
      }
    }
    return null;
  }
  litFireNear(p: { x: number; z: number }, r = 6) {
    return this.state.structures.find((s) => s.form === "fire" && s.state === "complete" && s.props.lit && this.dist(s, p) < r) ?? null;
  }
  shelterAt(p: { x: number; z: number }) {
    const cave = this.state.nodes.find((n) => n.kind === "cave" && this.dist(n, p) < 7);
    if (cave) return { kind: "cave", shelter: 0.9, warmth: 0.4, label: "the cave" };
    let best: { kind: string; shelter: number; warmth: number; label: string } | null = null;
    for (const s of this.state.structures) {
      if (s.state !== "complete" || s.form === "mystery") continue;
      const def = (FORMS_SHELTER as Record<string, { shelter: number; warmth: number }>)[s.form];
      if (!def || def.shelter <= 0) continue;
      if (this.dist(s, p) < 4 && (!best || def.shelter > best.shelter)) best = { kind: s.form, shelter: def.shelter, warmth: def.warmth, label: s.name ?? s.form.replace("_", "-") };
    }
    return best;
  }

  // ---- Records ----
  memory(agent: Agent, kind: string, content: string, importance: number, extraKeywords: string[] = [], related: string[] = []) {
    // Memories are kept in the first person.
    content = content.replace(/^You were\b/, "I was").replace(/^You\b/, "I").replace(/^Your\b/, "My").replace(/\byour\b/g, "my").replace(/\byou had\b/g, "I had");
    this.state.newMemories.push({ agentId: agent.id, sim: this.now, kind, content, importance, keywords: keywordsOf(content, ...extraKeywords), related });
  }
  event(e: Omit<WorldEvent, "sim"> & { sim?: number }) {
    this.state.newEvents.push({ sim: this.now, ...e });
  }
  stimulus(agent: Agent, s: Omit<Stimulus, "sim">) {
    agent.pending.push({ sim: this.now, ...s });
    if (agent.pending.length > 12) agent.pending.splice(0, agent.pending.length - 12);
    this.touchAgent(agent);
  }
  wearPath(pts: [number, number][]) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const d = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(d / 3));
      let last = -1;
      for (let s = 0; s <= steps; s++) {
        const c = cellOf(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps);
        if (c === last) continue;
        last = c;
        this.state.wear.set(c, Math.min(100, (this.state.wear.get(c) ?? 0) + 1));
        this.state.dirtyWear.add(c);
      }
    }
  }
  nodeLabel(n: ResourceNode) {
    return NODES[n.kind]?.label ?? n.kind;
  }
  discover(key: string): boolean {
    const d = (this.world.config.discoveries ??= []);
    if (d.includes(key)) return false;
    d.push(key);
    this.state.worldDirty = true;
    return true;
  }
}

import { FORMS } from "../shared/rules";
const FORMS_SHELTER = FORMS;
