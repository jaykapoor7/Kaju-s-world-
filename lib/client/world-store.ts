"use client";
// Client-side mirror of a world: fetched once, then kept live via Supabase
// Realtime broadcasts from the engine (with a polling fallback).

import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { create } from "zustand";
import type { Appearance, Clock, Needs, Structure, Weather } from "../shared/types";
import { simNow } from "../shared/types";

export interface PubAgent {
  id: string;
  ordinal: number;
  name: string | null;
  appearance: Appearance;
  x: number;
  z: number;
  heading: number;
  status: "awake" | "asleep" | "collapsed" | "departed";
  action: { type: string; label: string; startSim: number; endSim: number; path: { pts: [number, number][]; ts: number[] } | null; target: string | null } | null;
  intention: string | null;
  latestReflection: string | null;
  speech: { text: string; sim: number; to?: string[] } | null;
  needs: Needs;
  inventory: Record<string, number>;
  bornSim: number;
  goals: string[];
}

export type NodeTuple = [number, string, number, number, number, number, number, number]; // id, kind, x, z, qty, max, scale, rot

export interface WorldEventLite {
  id?: number;
  sim: number;
  type: string;
  actors: string[];
  x?: number | null;
  z?: number | null;
  summary: string;
  significance: number;
  real_at?: string;
}

export interface WorldMeta {
  id: string;
  name: string;
  kind: "canonical" | "test";
  seed: number;
  status: "unborn" | "alive";
  genesisReal: string | null;
  clock: Clock;
  pauseReason: string | null;
  weather: Weather;
  lastTickReal: string | null;
  tickCount: number;
}

interface State {
  worldId: string;
  loaded: boolean;
  error: string | null;
  world: WorldMeta | null;
  agents: PubAgent[];
  nodes: Map<number, NodeTuple>;
  nodesVersion: number;
  structures: Structure[];
  wear: Map<number, number>;
  wearVersion: number;
  events: WorldEventLite[];
  unread: number;
  usage: { costUsd: number; calls: number; budgetUsd: number } | null;
  clockOffset: number; // server - client ms
  selected: string | null;
  following: boolean;
  hovered: string | null;
  inspect: { kind: "node" | "structure" | "point"; id?: number; x: number; z: number } | null;
  ui: { hidden: boolean; panel: null | "history" | "society" | "sanctuary" | "creator" | "about"; tab: string; minimap: boolean; sound: boolean };
  creatorKey: string | null;
  flyTo: { x: number; z: number; dist?: number; t: number } | null;
  walk: { visible: boolean } | null; // the creator walking in the world (null = observing from above)
  live: boolean;
  set: (p: Partial<State>) => void;
  setUi: (p: Partial<State["ui"]>) => void;
  load: (worldId: string) => Promise<void>;
  simNow: () => number;
}

let channel: RealtimeChannel | null = null;
let poll: ReturnType<typeof setInterval> | null = null;

export const useWorld = create<State>((set, get) => ({
  worldId: "genesis",
  loaded: false,
  error: null,
  world: null,
  agents: [],
  nodes: new Map(),
  nodesVersion: 0,
  structures: [],
  wear: new Map(),
  wearVersion: 0,
  events: [],
  unread: 0,
  usage: null,
  clockOffset: 0,
  selected: null,
  following: false,
  hovered: null,
  inspect: null,
  ui: { hidden: false, panel: null, tab: "now", minimap: typeof window === "undefined" || window.innerWidth > 720, sound: false },
  creatorKey: typeof window !== "undefined" ? window.localStorage.getItem("kaju.creatorKey") : null,
  flyTo: null,
  walk: null,
  live: false,
  set: (p) => set(p),
  setUi: (p) => set({ ui: { ...get().ui, ...p } }),
  simNow: () => {
    const w = get().world;
    if (!w) return 0;
    return simNow(w.clock, Date.now() + get().clockOffset);
  },
  load: async (worldId) => {
    const t0 = Date.now();
    try {
      const r = await fetch(`/api/world?w=${worldId}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`world unavailable (${r.status})`);
      const d = await r.json();
      const t1 = Date.now();
      const nodes = new Map<number, NodeTuple>();
      for (const n of d.nodes as NodeTuple[]) nodes.set(n[0], n);
      set({
        worldId,
        loaded: true,
        error: null,
        world: d.world,
        agents: d.agents,
        nodes,
        nodesVersion: get().nodesVersion + 1,
        structures: d.structures,
        wear: new Map(d.wear),
        wearVersion: get().wearVersion + 1,
        events: d.events,
        unread: d.unread,
        usage: d.usage,
        clockOffset: d.serverTime - (t0 + t1) / 2,
      });
      if (d.realtime?.url && d.realtime?.key) subscribe(worldId, d.realtime.url, d.realtime.key);
      if (poll) clearInterval(poll);
      poll = setInterval(() => {
        if (document.visibilityState === "visible") void get().load(get().worldId);
      }, get().live ? 180000 : 60000);
    } catch (e) {
      set({ error: (e as Error).message, loaded: true });
    }
  },
}));

function subscribe(worldId: string, url: string, key: string) {
  if (channel && channel.topic === `realtime:world:${worldId}`) return;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  if (channel) void channel.unsubscribe();
  channel = sb.channel(`world:${worldId}`, { config: { broadcast: { self: false } } });
  channel
    .on("broadcast", { event: "tick" }, ({ payload }) => applyTick(payload))
    .on("broadcast", { event: "reload" }, () => void useWorld.getState().load(worldId))
    .on("broadcast", { event: "clock" }, ({ payload }) => {
      const s = useWorld.getState();
      if (s.world) s.set({ world: { ...s.world, clock: payload.clock, pauseReason: payload.pauseReason } });
    })
    .on("broadcast", { event: "weather" }, ({ payload }) => {
      const s = useWorld.getState();
      if (s.world) s.set({ world: { ...s.world, weather: payload.weather } });
    })
    .subscribe((status) => useWorld.getState().set({ live: status === "SUBSCRIBED" }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyTick(p: any) {
  const s = useWorld.getState();
  if (!s.world) return;
  const agents = [...s.agents];
  for (const a of p.agents as PubAgent[]) {
    const i = agents.findIndex((x) => x.id === a.id);
    if (i >= 0) agents[i] = a;
    else agents.push(a);
  }
  const nodes = s.nodes;
  for (const [id, qty] of p.nodes as [number, number][]) {
    const n = nodes.get(id);
    if (n) n[4] = qty;
  }
  const structures = [...s.structures];
  for (const st of p.structures as Structure[]) {
    const i = structures.findIndex((x) => x.id === st.id);
    if (i >= 0) structures[i] = st;
    else structures.push(st);
  }
  for (const [c, w] of p.wear as [number, number][]) s.wear.set(c, w);
  const events = [...s.events, ...(p.events as WorldEventLite[]).filter((e) => e.significance >= 2)].slice(-120);
  s.set({
    world: { ...s.world, clock: p.clock, pauseReason: p.pauseReason, weather: p.weather, lastTickReal: new Date().toISOString() },
    agents,
    nodesVersion: p.nodes.length ? s.nodesVersion + 1 : s.nodesVersion,
    structures,
    wearVersion: p.wear.length ? s.wearVersion + 1 : s.wearVersion,
    events,
  });
}

export async function creatorCall(action: string, body: Record<string, unknown>) {
  const key = useWorld.getState().creatorKey ?? "";
  const r = await fetch(`/api/creator/${action}`, { method: "POST", headers: { "content-type": "application/json", "x-creator-key": key }, body: JSON.stringify({ world: useWorld.getState().worldId, ...body }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? `failed (${r.status})`);
  return d;
}
