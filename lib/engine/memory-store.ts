// In-memory Store for local development and automated tests (disposable).

import type { Agent, Message, ResourceNode, Structure, World, WorldEvent } from "../shared/types";
import { emptyChanges, relKey, type Agreement, type CreatorInbound, type DiaryRow, type Group, type MemoryRow, type NoteRow, type Store, type ThoughtRow, type UsageDay, type WorldState } from "./state";
import type { Relationship } from "../shared/types";

const clone = <T,>(v: T): T => structuredClone(v);

export class MemoryStore implements Store {
  worlds = new Map<string, World>();
  agents: Agent[] = [];
  nodes: (ResourceNode & { worldId: string })[] = [];
  structures: (Structure & { worldId: string })[] = [];
  wear = new Map<string, number>();
  relationships = new Map<string, Relationship & { worldId: string }>();
  memories: (MemoryRow & { worldId: string })[] = [];
  thoughts: (ThoughtRow & { worldId: string })[] = [];
  diary: (DiaryRow & { worldId: string })[] = [];
  events: (WorldEvent & { worldId: string })[] = [];
  messages: (Message & { worldId: string; id: number })[] = [];
  notes: (NoteRow & { worldId: string; id: number })[] = [];
  agreements: (Agreement & { worldId: string })[] = [];
  groups: (Group & { worldId: string })[] = [];
  usage: UsageDay = { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  broadcasts: { worldId: string; event: string; payload: unknown }[] = [];
  snapshots: { worldId: string; sim: number }[] = [];
  leases = new Set<string>();
  ticks: string[] = [];

  addWorld(w: World) {
    this.worlds.set(w.id, clone(w));
  }

  async acquireLease(worldId: string) {
    if (this.leases.has(worldId)) return false;
    this.leases.add(worldId);
    return true;
  }
  async releaseLease(worldId: string) {
    this.leases.delete(worldId);
  }
  async loadWorld(worldId: string) {
    const w = this.worlds.get(worldId);
    return w ? clone(w) : null;
  }
  async loadState(worldId: string): Promise<WorldState | null> {
    const world = await this.loadWorld(worldId);
    if (!world) return null;
    const rel = new Map<string, Relationship>();
    for (const r of this.relationships.values()) if (r.worldId === worldId) rel.set(relKey(r.agentId, r.otherId), clone(r));
    const wear = new Map<number, number>();
    for (const [k, v] of this.wear) if (k.startsWith(`${worldId}:`)) wear.set(+k.split(":")[1], v);
    return {
      world,
      agents: clone(this.agents.filter((a) => a.worldId === worldId)),
      nodes: clone(this.nodes.filter((n) => n.worldId === worldId)),
      structures: clone(this.structures.filter((s) => s.worldId === worldId)),
      wear,
      relationships: rel,
      agreements: clone(this.agreements.filter((a) => a.worldId === worldId)),
      groups: clone(this.groups.filter((g) => g.worldId === worldId)),
      notesNearby: this.notes.filter((n) => n.worldId === worldId).map((n) => ({ id: n.id, authorId: n.authorId, sim: n.sim, x: n.x, z: n.z, body: n.body })),
      ...emptyChanges(),
    };
  }
  async recentMemories(agentId: string, limit: number) {
    return this.memories.filter((m) => m.agentId === agentId).slice(-limit);
  }
  async recallMemories(agentId: string, keywords: string[], limit: number) {
    return this.memories
      .filter((m) => m.agentId === agentId && m.keywords.some((k) => keywords.includes(k)))
      .sort((a, b) => b.importance - a.importance || b.sim - a.sim)
      .slice(0, limit);
  }
  async coreMemories(agentId: string, limit: number) {
    return this.memories
      .filter((m) => m.agentId === agentId && m.importance >= 7)
      .sort((a, b) => b.importance - a.importance || b.sim - a.sim)
      .slice(0, limit);
  }
  async recentThoughts(agentId: string, limit: number) {
    return this.thoughts.filter((t) => t.agentId === agentId && t.kind === "decision").slice(-limit).reverse();
  }
  async undeliveredCreatorMessages(worldId: string): Promise<CreatorInbound[]> {
    return this.messages
      .filter((m) => m.worldId === worldId && m.fromKind === "creator" && !m.delivered)
      .map((m) => ({ id: m.id, sim: m.sim, toKind: m.toKind as CreatorInbound["toKind"], toIds: m.toIds, channel: m.channel, body: m.body, items: (m.items as Record<string, number>) ?? null, x: (m as { x?: number }).x ?? null, z: (m as { z?: number }).z ?? null }));
  }
  async commit(s: WorldState) {
    const wid = s.world.id;
    this.worlds.set(wid, clone(s.world));
    for (const a of s.agents) if (s.dirtyAgents.has(a.id)) {
      const i = this.agents.findIndex((x) => x.id === a.id);
      if (i >= 0) this.agents[i] = clone(a);
    }
    for (const n of s.nodes) if (s.dirtyNodes.has(n.id)) {
      const i = this.nodes.findIndex((x) => x.id === n.id && x.worldId === wid);
      if (i >= 0) this.nodes[i] = { ...clone(n), worldId: wid };
    }
    for (const st of s.newStructures) this.structures.push({ ...clone(st), worldId: wid });
    for (const st of s.structures) if (s.dirtyStructures.has(st.id) && !s.newStructures.includes(st)) {
      const i = this.structures.findIndex((x) => x.id === st.id && x.worldId === wid);
      if (i >= 0) this.structures[i] = { ...clone(st), worldId: wid };
    }
    for (const c of s.dirtyWear) this.wear.set(`${wid}:${c}`, s.wear.get(c) ?? 0);
    for (const k of s.dirtyRelationships) {
      const r = s.relationships.get(k);
      if (r) this.relationships.set(k, { ...clone(r), worldId: wid });
    }
    for (const g of s.agreements) if (g.isNew || s.dirtyAgreements.has(g.id)) {
      const i = this.agreements.findIndex((x) => x.id === g.id && x.worldId === wid);
      const row = { ...clone(g), isNew: false, worldId: wid };
      if (i >= 0) this.agreements[i] = row;
      else this.agreements.push(row);
    }
    for (const g of s.groups) if (g.isNew || s.dirtyGroups.has(g.id)) {
      const i = this.groups.findIndex((x) => x.id === g.id && x.worldId === wid);
      const row = { ...clone(g), isNew: false, worldId: wid };
      if (i >= 0) this.groups[i] = row;
      else this.groups.push(row);
    }
    this.memories.push(...s.newMemories.map((m) => ({ ...m, worldId: wid })));
    this.thoughts.push(...s.newThoughts.map((m) => ({ ...m, worldId: wid })));
    this.diary.push(...s.newDiary.map((m) => ({ ...m, worldId: wid })));
    this.events.push(...s.newEvents.map((m) => ({ ...m, worldId: wid })));
    for (const m of s.newMessages) this.messages.push({ ...m, worldId: wid, id: this.messages.length + 1 });
    for (const id of s.deliveredMessageIds) {
      const m = this.messages.find((x) => x.id === id);
      if (m) m.delivered = true;
    }
    for (const n of s.newNotes) this.notes.push({ ...n, worldId: wid, id: this.notes.length + 1 });
  }
  async usageToday() {
    return { ...this.usage };
  }
  async addUsage(_w: string, u: Partial<UsageDay>) {
    this.usage.calls += u.calls ?? 0;
    this.usage.failures += u.failures ?? 0;
    this.usage.inputTokens += u.inputTokens ?? 0;
    this.usage.outputTokens += u.outputTokens ?? 0;
    this.usage.costUsd += u.costUsd ?? 0;
  }
  async broadcast(worldId: string, event: string, payload: unknown) {
    this.broadcasts.push({ worldId, event, payload });
  }
  async saveWorld(w: World) {
    this.worlds.set(w.id, clone(w));
  }
  async createWorldContents(worldId: string, data: { nodes: Omit<ResourceNode, "id">[]; agents: Agent[] }) {
    let id = this.nodes.length;
    for (const n of data.nodes) this.nodes.push({ ...n, id: ++id, worldId });
    this.agents.push(...clone(data.agents));
    for (const a of data.agents) this.events.push({ worldId, sim: a.bornSim, type: "birth", actors: [a.id], x: a.x, z: a.z, summary: `${a.name ?? `Inhabitant #${a.ordinal}`} came into existence.`, significance: 5 });
  }
  async logTick(worldId: string, sim: number, ms: number, decisions: number, note: string) {
    this.ticks.push(`${worldId} sim=${sim.toFixed(0)} ms=${ms} decisions=${decisions} ${note}`);
  }
  async snapshot(worldId: string, sim: number) {
    this.snapshots.push({ worldId, sim });
  }
  async lastSnapshotSim(worldId: string) {
    const s = this.snapshots.filter((x) => x.worldId === worldId);
    return s.length ? s[s.length - 1].sim : null;
  }
}
