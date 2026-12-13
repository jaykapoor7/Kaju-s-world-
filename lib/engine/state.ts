// The in-memory world for one tick: loaded from storage, mutated by the
// engine, and written back as a set of changes in one transaction.

import type { Agent, Message, Relationship, ResourceNode, Structure, World, WorldEvent } from "../shared/types";

export interface MemoryRow {
  agentId: string;
  sim: number;
  kind: string;
  content: string;
  importance: number;
  keywords: string[];
  related?: string[];
}

export interface ThoughtRow {
  agentId: string;
  sim: number;
  kind: "decision" | "deep";
  reflection: string | null;
  intention: string | null;
  action: unknown;
  outcome: string | null;
  model: string | null;
}

export interface DiaryRow {
  agentId: string;
  sim: number;
  title: string | null;
  body: string;
}

export interface NoteRow {
  authorId: string | null;
  sim: number;
  x: number;
  z: number;
  structureId: number | null;
  body: string;
}

export interface Agreement {
  id: number;
  proposer: string;
  parties: string[];
  accepted: string[];
  declined: string[];
  text: string;
  status: "proposed" | "active" | "rejected" | "dissolved";
  sim: number;
  groupId: number | null;
  isNew?: boolean;
}

export interface Group {
  id: number;
  name: string;
  purpose: string | null;
  foundedSim: number;
  founders: string[];
  members: string[];
  rules: { text: string; sim: number; by: string }[];
  history: { sim: number; text: string }[];
  resources: Record<string, number>;
  isNew?: boolean;
}

export interface WorldState {
  world: World;
  agents: Agent[];
  nodes: ResourceNode[];
  structures: Structure[];
  wear: Map<number, number>;
  relationships: Map<string, Relationship>; // key `${a}|${b}`
  agreements: Agreement[];
  groups: Group[];
  notesNearby: { id: number; authorId: string | null; sim: number; x: number; z: number; body: string }[];
  // Change tracking
  dirtyAgents: Set<string>;
  dirtyNodes: Set<number>;
  dirtyStructures: Set<number>;
  newStructures: Structure[];
  dirtyWear: Set<number>;
  dirtyRelationships: Set<string>;
  dirtyAgreements: Set<number>;
  dirtyGroups: Set<number>;
  newMemories: MemoryRow[];
  newThoughts: ThoughtRow[];
  newDiary: DiaryRow[];
  newEvents: WorldEvent[];
  newMessages: Message[];
  deliveredMessageIds: number[];
  newNotes: NoteRow[];
  worldDirty: boolean;
}

export function emptyChanges(): Omit<WorldState, "world" | "agents" | "nodes" | "structures" | "wear" | "relationships" | "agreements" | "groups" | "notesNearby"> {
  return {
    dirtyAgents: new Set(),
    dirtyNodes: new Set(),
    dirtyStructures: new Set(),
    newStructures: [],
    dirtyWear: new Set(),
    dirtyRelationships: new Set(),
    dirtyAgreements: new Set(),
    dirtyGroups: new Set(),
    newMemories: [],
    newThoughts: [],
    newDiary: [],
    newEvents: [],
    newMessages: [],
    deliveredMessageIds: [],
    newNotes: [],
    worldDirty: false,
  };
}

export interface UsageDay {
  calls: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface CreatorInbound {
  id: number;
  sim: number;
  toKind: "agent" | "all" | "group";
  toIds: string[];
  channel: string;
  body: string;
  items: Record<string, number> | null;
  x?: number | null; // where spoken words were said, for in-person speech
  z?: number | null;
}

// Storage abstraction: Postgres in production, in-memory for tests.
export interface Store {
  acquireLease(worldId: string, seconds: number): Promise<boolean>;
  releaseLease(worldId: string): Promise<void>;
  loadWorld(worldId: string): Promise<World | null>;
  loadState(worldId: string): Promise<WorldState | null>;
  recentMemories(agentId: string, limit: number): Promise<MemoryRow[]>;
  recallMemories(agentId: string, keywords: string[], limit: number): Promise<MemoryRow[]>;
  coreMemories(agentId: string, limit: number): Promise<MemoryRow[]>;
  recentThoughts(agentId: string, limit: number): Promise<ThoughtRow[]>;
  undeliveredCreatorMessages(worldId: string): Promise<CreatorInbound[]>;
  commit(state: WorldState): Promise<void>;
  usageToday(): Promise<UsageDay>; // across all worlds (one shared budget)
  addUsage(worldId: string, u: Partial<UsageDay>): Promise<void>;
  broadcast(worldId: string, event: string, payload: unknown): Promise<void>;
  saveWorld(world: World): Promise<void>;
  createWorldContents(worldId: string, data: { nodes: Omit<ResourceNode, "id">[]; agents: Agent[] }): Promise<void>;
  logTick(worldId: string, sim: number, ms: number, decisions: number, note: string): Promise<void>;
  snapshot(worldId: string, sim: number, data: unknown): Promise<void>;
  lastSnapshotSim(worldId: string): Promise<number | null>;
}

export const relKey = (a: string, b: string) => `${a}|${b}`;
