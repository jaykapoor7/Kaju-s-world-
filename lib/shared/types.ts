// Shared data shapes between the engine, the API and the renderer.

import type { ItemKind, NodeKind, StructureForm } from "./rules";

export type Inventory = Partial<Record<ItemKind, number>>;

export interface Clock {
  anchorReal: number; // epoch ms
  anchorSim: number; // sim seconds
  speed: number; // sim seconds per real second
  paused: boolean;
}

export interface Weather {
  kind: "clear" | "cloudy" | "overcast" | "rain" | "storm" | "fog" | "snow";
  cloud: number;
  rain: number;
  wind: number;
  temp: number;
  override?: { kind: Weather["kind"]; untilSim: number } | null;
}

export interface WorldConfig {
  model?: string; // decision model id
  reflectModel?: string;
  dailyBudgetUsd?: number;
  maxDecisionsPerTick?: number;
  minDecisionGapSim?: number;
  mortality?: boolean;
  targetSpeed?: number; // the pace the creator chose; the governor may run slower to stay in budget
  discoveries?: string[]; // recipe/form keys first discovered in this world
  capabilities?: string[]; // creator-granted capabilities
}

export interface World {
  id: string;
  name: string;
  kind: "canonical" | "test";
  seed: number;
  status: "unborn" | "alive";
  genesisReal: string | null;
  clock: Clock;
  pauseReason: string | null;
  lastTickSim: number | null;
  lastTickReal: string | null;
  tickCount: number;
  weather: Weather;
  config: WorldConfig;
  region: { name: string; planet?: { lat: number; lon: number } };
  presence?: CreatorPresence | null;
}

// The creator walking in the world. Visible presences can be seen and heard
// by inhabitants; an unseen one is only a camera.
export interface CreatorPresence {
  x: number;
  z: number;
  visible: boolean;
  since: number; // real ms when this appearance began
  real: number; // real ms of the latest position report
}

export const PRESENCE_TTL_MS = 120_000;
export function activePresence(w: { presence?: CreatorPresence | null }, realMs = Date.now()) {
  const p = w.presence;
  return p && p.visible && realMs - p.real < PRESENCE_TTL_MS ? p : null;
}

export interface Needs {
  hunger: number;
  thirst: number;
  fatigue: number;
  cold: number;
  health: number;
}

export interface Appearance {
  skin: string;
  hair: string;
  hairStyle: "short" | "long" | "tied" | "curly" | "shaved";
  cloth: string;
  accent: string;
  height: number; // metres
  build: number; // 0.85 .. 1.15
}

export interface PathAction {
  pts: [number, number][];
  ts: number[]; // sim time at each waypoint
}

export interface AgentAction {
  type: string;
  label: string; // human readable, e.g. "gathering berries"
  startSim: number;
  endSim: number;
  interruptible: boolean;
  path?: PathAction;
  target?: string; // N12 / S3 / agent id
  data?: Record<string, unknown>;
  then?: Omit<AgentAction, "startSim" | "endSim" | "path"> & { duration: number } | null;
}

export interface Stimulus {
  kind: "speech" | "creator" | "result" | "gift" | "agreement" | "notice" | "wake";
  sim: number;
  text: string;
  from?: string;
  urgent?: boolean;
}

export interface Knowledge {
  places: { name: string; x: number; z: number; note?: string }[];
  resources: Partial<Record<NodeKind | string, { id: number; x: number; z: number }[]>>;
  insights: string[];
  creatorSeen?: number; // the presence 'since' they last noticed the creator appear
}

export interface Agent {
  id: string;
  worldId: string;
  ordinal: number;
  name: string | null;
  nameOrigin: string | null;
  appearance: Appearance;
  bornSim: number;
  bornReal: string;
  x: number;
  z: number;
  heading: number;
  needs: Needs;
  status: "awake" | "asleep" | "collapsed" | "departed";
  action: AgentAction | null;
  intention: string | null;
  goals: string[];
  latestReflection: string | null;
  selfDescription: string | null;
  inventory: Inventory;
  explored: number[];
  knowledge: Knowledge;
  nextDecisionSim: number;
  pending: Stimulus[];
  decisions: number;
  speech: { text: string; sim: number; to?: string[] } | null;
}

export interface ResourceNode {
  id: number;
  kind: NodeKind;
  x: number;
  z: number;
  qty: number;
  maxQty: number;
  scale: number;
  rot: number;
  props: Record<string, unknown>;
}

export interface Structure {
  id: number;
  form: StructureForm | "mystery";
  name: string | null;
  description: string | null;
  x: number;
  z: number;
  rot: number;
  state: "building" | "complete" | "ruined";
  progress: number;
  materials: Inventory;
  contents: Inventory;
  builders: string[];
  owners: string[];
  shared: boolean;
  props: Record<string, unknown>;
  createdSim: number;
  updatedSim: number;
}

export interface Relationship {
  agentId: string;
  otherId: string;
  familiarity: number;
  affinity: number;
  interactions: number;
  feeling: string | null;
  knownName: string | null;
  firstMetSim: number | null;
  lastSim: number | null;
}

export interface WorldEvent {
  id?: number;
  sim: number;
  type: string;
  actors: string[];
  x?: number | null;
  z?: number | null;
  summary: string;
  data?: Record<string, unknown>;
  significance: number;
  realAt?: string;
}

export interface Message {
  id?: number;
  sim: number;
  fromKind: "agent" | "creator";
  fromId: string | null;
  toKind: "agent" | "creator" | "all" | "group";
  toIds: string[];
  channel: string;
  body: string;
  items?: Inventory | null;
  delivered?: boolean;
  readByCreator?: boolean;
  realAt?: string;
  replyTo?: number | null;
}

export const SIM_DAY = 86400;

export function simDayTime(sim: number) {
  const day = Math.floor(sim / SIM_DAY) + 1;
  const sec = ((sim % SIM_DAY) + SIM_DAY) % SIM_DAY;
  const hour = Math.floor(sec / 3600);
  const minute = Math.floor((sec % 3600) / 60);
  return { day, hour, minute, frac: sec / SIM_DAY };
}

export function formatSimTime(sim: number) {
  const { day, hour, minute } = simDayTime(sim);
  return `Day ${day}, ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function partOfDay(sim: number) {
  const { hour } = simDayTime(sim);
  if (hour < 5) return "deep night";
  if (hour < 7) return "dawn";
  if (hour < 11) return "morning";
  if (hour < 14) return "midday";
  if (hour < 18) return "afternoon";
  if (hour < 20) return "dusk";
  return "night";
}

export function isDark(sim: number) {
  const { hour } = simDayTime(sim);
  return hour < 5.5 || hour >= 20;
}

export function simNow(clock: Clock, realMs = Date.now()) {
  if (clock.paused) return clock.anchorSim;
  return clock.anchorSim + ((realMs - clock.anchorReal) / 1000) * clock.speed;
}

// Sun direction for a given time of day (also used by the renderer).
export function sunPosition(sim: number) {
  const { frac } = simDayTime(sim);
  const ang = (frac - 0.25) * Math.PI * 2; // sunrise ~06:00
  return { elevation: Math.sin(ang), azimuth: Math.cos(ang) };
}
