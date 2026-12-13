// Actions: the only way an inhabitant changes the world.
//
// The model proposes an action; this module validates it against the
// authoritative state, schedules it over simulation time, and applies its
// real consequences when it completes. Narrative text never changes the world.

import { findPath, positionOnPath, timePath, headingOf } from "../shared/pathing";
import { FORMS, ITEMS, METHODS, NODES, findRecipe, resolveMaterials, type ItemKind, type Method, type StructureForm } from "../shared/rules";
import { REGION_SIZE } from "../shared/terrain";
import { activePresence, isDark, type Agent, type AgentAction, type Inventory, type Structure } from "../shared/types";
import type { Ctx } from "./context";
import { describeNeeds } from "./needs";
import { exploredCell } from "./perception";

export interface ActionRequest {
  type: string;
  target?: string | null;
  x?: number | null;
  z?: number | null;
  direction?: string | null;
  item?: string | null;
  items?: { item: string; qty: number }[] | null;
  qty?: number | null;
  method?: string | null;
  form?: string | null;
  name?: string | null;
  title?: string | null;
  text?: string | null;
  to?: string[] | null;
  channel?: string | null;
  minutes?: number | null;
  accept?: boolean | null;
}

export interface ActionResult {
  ok: boolean;
  message: string; // what the inhabitant experiences / learns immediately
}

export const ACTION_TYPES = [
  "move_to",
  "explore",
  "follow",
  "gather",
  "drink",
  "eat",
  "rest",
  "sleep",
  "wait",
  "inspect",
  "speak",
  "give",
  "combine",
  "build",
  "work_on",
  "add_fuel",
  "deposit",
  "take",
  "harvest",
  "decorate",
  "write_diary",
  "leave_note",
  "message_creator",
  "name_self",
  "name_place",
  "propose_agreement",
  "respond_agreement",
  "found_group",
  "join_group",
] as const;

export const CREATOR_CHANNELS = ["message", "letter", "prayer", "petition", "question", "request", "offering", "feature_request"] as const;

const DIRS: Record<string, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
  "north-east": [0.707, -0.707],
  northeast: [0.707, -0.707],
  "north-west": [-0.707, -0.707],
  northwest: [-0.707, -0.707],
  "south-east": [0.707, 0.707],
  southeast: [0.707, 0.707],
  "south-west": [-0.707, 0.707],
  southwest: [-0.707, 0.707],
};

const clampPos = (v: number) => Math.min(REGION_SIZE - 3, Math.max(3, v));
const fmt = (n: number) => Math.round(n);

// ---------------------------------------------------------------------------
// Resolution helpers

export function resolveItem(s: string | null | undefined): ItemKind | null {
  if (!s) return null;
  const k = s.toLowerCase().trim().replace(/\s+/g, "_");
  if (k in ITEMS) return k as ItemKind;
  const plain = s.toLowerCase().trim();
  for (const [key, def] of Object.entries(ITEMS)) if (def.label === plain || def.label === plain.replace(/s$/, "") || `${def.label}s` === plain) return key as ItemKind;
  for (const [key, def] of Object.entries(ITEMS)) if (plain.includes(def.label) || def.label.includes(plain)) return key as ItemKind;
  return null;
}

type Target =
  | { kind: "node"; id: number; x: number; z: number; label: string }
  | { kind: "structure"; s: Structure; x: number; z: number; label: string }
  | { kind: "agent"; a: Agent; x: number; z: number; label: string }
  | { kind: "place"; x: number; z: number; label: string };

export function resolveTarget(ctx: Ctx, me: Agent, t: string | null | undefined): Target | null {
  if (!t) return null;
  const s = t.trim();
  let m = s.match(/^N\s*(\d+)$/i);
  if (m) {
    const n = ctx.node(+m[1]);
    return n ? { kind: "node", id: n.id, x: n.x, z: n.z, label: ctx.nodeLabel(n) } : null;
  }
  m = s.match(/^S\s*(\d+)$/i);
  if (m) {
    const st = ctx.structure(+m[1]);
    return st ? { kind: "structure", s: st, x: st.x, z: st.z, label: st.name ?? st.form.replace("_", "-") } : null;
  }
  m = s.match(/#\s*(\d+)/);
  if (m) {
    const a = ctx.state.agents.find((o) => o.ordinal === +m![1] && o.id !== me.id);
    return a ? { kind: "agent", a, x: a.x, z: a.z, label: ctx.shortLabel(me, a) } : null;
  }
  const low = s.toLowerCase();
  if (/^(the )?creator$/.test(low)) {
    const cp = activePresence(ctx.world, ctx.realNow);
    return cp && ctx.dist(cp, me) < 60 ? { kind: "place", x: cp.x, z: cp.z, label: "the creator" } : null;
  }
  // A name they know for someone.
  for (const o of ctx.state.agents) {
    if (o.id === me.id) continue;
    const r = ctx.state.relationships.get(`${me.id}|${o.id}`);
    if (r?.knownName && r.knownName.toLowerCase() === low) return { kind: "agent", a: o, x: o.x, z: o.z, label: r.knownName };
  }
  for (const p of me.knowledge.places) if (p.name.toLowerCase() === low) return { kind: "place", x: p.x, z: p.z, label: p.name };
  for (const st of ctx.state.structures) if (st.name && st.name.toLowerCase() === low) return { kind: "structure", s: st, x: st.x, z: st.z, label: st.name };
  return null;
}

function resolveAgents(ctx: Ctx, me: Agent, names: string[] | null | undefined): Agent[] {
  const out: Agent[] = [];
  for (const n of names ?? []) {
    const t = resolveTarget(ctx, me, n);
    if (t?.kind === "agent" && !out.includes(t.a)) out.push(t.a);
  }
  return out;
}

function nodeAt(ctx: Ctx, me: Agent, t: Target | null, kindHint?: string | null) {
  if (t?.kind === "node") return ctx.node(t.id);
  if (kindHint) {
    const k = kindHint.toLowerCase();
    const near = ctx.state.nodes
      .filter((n) => (n.kind.includes(k.replace(/\s+/g, "_")) || NODES[n.kind].label.includes(k)) && ctx.dist(n, me) < 60)
      .sort((a, b) => ctx.dist(a, me) - ctx.dist(b, me));
    return near[0] ?? null;
  }
  return null;
}

function parseItems(list: ActionRequest["items"], single?: string | null, qty?: number | null): { inv: Inventory; unknown: string[] } {
  const inv: Inventory = {};
  const unknown: string[] = [];
  const all = [...(list ?? [])];
  if (single) all.push({ item: single, qty: qty ?? 1 });
  for (const { item, qty: q } of all) {
    const k = resolveItem(item);
    if (!k) unknown.push(item);
    else inv[k] = (inv[k] ?? 0) + Math.max(1, Math.round(q || 1));
  }
  return { inv, unknown };
}

// ---------------------------------------------------------------------------
// Scheduling

function schedule(ctx: Ctx, a: Agent, act: Omit<AgentAction, "startSim">) {
  a.action = { startSim: ctx.now, ...act };
  ctx.touchAgent(a);
}

// Walk to a point, optionally doing something on arrival.
function walk(ctx: Ctx, a: Agent, dest: [number, number], label: string, type: "move_to" | "explore" | "follow", then?: AgentAction["then"]): ActionResult {
  const to: [number, number] = [clampPos(dest[0]), clampPos(dest[1])];
  if (Math.hypot(to[0] - a.x, to[1] - a.z) < 1.5) {
    if (then) return startAction(ctx, a, then.data?.request as ActionRequest, true);
    return { ok: false, message: "You are already there." };
  }
  const blocked = new Set<number>();
  const path = findPath(ctx.terrain, [a.x, a.z], to, ctx.state.wear, blocked);
  if (!path) return { ok: false, message: "You can find no way to get there on foot; deep water or sheer rock is in the way." };
  const ts = timePath(ctx.terrain, path, ctx.now, ctx.state.wear);
  schedule(ctx, a, { type, label, endSim: ts[ts.length - 1], interruptible: true, path: { pts: path.map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]), ts: ts.map((t) => +t.toFixed(1)) }, data: { dest: to }, then: then ?? null });
  const mins = Math.max(1, Math.round((ts[ts.length - 1] - ctx.now) / 60));
  return { ok: true, message: `You set off (${mins} min walk).` };
}

// If the target is not within reach, walk there first and then retry the request.
function approach(ctx: Ctx, a: Agent, t: { x: number; z: number; label: string }, req: ActionRequest, verb: string, reach = 3.5): ActionResult | null {
  const d = ctx.dist(a, t);
  if (d <= reach) return null;
  // Stop just short of the target.
  const k = Math.max(0, (d - 1.6) / d);
  const dest: [number, number] = [a.x + (t.x - a.x) * k, a.z + (t.z - a.z) * k];
  return walk(ctx, a, dest, `walking to ${t.label} to ${verb}`, "move_to", { type: req.type, label: verb, interruptible: true, duration: 0, data: { request: req } });
}

// ---------------------------------------------------------------------------
// Start an action (validation + scheduling, or immediate effect).

const STRING_FIELDS = ["type", "target", "direction", "item", "method", "form", "name", "title", "text", "channel"] as const;
const NUMBER_FIELDS = ["x", "z", "qty", "minutes"] as const;

/** Models occasionally return numbers, arrays or objects where text is expected; coerce rather than crash. */
export function normalizeRequest(raw: unknown): ActionRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = { ...(raw as Record<string, unknown>) };
  // Coordinates given inside "target", as {"x":..,"z":..}, [x, z] or "(x, z)".
  const t = r.target;
  let xy: [unknown, unknown] | null = null;
  if (t && typeof t === "object" && !Array.isArray(t) && "x" in t) xy = [(t as { x: unknown }).x, (t as { z?: unknown; y?: unknown }).z ?? (t as { y?: unknown }).y];
  else if (Array.isArray(t) && t.length === 2 && t.every((v) => typeof v === "number")) xy = [t[0], t[1]];
  else if (typeof t === "string") {
    const m = t.match(/^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/);
    if (m) xy = [m[1], m[2]];
  }
  if (xy && r.x == null && r.z == null) {
    r.x = Number(xy[0]);
    r.z = Number(xy[1]);
    r.target = null;
  }
  for (const k of STRING_FIELDS) {
    const v = r[k];
    if (v == null) continue;
    if (typeof v === "string") continue;
    if (typeof v === "number" || typeof v === "boolean") r[k] = String(v);
    else if (Array.isArray(v)) r[k] = v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
    else r[k] = JSON.stringify(v);
  }
  if (typeof r.target === "string" && /^\d+$/.test(r.target)) r.target = `N${r.target}`;
  for (const k of NUMBER_FIELDS) {
    const v = r[k];
    if (v == null) continue;
    const n = typeof v === "number" ? v : Number(v);
    r[k] = Number.isFinite(n) ? n : null;
  }
  if (r.to != null) r.to = (Array.isArray(r.to) ? r.to : [r.to]).map((x) => String(x));
  if (r.items != null) {
    if (!Array.isArray(r.items)) {
      r.items = typeof r.items === "object" ? Object.entries(r.items as Record<string, unknown>).map(([item, qty]) => ({ item, qty: Number(qty) || 1 })) : null;
    } else {
      r.items = (r.items as unknown[]).map((x) => (typeof x === "string" ? { item: x, qty: 1 } : { item: String((x as { item?: unknown }).item ?? ""), qty: Number((x as { qty?: unknown }).qty) || 1 }));
    }
  }
  if (typeof r.accept === "string") r.accept = /^(yes|true|accept)/i.test(r.accept as string);
  return r as unknown as ActionRequest;
}

export function startAction(ctx: Ctx, a: Agent, rawReq: ActionRequest, chained = false): ActionResult {
  const req = normalizeRequest(rawReq);
  if (!req || !req.type) return { ok: false, message: "You hesitate, unsure what to do." };
  const type = req.type;
  const tgt = resolveTarget(ctx, a, req.target);

  switch (type) {
    case "move_to": {
      if (tgt) {
        if (tgt.kind === "agent") return walk(ctx, a, [tgt.x, tgt.z], `walking toward ${tgt.label}`, "move_to");
        return walk(ctx, a, [tgt.x, tgt.z], `walking to ${tgt.label}`, "move_to");
      }
      if (typeof req.x === "number" && typeof req.z === "number") return walk(ctx, a, [req.x, req.z], `walking to (${fmt(req.x)}, ${fmt(req.z)})`, "move_to");
      if (req.direction) return startAction(ctx, a, { ...req, type: "explore" });
      // "water", "the river", "lake": the nearest water they can see.
      if (/\b(water|river|stream|lake|shore)\b/i.test(req.target ?? "")) {
        const wpos = ctx.nearestWater(a, isDark(ctx.now) ? 30 : 160);
        if (wpos) return walk(ctx, a, [wpos.x, wpos.z], "walking to the water", "move_to");
        return { ok: false, message: "You can't see any water from here." };
      }
      // "move_to north-east", "towards the river to the east": treat a bare direction as exploring that way.
      const dirWord = (req.target ?? "").toLowerCase().match(/\b(north-east|north-west|south-east|south-west|northeast|northwest|southeast|southwest|north|south|east|west)\b/)?.[1];
      if (dirWord) return startAction(ctx, a, { ...req, type: "explore", target: null, direction: dirWord.replace(/^(north|south)(east|west)$/, "$1-$2"), qty: req.qty ?? 60 });
      return { ok: false, message: `You don't know where "${req.target ?? "that"}" is.` };
    }
    case "explore": {
      const dir = DIRS[(req.direction ?? "").toLowerCase().trim()];
      if (!dir) return { ok: false, message: "Explore which direction? (north, north-east, east, ...)" };
      const dist = Math.min(160, Math.max(30, req.qty ?? 90));
      return walk(ctx, a, [a.x + dir[0] * dist, a.z + dir[1] * dist], `exploring to the ${req.direction}`, "explore");
    }
    case "follow": {
      if (tgt?.kind !== "agent") return { ok: false, message: "Follow whom? They must be someone you can see." };
      return walk(ctx, a, [tgt.x + 1.5, tgt.z + 1.5], `following ${tgt.label}`, "follow");
    }
    case "gather": {
      const n = nodeAt(ctx, a, tgt, req.item ?? req.target);
      if (!n) return { ok: false, message: "You don't see that resource nearby. Name it by its N-number." };
      const def = NODES[n.kind];
      if (!Object.keys(def.yields).length) return { ok: false, message: `There is nothing to gather from ${def.label}.` };
      const go = approach(ctx, a, { x: n.x, z: n.z, label: `the ${def.label}` }, { ...req, target: `N${n.id}` }, `gather from the ${def.label}`);
      if (go) return go;
      if (n.qty < 1) return { ok: false, message: `The ${def.label} has nothing left to take for now. It may recover with time.` };
      if (ctx.carried(a.inventory) >= ctx.capacity(a)) return { ok: false, message: "You cannot carry any more." };
      const tool = def.requiresTool ? ctx.hasTool(a, def.requiresTool as string[]) : null;
      schedule(ctx, a, { type: "gather", label: `gathering from the ${def.label}`, endSim: ctx.now + def.gatherMinutes * 60 * (tool || !def.requiresTool ? 1 : 1.3), interruptible: true, target: `N${n.id}`, data: { node: n.id, tool } });
      return { ok: true, message: `You begin gathering from the ${def.label}.` };
    }
    case "drink": {
      if (ctx.nearWater(a, 5)) {
        schedule(ctx, a, { type: "drink", label: "drinking", endSim: ctx.now + 180, interruptible: false, data: { source: "water" } });
        return { ok: true, message: "You kneel and drink." };
      }
      if (ctx.count(a.inventory, "water_pot") > 0) {
        schedule(ctx, a, { type: "drink", label: "drinking from a pot", endSim: ctx.now + 120, interruptible: false, data: { source: "pot" } });
        return { ok: true, message: "You drink from your pot." };
      }
      const w = ctx.nearestWater(a, 200);
      return { ok: false, message: `There is no water within reach.${w ? ` The nearest water you can make out is ${ctx.where(a, w)}.` : ""}` };
    }
    case "eat": {
      const k = resolveItem(req.item);
      if (!k || ctx.count(a.inventory, k) < 1) return { ok: false, message: `You have no ${req.item ?? "food"} to eat.` };
      const def = ITEMS[k];
      if (!def.food) return { ok: false, message: `${def.label} is not something you can eat.` };
      const q = Math.min(ctx.count(a.inventory, k), Math.max(1, req.qty ?? 1), 6);
      schedule(ctx, a, { type: "eat", label: `eating ${def.label}`, endSim: ctx.now + 120 * q, interruptible: false, data: { item: k, qty: q } });
      return { ok: true, message: `You eat ${q} ${def.label}.` };
    }
    case "rest": {
      const mins = Math.min(240, Math.max(10, req.minutes ?? 45));
      schedule(ctx, a, { type: "rest", label: "resting", endSim: ctx.now + mins * 60, interruptible: true });
      return { ok: true, message: `You rest for a while.` };
    }
    case "sleep": {
      a.status = "asleep";
      schedule(ctx, a, { type: "sleep", label: "sleeping", endSim: ctx.now + 10 * 3600, interruptible: false });
      const sh = ctx.shelterAt(a);
      ctx.event({ type: "sleep", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} lay down to sleep${sh ? ` in ${sh.label}` : " in the open"}.`, significance: 1 });
      return { ok: true, message: "You lie down to sleep." };
    }
    case "wait": {
      const mins = Math.min(120, Math.max(5, req.minutes ?? 20));
      schedule(ctx, a, { type: "wait", label: "watching and waiting", endSim: ctx.now + mins * 60, interruptible: true });
      return { ok: true, message: "You wait and watch." };
    }
    case "inspect": {
      const k = resolveItem(req.item ?? req.target);
      if (!tgt && k && ctx.count(a.inventory, k) > 0) {
        schedule(ctx, a, { type: "inspect", label: `examining ${ITEMS[k].label}`, endSim: ctx.now + 180, interruptible: true, data: { item: k } });
        return { ok: true, message: `You turn the ${ITEMS[k].label} over in your hands.` };
      }
      if (!tgt) return { ok: false, message: "Inspect what? Name something you can see or carry." };
      const go = approach(ctx, a, tgt, req, `look closely at ${tgt.label}`, 6);
      if (go) return go;
      schedule(ctx, a, { type: "inspect", label: `examining ${tgt.label}`, endSim: ctx.now + 240, interruptible: true, target: req.target ?? undefined, data: {} });
      return { ok: true, message: `You look closely at ${tgt.label}.` };
    }
    case "speak":
      return speak(ctx, a, req);
    case "give": {
      const to = resolveAgents(ctx, a, req.to?.length ? req.to : req.target ? [req.target] : [])[0];
      if (!to) return { ok: false, message: "Give to whom? They must be someone you can see." };
      const k = resolveItem(req.item);
      const q = Math.max(1, Math.round(req.qty ?? 1));
      if (!k || ctx.count(a.inventory, k) < q) return { ok: false, message: `You don't have ${q} ${req.item ?? "of that"}.` };
      const go = approach(ctx, a, { x: to.x, z: to.z, label: ctx.shortLabel(a, to) }, { ...req, target: `#${to.ordinal}`, to: null }, `give something to ${ctx.shortLabel(a, to)}`, 4);
      if (go) return go;
      ctx.take(a.inventory, k, q);
      ctx.add(to.inventory, k, q);
      ctx.touchAgent(to);
      const r1 = ctx.rel(to.id, a.id);
      r1.affinity = Math.min(1, r1.affinity + 0.08);
      r1.interactions++;
      r1.lastSim = ctx.now;
      ctx.touchRel(r1);
      const r2 = ctx.rel(a.id, to.id);
      r2.interactions++;
      r2.lastSim = ctx.now;
      ctx.touchRel(r2);
      ctx.stimulus(to, { kind: "gift", text: `${ctx.labelFor(to, a)} gave you ${q} ${ITEMS[k].label}.`, from: a.id, urgent: true });
      ctx.memory(to, "interaction", `${ctx.shortLabel(to, a)} gave me ${q} ${ITEMS[k].label}.`, 5, [], [a.id]);
      ctx.memory(a, "interaction", `I gave ${q} ${ITEMS[k].label} to ${ctx.shortLabel(a, to)}.`, 4, [], [to.id]);
      ctx.event({ type: "gift", actors: [a.id, to.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} gave ${q} ${ITEMS[k].label} to ${ctx.publicName(to)}.`, significance: 2, data: { item: k, qty: q } });
      schedule(ctx, a, { type: "give", label: `handing ${ITEMS[k].label} to ${ctx.shortLabel(a, to)}`, endSim: ctx.now + 60, interruptible: true });
      return { ok: true, message: `You hand ${q} ${ITEMS[k].label} to ${ctx.shortLabel(a, to)}.` };
    }
    case "combine": {
      const method = (req.method ?? "").toLowerCase().trim() as Method;
      if (!METHODS.includes(method)) return { ok: false, message: `How? Choose a method: ${METHODS.join(", ")}.` };
      const { inv, unknown } = parseItems(req.items, req.item, req.qty);
      if (unknown.length) return { ok: false, message: `You don't recognise ${unknown.join(", ")} among your things.` };
      if (!Object.keys(inv).length) return { ok: false, message: "Combine what? List the items and how many." };
      for (const [k, q] of Object.entries(inv)) if (ctx.count(a.inventory, k as ItemKind) < (q ?? 0)) return { ok: false, message: `You don't have ${q} ${ITEMS[k as ItemKind].label}.` };
      const recipe = findRecipe(method, inv);
      if (recipe?.needsFire && !ctx.litFireNear(a, 5)) return { ok: false, message: "That would need the heat of a burning fire close by." };
      if (recipe?.needsWater && !ctx.nearWater(a, 5)) return { ok: false, message: "That would need water close at hand." };
      const minutes = recipe ? recipe.minutes : 15;
      schedule(ctx, a, { type: "combine", label: `trying to ${method} ${Object.keys(inv).map((k) => ITEMS[k as ItemKind].label).join(" and ")}`, endSim: ctx.now + minutes * 60, interruptible: true, data: { method, inv, name: req.name ?? null } });
      return { ok: true, message: `You set to work, trying to ${method} them.` };
    }
    case "build":
      return build(ctx, a, req);
    case "work_on": {
      if (tgt?.kind !== "structure") return { ok: false, message: "Work on which structure? Use its S-number." };
      const s = tgt.s;
      if (s.state !== "building") return { ok: false, message: `${tgt.label} needs no more building work.` };
      const go = approach(ctx, a, tgt, req, `work on ${tgt.label}`, 4);
      if (go) return go;
      const remaining = Number(s.props.work ?? 0) - s.progress;
      const mins = Math.min(120, Math.max(10, remaining));
      schedule(ctx, a, { type: "build", label: `building ${tgt.label}`, endSim: ctx.now + mins * 60, interruptible: true, target: `S${s.id}`, data: { structure: s.id } });
      return { ok: true, message: `You work on ${tgt.label}.` };
    }
    case "add_fuel": {
      const fire = tgt?.kind === "structure" && tgt.s.form === "fire" ? tgt.s : ctx.state.structures.find((s) => s.form === "fire" && s.state === "complete" && ctx.dist(s, a) < 6);
      if (!fire) return { ok: false, message: "There is no fireplace here to feed." };
      const go = approach(ctx, a, { x: fire.x, z: fire.z, label: "the fire" }, { ...req, target: `S${fire.id}` }, "tend the fire", 3.5);
      if (go) return go;
      const q = Math.min(ctx.count(a.inventory, "branch"), Math.max(1, req.qty ?? 2));
      const logs = Math.min(ctx.count(a.inventory, "log"), 1);
      if (q < 1 && logs < 1) return { ok: false, message: "You have no wood to add." };
      ctx.take(a.inventory, "branch", q);
      if (logs) ctx.take(a.inventory, "log", logs);
      fire.props.fuel = Number(fire.props.fuel ?? 0) + q * 45 * 60 + logs * 180 * 60;
      let msg = `You add ${q ? `${q} branches` : ""}${q && logs ? " and " : ""}${logs ? "a log" : ""}.`;
      if (!fire.props.lit) {
        const igniter = ctx.count(a.inventory, "ember") ? "ember" : ctx.count(a.inventory, "torch") ? "torch" : null;
        const otherFire = ctx.state.structures.find((s) => s.id !== fire.id && s.form === "fire" && s.props.lit && ctx.dist(s, a) < 25);
        if (igniter) {
          ctx.take(a.inventory, igniter, 1);
          fire.props.lit = true;
          msg += ` You use your ${ITEMS[igniter].label} to bring the fire back to life.`;
        } else if (otherFire) {
          fire.props.lit = true;
          msg += " You carry a burning stick from the other fire and it catches.";
        } else msg += " But the fireplace is cold; it needs an ember or a flame to light.";
        if (fire.props.lit) ctx.event({ type: "fire_lit", actors: [a.id], x: fire.x, z: fire.z, summary: `${ctx.publicName(a)} rekindled ${fire.name ?? "a fire"}.`, significance: 2 });
      }
      ctx.touchStructure(fire);
      ctx.touchAgent(a);
      schedule(ctx, a, { type: "add_fuel", label: "tending the fire", endSim: ctx.now + 120, interruptible: true });
      return { ok: true, message: msg };
    }
    case "deposit":
    case "take": {
      if (tgt?.kind !== "structure") return { ok: false, message: "Which structure? Use its S-number." };
      const s = tgt.s;
      if (s.state !== "complete") return { ok: false, message: `${tgt.label} isn't finished.` };
      const go = approach(ctx, a, tgt, req, type === "deposit" ? `store things in ${tgt.label}` : `take things from ${tgt.label}`, 4);
      if (go) return go;
      const { inv, unknown } = parseItems(req.items, req.item, req.qty);
      if (unknown.length || !Object.keys(inv).length) return { ok: false, message: "Which items, and how many?" };
      const from = type === "deposit" ? a.inventory : s.contents;
      const to = type === "deposit" ? s.contents : a.inventory;
      for (const [k, q] of Object.entries(inv)) if ((from[k as ItemKind] ?? 0) < (q ?? 0)) return { ok: false, message: `There aren't ${q} ${ITEMS[k as ItemKind].label} to move.` };
      if (type === "deposit") {
        const cap = FORMS[s.form as StructureForm]?.capacity ?? 0;
        const total = Object.values(s.contents).reduce((p, q) => p + (q ?? 0), 0) + Object.values(inv).reduce((p, q) => p + (q ?? 0), 0);
        if (!cap || total > cap) return { ok: false, message: `${tgt.label} cannot hold that much.` };
      }
      for (const [k, q] of Object.entries(inv)) {
        ctx.add(from, k as ItemKind, -(q ?? 0));
        ctx.add(to, k as ItemKind, q ?? 0);
      }
      const desc = ctx.describeInventory(inv);
      const unauthorized = type === "take" && !s.shared && s.owners.length > 0 && !s.owners.includes(a.id);
      ctx.event({ type: type === "deposit" ? "store" : "withdraw", actors: [a.id, ...s.owners.filter((o) => o !== a.id)], x: s.x, z: s.z, summary: `${ctx.publicName(a)} ${type === "deposit" ? "stored" : "took"} ${desc} ${type === "deposit" ? "in" : "from"} ${s.name ?? `the ${s.form.replace("_", "-")}`}${unauthorized ? " (built by others)" : ""}.`, significance: unauthorized ? 3 : 1, data: { structure: s.id, items: inv, unauthorized } });
      ctx.touchStructure(s);
      ctx.touchAgent(a);
      schedule(ctx, a, { type, label: type === "deposit" ? "storing things" : "taking things", endSim: ctx.now + 120, interruptible: true });
      return { ok: true, message: `You ${type === "deposit" ? "store" : "take"} ${desc}.` };
    }
    case "harvest": {
      if (tgt?.kind !== "structure" || tgt.s.form !== "field") return { ok: false, message: "Harvest which field? Use its S-number." };
      const go = approach(ctx, a, tgt, req, `harvest ${tgt.label}`, 5);
      if (go) return go;
      if (Number(tgt.s.props.growth ?? 0) < 1) return { ok: false, message: `The grain in ${tgt.label} is not ripe yet (${Math.round(Number(tgt.s.props.growth ?? 0) * 100)}%).` };
      schedule(ctx, a, { type: "harvest", label: `harvesting ${tgt.label}`, endSim: ctx.now + 90 * 60, interruptible: true, target: `S${tgt.s.id}`, data: { structure: tgt.s.id } });
      return { ok: true, message: "You begin cutting the ripe grain." };
    }
    case "decorate": {
      if (tgt?.kind !== "structure") return { ok: false, message: "Decorate what? Use an S-number." };
      if (ctx.count(a.inventory, "pigment") < 1) return { ok: false, message: "You have nothing to mark it with." };
      const go = approach(ctx, a, tgt, req, `decorate ${tgt.label}`, 4);
      if (go) return go;
      schedule(ctx, a, { type: "decorate", label: `painting ${tgt.label}`, endSim: ctx.now + 40 * 60, interruptible: true, target: `S${tgt.s.id}`, data: { structure: tgt.s.id, text: (req.text ?? "markings").slice(0, 200) } });
      return { ok: true, message: "You begin to paint." };
    }
    case "write_diary": {
      const body = (req.text ?? "").trim();
      if (!body) return { ok: false, message: "You find nothing to write." };
      ctx.state.newDiary.push({ agentId: a.id, sim: ctx.now, title: req.title?.slice(0, 120) ?? null, body: body.slice(0, 4000) });
      schedule(ctx, a, { type: "write_diary", label: "writing privately", endSim: ctx.now + 600, interruptible: true });
      return { ok: true, message: "You write in your private diary." };
    }
    case "leave_note": {
      const body = (req.text ?? "").trim();
      if (!body) return { ok: false, message: "You have nothing to write." };
      const sid = tgt?.kind === "structure" ? tgt.s.id : null;
      ctx.state.newNotes.push({ authorId: a.id, sim: ctx.now, x: a.x, z: a.z, structureId: sid, body: body.slice(0, 1000) });
      ctx.state.notesNearby.push({ id: -1, authorId: a.id, sim: ctx.now, x: a.x, z: a.z, body });
      ctx.event({ type: "note", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} left a written note: "${body.slice(0, 120)}"`, significance: 2 });
      schedule(ctx, a, { type: "leave_note", label: "leaving a note", endSim: ctx.now + 300, interruptible: true });
      return { ok: true, message: "You leave a note where others may find it." };
    }
    case "message_creator": {
      const channel = (CREATOR_CHANNELS as readonly string[]).includes(req.channel ?? "") ? req.channel! : "message";
      const body = (req.text ?? "").trim();
      if (!body) return { ok: false, message: "You have nothing to say to the creator." };
      const { inv } = parseItems(req.items, req.item, req.qty);
      for (const [k, q] of Object.entries(inv)) if (ctx.count(a.inventory, k as ItemKind) < (q ?? 0)) return { ok: false, message: `You don't have ${q} ${ITEMS[k as ItemKind].label} to offer.` };
      for (const [k, q] of Object.entries(inv)) ctx.take(a.inventory, k as ItemKind, q ?? 0);
      const hasItems = Object.keys(inv).length > 0;
      ctx.state.newMessages.push({ sim: ctx.now, fromKind: "agent", fromId: a.id, toKind: "creator", toIds: [], channel: hasItems && channel === "message" ? "offering" : channel, body: body.slice(0, 4000), items: hasItems ? inv : null });
      const first = ctx.discover(`creator_contact:${a.id}`);
      ctx.event({ type: "creator_contact", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} sent the creator a ${channel.replace("_", " ")}${hasItems ? ` with an offering of ${ctx.describeInventory(inv)}` : ""}.`, significance: first ? 4 : 3, data: { channel } });
      ctx.memory(a, "creator", `I sent the creator a ${channel}: "${body.slice(0, 200)}"${hasItems ? ` and offered ${ctx.describeInventory(inv)}` : ""}.`, 6);
      schedule(ctx, a, { type: "message_creator", label: channel === "prayer" ? "praying" : channel === "offering" || hasItems ? "making an offering" : "addressing the creator", endSim: ctx.now + 300, interruptible: true });
      return { ok: true, message: hasItems ? "Your offering vanishes from your hands, taken beyond the world." : "Your words go out beyond the world. Whether they are heard, you cannot tell." };
    }
    case "name_self": {
      const name = (req.name ?? req.text ?? "").trim().replace(/[^\p{L}\p{M}' -]/gu, "").slice(0, 24);
      if (name.length < 2) return { ok: false, message: "That doesn't feel like a name." };
      const taken = ctx.state.agents.find((o) => o.id !== a.id && o.status !== "departed" && o.name?.toLowerCase() === name.toLowerCase());
      if (taken) return { ok: false, message: `Another being here already goes by "${name}". In this world each living being's name is their own, so choose a different one.` };
      const old = a.name;
      a.name = name;
      a.nameOrigin = "self";
      ctx.touchAgent(a);
      ctx.event({ type: "naming", actors: [a.id], x: a.x, z: a.z, summary: old ? `${old} took a new name: ${name}.` : `Inhabitant #${a.ordinal} chose a name: ${name}.`, significance: 4, data: { name, old } });
      ctx.memory(a, "identity", `I chose my name: ${name}.`, 8);
      return { ok: true, message: `From now on you are ${name}. Others will only know it if you tell them.` };
    }
    case "name_place": {
      const name = (req.name ?? "").trim().slice(0, 40);
      if (name.length < 2) return { ok: false, message: "What name?" };
      const x = tgt ? tgt.x : a.x;
      const z = tgt ? tgt.z : a.z;
      a.knowledge.places = a.knowledge.places.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
      a.knowledge.places.push({ name, x: Math.round(x), z: Math.round(z), note: req.text?.slice(0, 80) });
      ctx.touchAgent(a);
      ctx.event({ type: "place_named", actors: [a.id], x, z, summary: `${ctx.publicName(a)} named a place "${name}".`, significance: 3, data: { name } });
      ctx.memory(a, "place", `I named a place "${name}" at (${Math.round(x)}, ${Math.round(z)}).`, 5);
      return { ok: true, message: `You call this place "${name}".` };
    }
    case "propose_agreement": {
      const parties = resolveAgents(ctx, a, req.to);
      const text = (req.text ?? "").trim();
      if (!parties.length || !text) return { ok: false, message: "Propose what, and to whom?" };
      const near = parties.filter((p) => ctx.dist(p, a) < 25);
      if (!near.length) return { ok: false, message: "They are too far away to hear your proposal." };
      const id = Math.max(0, ...ctx.state.agreements.map((g) => g.id)) + 1;
      ctx.state.agreements.push({ id, proposer: a.id, parties: [a.id, ...near.map((p) => p.id)], accepted: [a.id], declined: [], text: text.slice(0, 600), status: "proposed", sim: ctx.now, groupId: null, isNew: true });
      for (const p of near) ctx.stimulus(p, { kind: "agreement", text: `${ctx.labelFor(p, a)} proposes an agreement (A${id}): "${text.slice(0, 300)}". You may accept or decline with respond_agreement.`, from: a.id, urgent: true });
      ctx.event({ type: "agreement_proposed", actors: [a.id, ...near.map((p) => p.id)], x: a.x, z: a.z, summary: `${ctx.publicName(a)} proposed an agreement: "${text.slice(0, 160)}"`, significance: 3, data: { agreement: id } });
      schedule(ctx, a, { type: "propose_agreement", label: "proposing an agreement", endSim: ctx.now + 120, interruptible: true });
      return { ok: true, message: `You propose it. (A${id})` };
    }
    case "respond_agreement": {
      const m = (req.target ?? "").match(/A\s*(\d+)/i);
      const ag = m ? ctx.state.agreements.find((g) => g.id === +m[1]) : null;
      if (!ag || !ag.parties.includes(a.id)) return { ok: false, message: "There is no such agreement offered to you." };
      if (ag.accepted.includes(a.id) || ag.declined.includes(a.id)) return { ok: false, message: "You have already answered." };
      (req.accept ? ag.accepted : ag.declined).push(a.id);
      if (ag.declined.length) ag.status = ag.accepted.length > 1 ? "active" : "rejected";
      if (ag.accepted.length === ag.parties.length) ag.status = "active";
      ctx.state.dirtyAgreements.add(ag.id);
      const proposer = ctx.agent(ag.proposer);
      if (proposer) ctx.stimulus(proposer, { kind: "agreement", text: `${ctx.labelFor(proposer, a)} ${req.accept ? "accepted" : "declined"} agreement A${ag.id}.`, from: a.id });
      if (ag.groupId && req.accept) {
        const g = ctx.state.groups.find((x) => x.id === ag.groupId);
        if (g && !g.members.includes(a.id)) {
          g.members.push(a.id);
          g.history.push({ sim: ctx.now, text: `${ctx.publicName(a)} joined.` });
          ctx.state.dirtyGroups.add(g.id);
        }
      }
      ctx.event({ type: req.accept ? "agreement_accepted" : "agreement_declined", actors: [a.id, ag.proposer], x: a.x, z: a.z, summary: `${ctx.publicName(a)} ${req.accept ? "accepted" : "declined"} the agreement "${ag.text.slice(0, 100)}"${ag.status === "active" ? " — it is now in force" : ""}.`, significance: ag.status === "active" ? 4 : 2, data: { agreement: ag.id } });
      ctx.memory(a, "agreement", `I ${req.accept ? "agreed to" : "declined"}: "${ag.text.slice(0, 200)}"`, 6, [], ag.parties);
      return { ok: true, message: req.accept ? "You agree." : "You decline." };
    }
    case "found_group": {
      const name = (req.name ?? "").trim().slice(0, 60);
      const purpose = (req.text ?? "").trim().slice(0, 400);
      if (!name) return { ok: false, message: "A group needs a name." };
      const id = Math.max(0, ...ctx.state.groups.map((g) => g.id)) + 1;
      ctx.state.groups.push({ id, name, purpose, foundedSim: ctx.now, founders: [a.id], members: [a.id], rules: [], history: [{ sim: ctx.now, text: `Founded by ${ctx.publicName(a)}.` }], resources: {}, isNew: true });
      const invited = resolveAgents(ctx, a, req.to).filter((p) => ctx.dist(p, a) < 25);
      if (invited.length) {
        const aid = Math.max(0, ...ctx.state.agreements.map((g) => g.id)) + 1;
        ctx.state.agreements.push({ id: aid, proposer: a.id, parties: [a.id, ...invited.map((p) => p.id)], accepted: [a.id], declined: [], text: `Join "${name}": ${purpose}`, status: "proposed", sim: ctx.now, groupId: id, isNew: true });
        for (const p of invited) ctx.stimulus(p, { kind: "agreement", text: `${ctx.labelFor(p, a)} invites you to join a group called "${name}" (${purpose}). Answer with respond_agreement A${aid}.`, from: a.id, urgent: true });
      }
      ctx.event({ type: "group_founded", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} founded a group: "${name}"${purpose ? ` — ${purpose.slice(0, 140)}` : ""}.`, significance: 5, data: { group: id } });
      return { ok: true, message: `You found "${name}".` };
    }
    case "join_group": {
      const g = ctx.state.groups.find((x) => x.name.toLowerCase() === (req.target ?? req.name ?? "").toLowerCase().trim());
      if (!g) return { ok: false, message: "You know of no such group." };
      if (!g.members.includes(a.id)) {
        g.members.push(a.id);
        g.history.push({ sim: ctx.now, text: `${ctx.publicName(a)} joined.` });
        ctx.state.dirtyGroups.add(g.id);
        ctx.event({ type: "group_joined", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} joined "${g.name}".`, significance: 3 });
      }
      return { ok: true, message: `You are part of "${g.name}".` };
    }
    default:
      return { ok: false, message: `"${type}" is not something you know how to do here.` };
  }
}

// ---------------------------------------------------------------------------
// Speech

function speak(ctx: Ctx, a: Agent, req: ActionRequest): ActionResult {
  const text = (req.text ?? "").trim().slice(0, 600);
  if (!text) return { ok: false, message: "You open your mouth but say nothing." };
  const toCreator = (req.to ?? []).some((t) => /creator/i.test(t));
  const addressed = resolveAgents(ctx, a, (req.to ?? []).filter((t) => !/creator/i.test(t)));
  const listeners = ctx.state.agents.filter((o) => o.id !== a.id && o.status === "awake" && ctx.dist(o, a) < 22);
  const cp = activePresence(ctx.world, ctx.realNow);
  const creatorHears = !!cp && ctx.dist(cp, a) < 22;
  if (toCreator && !creatorHears) {
    return { ok: false, message: cp ? "The creator is too far away to hear you speak; go closer, or send a message beyond the world (message_creator)." : "The creator is not here in the world to hear you. You can send a message beyond the world (message_creator)." };
  }
  a.speech = { text, sim: ctx.now, to: addressed.map((o) => o.id) };
  ctx.touchAgent(a);

  // Names spoken aloud become known to everyone who hears them.
  const present = [a, ...listeners];
  const learned: { who: Agent; name: string }[] = [];
  for (const p of present) {
    if (p.name && new RegExp(`\\b${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) learned.push({ who: p, name: p.name });
  }
  for (const l of listeners) {
    const r = ctx.rel(l.id, a.id);
    const firstTime = r.interactions === 0;
    r.interactions++;
    r.familiarity = Math.min(100, r.familiarity + 2);
    r.lastSim = ctx.now;
    for (const { who, name } of learned) {
      if (who.id === l.id) continue;
      const rr = ctx.rel(l.id, who.id);
      if (rr.knownName !== name) {
        rr.knownName = name;
        ctx.touchRel(rr);
      }
    }
    ctx.touchRel(r);
    const isAddressed = addressed.length === 0 || addressed.some((x) => x.id === l.id);
    ctx.stimulus(l, { kind: "speech", text: `${ctx.labelFor(l, a)} said${addressed.length ? ` to ${addressed.map((x) => (x.id === l.id ? "you" : ctx.shortLabel(l, x))).join(", ")}` : ""}: "${text}"`, from: a.id, urgent: isAddressed });
    ctx.memory(l, "conversation", `${ctx.shortLabel(l, a)} said${isAddressed && addressed.length ? " to me" : ""}: "${text.slice(0, 300)}"`, firstTime ? 6 : 4, [], [a.id]);
    // Place names spoken aloud are learned too.
    for (const p of a.knowledge.places) {
      if (text.toLowerCase().includes(p.name.toLowerCase()) && !l.knowledge.places.some((q) => q.name === p.name)) {
        l.knowledge.places.push({ ...p, note: `told by ${ctx.shortLabel(l, a)}` });
        ctx.touchAgent(l);
      }
    }
    if (firstTime) {
      const back = ctx.rel(a.id, l.id);
      if (back.interactions === 0)
        ctx.event({ type: "first_meeting", actors: [a.id, l.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} spoke to ${ctx.publicName(l)} for the first time.`, significance: 3 });
    }
  }
  for (const t of addressed) {
    const r = ctx.rel(a.id, t.id);
    r.interactions++;
    r.familiarity = Math.min(100, r.familiarity + 2);
    r.lastSim = ctx.now;
    ctx.touchRel(r);
  }
  const toWhom = [...(toCreator ? ["the creator"] : []), ...addressed.map((x) => ctx.shortLabel(a, x))];
  ctx.memory(a, toCreator ? "creator" : "conversation", `I said${toWhom.length ? ` to ${toWhom.join(", ")}` : ""}: "${text.slice(0, 300)}"${listeners.length || creatorHears ? "" : " (no one was near enough to hear)"}`, toCreator ? 6 : 3, [], listeners.map((l) => l.id));
  if (toCreator) {
    // Words spoken to the creator face to face reach the Sanctuary; nothing they did not address to the creator does.
    ctx.state.newMessages.push({ sim: ctx.now, fromKind: "agent", fromId: a.id, toKind: "creator", toIds: [], channel: "spoken", body: text, delivered: true });
  }
  ctx.state.newMessages.push({ sim: ctx.now, fromKind: "agent", fromId: a.id, toKind: "agent", toIds: listeners.map((l) => l.id), channel: "speech", body: text, delivered: true });
  ctx.event({ type: "speech", actors: [a.id, ...listeners.map((l) => l.id)], x: a.x, z: a.z, summary: `${ctx.publicName(a)}: "${text.slice(0, 200)}"`, significance: 1, data: { heardBy: listeners.length } });
  schedule(ctx, a, { type: "speak", label: "speaking", endSim: ctx.now + Math.min(120, 20 + text.length / 3), interruptible: true });
  // Give others time to answer before deciding again.
  a.nextDecisionSim = ctx.now + (listeners.length ? 8 * 60 : 60);
  if (toCreator) {
    ctx.event({ type: "creator_contact", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} spoke to the creator face to face: "${text.slice(0, 160)}"`, significance: 3, data: { channel: "spoken" } });
    return { ok: true, message: "You speak to the creator. They are near enough to hear you." };
  }
  return { ok: true, message: listeners.length ? `You speak. ${listeners.length === 1 ? "One being hears" : `${listeners.length} beings hear`} you.` : creatorHears ? "No other being is near, but the creator, standing close by, hears you." : "You speak, but no one is near enough to hear." };
}

// ---------------------------------------------------------------------------
// Construction

function build(ctx: Ctx, a: Agent, req: ActionRequest): ActionResult {
  const form = (req.form ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_") as StructureForm;
  const def = FORMS[form];
  if (!def) return { ok: false, message: `You don't know how to make a "${req.form}". Possible forms: ${Object.keys(FORMS).join(", ")}.` };
  const x = a.x + Math.sin(a.heading) * 1.8;
  const z = a.z + Math.cos(a.heading) * 1.8;
  if (ctx.terrain.isWater(x, z)) return { ok: false, message: "You can't build in the water." };
  if (ctx.terrain.slopeAt(x, z) > 0.55 && form !== "marker" && form !== "cairn") return { ok: false, message: "The ground here is too steep." };
  if (form === "field") {
    const b = ctx.terrain.biomeAt(x, z);
    if (!["grassland", "meadow"].includes(b)) return { ok: false, message: "This ground is no good for sowing: it needs open, soft earth." };
  }
  const crowd = ctx.state.structures.find((s) => ctx.dist(s, { x, z }) < (form === "field" ? 7 : 2.5));
  if (crowd) return { ok: false, message: `${crowd.name ?? `The ${crowd.form.replace("_", "-")}`} is in the way. Move a little first.` };
  const res = resolveMaterials(form, a.inventory);
  if (!res.ok) return { ok: false, message: `You try to begin a ${def.label}, but you can't: it would need ${res.lacking.join(", ")}.` };
  for (const [k, q] of Object.entries(res.use)) ctx.take(a.inventory, k as ItemKind, q ?? 0);
  const id = Math.max(0, ...ctx.state.structures.map((s) => s.id)) + 1;
  const s: Structure = {
    id,
    form,
    name: req.name?.slice(0, 60) ?? null,
    description: req.text?.slice(0, 300) ?? null,
    x: +x.toFixed(2),
    z: +z.toFixed(2),
    rot: +a.heading.toFixed(2),
    state: "building",
    progress: 0,
    materials: res.use,
    contents: {},
    builders: [a.id],
    owners: [a.id],
    shared: false,
    props: { work: def.workMinutes },
    createdSim: ctx.now,
    updatedSim: ctx.now,
  };
  ctx.state.structures.push(s);
  ctx.state.newStructures.push(s);
  ctx.event({ type: "construction_started", actors: [a.id], x, z, summary: `${ctx.publicName(a)} began making a ${def.label}${s.name ? ` called "${s.name}"` : ""}.`, significance: 2, data: { structure: id, form } });
  const mins = Math.min(120, def.workMinutes);
  schedule(ctx, a, { type: "build", label: `building a ${def.label}`, endSim: ctx.now + mins * 60, interruptible: true, target: `S${id}`, data: { structure: id } });
  return { ok: true, message: `You lay out the materials and start building a ${def.label} (S${id}). It needs about ${Math.round(def.workMinutes / 60 * 10) / 10} hours of work in all.` };
}

// ---------------------------------------------------------------------------
// Completion: real consequences.

export function positionNow(a: Agent, sim: number) {
  if (a.action?.path) return positionOnPath(a.action.path, sim);
  return { x: a.x, z: a.z, heading: a.heading, moving: false };
}

export function interruptAction(ctx: Ctx, a: Agent, why: string) {
  const act = a.action;
  if (!act) return;
  if (act.path) {
    const p = positionOnPath(act.path, ctx.now);
    a.x = p.x;
    a.z = p.z;
    a.heading = p.heading;
    const done = act.path.pts.filter((_, i) => act.path!.ts[i] <= ctx.now);
    if (done.length > 1) ctx.wearPath([...done, [p.x, p.z]] as [number, number][]);
  } else if (act.type === "build" && act.data?.structure) {
    // Partial labour still counts.
    const s = ctx.structure(Number(act.data.structure));
    if (s && s.state === "building") {
      s.progress += Math.max(0, (ctx.now - act.startSim) / 60);
      s.updatedSim = ctx.now;
      ctx.touchStructure(s);
    }
  }
  if (a.status === "asleep") a.status = "awake";
  a.action = null;
  a.nextDecisionSim = ctx.now;
  ctx.stimulus(a, { kind: "result", text: `You stopped ${act.label}: ${why}.` });
}

export function completeAction(ctx: Ctx, a: Agent): string | null {
  const act = a.action!;
  const end = act.endSim;
  let outcome: string | null = null;
  switch (act.type) {
    case "move_to":
    case "explore":
    case "follow": {
      const p = act.path!;
      const last = p.pts[p.pts.length - 1];
      a.heading = headingOf(p.pts[Math.max(0, p.pts.length - 2)], last);
      a.x = last[0];
      a.z = last[1];
      ctx.wearPath(p.pts);
      const cell = exploredCell(a.x, a.z);
      const fresh = !a.explored.includes(cell);
      if (fresh) a.explored.push(cell);
      outcome = act.then ? null : `You arrived${act.type === "explore" ? " after exploring" : ""} at (${Math.round(a.x)}, ${Math.round(a.z)})${fresh ? ", ground you had never walked before" : ""}.`;
      if (act.type === "explore" && fresh) ctx.memory(a, "exploration", `I explored new ground around (${Math.round(a.x)}, ${Math.round(a.z)}).`, 3);
      break;
    }
    case "gather": {
      const n = ctx.node(Number(act.data?.node));
      if (!n || n.qty < 1) {
        outcome = "There was nothing left to take.";
        break;
      }
      const def = NODES[n.kind];
      const tool = act.data?.tool as ItemKind | null;
      const needsTool = !!def.requiresTool;
      let yields = needsTool && !tool ? def.bareHandsYields ?? {} : def.yields;
      const chance = (def.successChance ?? 1) * (needsTool && !tool ? 0.6 : 1);
      if (ctx.rand() > chance) {
        outcome = `You tried for a long while at the ${def.label} but got nothing this time.`;
        ctx.memory(a, "experience", outcome, 2, [n.kind]);
        break;
      }
      const got: Inventory = {};
      for (const [k, q] of Object.entries(yields)) if ((q ?? 0) > 0) got[k as ItemKind] = q;
      if (!Object.keys(got).length) {
        outcome = needsTool && !tool ? `Your bare hands are not enough for the ${def.label}. Something with ${(def.requiresTool ?? []).join(" or ")} power might work.` : "You came away with nothing.";
        ctx.memory(a, "knowledge", outcome, 4, [n.kind]);
        break;
      }
      const room = ctx.capacity(a) - ctx.carried(a.inventory);
      for (const [k, q] of Object.entries(got)) {
        const w = ITEMS[k as ItemKind].weight;
        const fit = Math.max(0, Math.min(q ?? 0, Math.floor(room / Math.max(0.01, w))));
        if (fit > 0) ctx.add(a.inventory, k as ItemKind, fit);
        got[k as ItemKind] = fit;
      }
      n.qty = Math.max(0, n.qty - 1);
      ctx.touchNode(n);
      const desc = ctx.describeInventory(got);
      outcome = `You gathered ${desc} from the ${def.label}${needsTool && !tool ? " (with bare hands it was slow and meagre)" : tool ? ` using your ${ITEMS[tool].label}` : ""}.`;
      if (n.kind === "pine" || n.kind === "broadleaf") {
        if (n.qty < 1) ctx.event({ type: "tree_felled", actors: [a.id], x: n.x, z: n.z, summary: `${ctx.publicName(a)} cut down a ${def.label}.`, significance: 2 });
      }
      if (ctx.discover(`gather:${n.kind}:${tool ? "tool" : "hand"}`) && tool) ctx.event({ type: "discovery", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} first used a ${ITEMS[tool].label} to work the ${def.label}.`, significance: 4 });
      ctx.event({ type: "gather", actors: [a.id], x: n.x, z: n.z, summary: `${ctx.publicName(a)} gathered ${desc}.`, significance: 1, data: { node: n.id, got } });
      break;
    }
    case "drink": {
      if (act.data?.source === "pot") {
        if (ctx.take(a.inventory, "water_pot", 1)) ctx.add(a.inventory, "fired_pot", 1);
        a.needs.thirst = Math.max(0, a.needs.thirst - 35);
      } else a.needs.thirst = Math.max(0, a.needs.thirst - 60);
      outcome = `You drank. Thirst is now ${Math.round(a.needs.thirst)}.`;
      break;
    }
    case "eat": {
      const k = act.data?.item as ItemKind;
      const q = Number(act.data?.qty ?? 1);
      if (!ctx.take(a.inventory, k, q)) {
        outcome = "The food was gone.";
        break;
      }
      const def = ITEMS[k];
      a.needs.hunger = Math.max(0, a.needs.hunger - (def.food ?? 0) * q);
      if (def.water) a.needs.thirst = Math.max(0, a.needs.thirst - def.water * q);
      outcome = `You ate ${q} ${def.label}. Hunger is now ${Math.round(a.needs.hunger)}.`;
      if (def.raw && ctx.rand() < 0.15) {
        a.needs.health = Math.max(1, a.needs.health - 8);
        outcome += " Your stomach cramps afterwards; raw flesh sits badly.";
        ctx.memory(a, "knowledge", `Eating raw ${def.label} made me feel sick.`, 6, [k]);
      }
      if (k === "mushrooms" && ctx.rand() < 0.12) {
        a.needs.health = Math.max(1, a.needs.health - 15);
        outcome += " Soon after, you feel dizzy and ill. Not every mushroom is kind.";
        ctx.memory(a, "knowledge", "Some mushrooms made me sick and dizzy.", 7, [k]);
        ctx.event({ type: "illness", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} fell ill after eating mushrooms.`, significance: 2 });
      }
      if (k === "poultice") a.needs.health = Math.min(100, a.needs.health + 15);
      break;
    }
    case "rest":
      a.needs.fatigue = Math.max(0, a.needs.fatigue - ((end - act.startSim) / 3600) * 6);
      outcome = `You rested. Fatigue is now ${Math.round(a.needs.fatigue)}.`;
      break;
    case "sleep":
      a.status = "awake";
      outcome = `You woke. ${describeNeeds(a)}.`;
      break;
    case "wait":
      outcome = null;
      break;
    case "inspect": {
      const item = act.data?.item as ItemKind | undefined;
      if (item) {
        const d = ITEMS[item];
        outcome = `Looking closely at the ${d.label}: it is ${d.props.join(", ")}.${d.food ? " It seems edible." : ""}`;
        ctx.memory(a, "knowledge", outcome, 4, [item]);
        break;
      }
      const t = resolveTarget(ctx, a, act.target);
      if (t?.kind === "node") {
        const n = ctx.node(t.id)!;
        const d = NODES[n.kind];
        const yields = Object.keys(d.yields).map((k) => ITEMS[k as ItemKind].label);
        outcome = `You study the ${d.label}: ${d.description}.${yields.length ? ` It could give you ${yields.join(", ")}.` : ""}${d.requiresTool ? ` Getting much from it by hand looks hard; it would need something with ${d.requiresTool.join(" or ")} power.` : ""} There is ${n.qty < 1 ? "nothing left for now" : n.qty / n.maxQty < 0.3 ? "only a little left" : "plenty"}.`;
        ctx.memory(a, "knowledge", outcome, 4, [n.kind]);
      } else if (t?.kind === "structure") {
        const s = t.s;
        const deco = (s.props.decorations as { text: string }[] | undefined)?.map((d) => d.text).join("; ");
        const builders = s.builders.map((id) => { const o = ctx.agent(id); return o ? (o.id === a.id ? "you" : ctx.shortLabel(a, o)) : "someone"; });
        outcome = `${s.name ? `"${s.name}": ` : ""}a ${s.form.replace("_", "-")} made by ${builders.join(", ")}. ${s.description ?? ""}${deco ? ` It is painted with: ${deco}.` : ""}${Object.keys(s.contents).length ? ` It holds ${ctx.describeInventory(s.contents)}.` : ""}`.trim();
      } else if (t?.kind === "agent") {
        outcome = `You look carefully at ${t.label}. ${t.a.status === "asleep" ? "They are asleep." : `They seem to be ${t.a.action?.label ?? "standing still"}.`} They carry ${Object.keys(t.a.inventory).length ? "some things" : "nothing you can see"}.`;
      } else outcome = "There is nothing more to see.";
      break;
    }
    case "combine": {
      const method = act.data?.method as Method;
      const inv = act.data?.inv as Inventory;
      for (const [k, q] of Object.entries(inv)) if (ctx.count(a.inventory, k as ItemKind) < (q ?? 0)) {
        outcome = "Some of the materials were no longer in your hands.";
        break;
      }
      if (outcome) break;
      const recipe = findRecipe(method, inv);
      const names = Object.entries(inv).map(([k, q]) => `${q} ${ITEMS[k as ItemKind].label}`).join(" and ");
      if (!recipe) {
        outcome = `You tried to ${method} ${names}, but nothing useful came of it.`;
        ctx.memory(a, "experiment", outcome, 3, Object.keys(inv));
        ctx.event({ type: "experiment", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} experimented: tried to ${method} ${names}. Nothing came of it.`, significance: 1 });
        break;
      }
      if ((recipe.needsFire && !ctx.litFireNear(a, 5)) || (recipe.needsWater && !ctx.nearWater(a, 5))) {
        outcome = recipe.needsFire ? "The fire was gone before you could finish." : "You were too far from water.";
        break;
      }
      if (ctx.rand() > recipe.successChance) {
        // Failures sometimes waste a little material.
        const first = Object.keys(recipe.inputs)[0] as ItemKind;
        const wasted = ctx.rand() < 0.4 && !ITEMS[first].tool;
        if (wasted) ctx.take(a.inventory, first, 1);
        outcome = `You tried to ${method} ${names}, but ${recipe.failureNote}${wasted ? ` (one ${ITEMS[first].label} was ruined)` : ""}. Perhaps with another attempt...`;
        ctx.memory(a, "experiment", outcome, 4, Object.keys(inv));
        break;
      }
      for (const [k, q] of Object.entries(recipe.inputs)) ctx.take(a.inventory, k as ItemKind, q ?? 0);
      for (const [k, q] of Object.entries(recipe.outputs)) ctx.add(a.inventory, k as ItemKind, q ?? 0);
      const made = Object.entries(recipe.outputs).filter(([k]) => !(k in recipe.inputs)).map(([k, q]) => `${q} ${ITEMS[k as ItemKind].label}`).join(" and ") || ctx.describeInventory(recipe.outputs);
      outcome = `It worked: you made ${made}. ${recipe.insight}`;
      const key = `recipe:${recipe.method}:${Object.keys(recipe.inputs).sort().join("+")}`;
      const firstInWorld = ctx.discover(key);
      const firstForMe = !a.knowledge.insights.includes(recipe.insight);
      if (firstForMe) {
        a.knowledge.insights.push(recipe.insight);
        if (a.knowledge.insights.length > 30) a.knowledge.insights.shift();
      }
      ctx.memory(a, "discovery", `I learned: ${recipe.insight} (${method} ${names} → ${made})`, firstForMe ? 8 : 4, Object.keys(recipe.outputs));
      const named = act.data?.name ? ` and called it "${String(act.data.name).slice(0, 40)}"` : "";
      ctx.event({
        type: firstInWorld ? "discovery" : "craft",
        actors: [a.id],
        x: a.x,
        z: a.z,
        summary: firstInWorld ? `${ctx.publicName(a)} discovered something new: ${recipe.insight}${named}` : `${ctx.publicName(a)} made ${made}${named}.`,
        significance: firstInWorld ? 5 : 1,
        data: { method, inputs: recipe.inputs, outputs: recipe.outputs, name: act.data?.name ?? null },
      });
      break;
    }
    case "build": {
      const s = ctx.structure(Number(act.data?.structure));
      if (!s) break;
      const def = FORMS[s.form as StructureForm];
      const work = Number(s.props.work ?? def?.workMinutes ?? 60);
      s.progress += (end - act.startSim) / 60;
      if (!s.builders.includes(a.id)) {
        s.builders.push(a.id);
        if (!s.owners.includes(a.id)) s.owners.push(a.id);
        ctx.event({ type: "cooperation", actors: s.builders, x: s.x, z: s.z, summary: `${ctx.publicName(a)} joined the work on ${s.name ?? `a ${def?.label ?? s.form}`}.`, significance: 3 });
      }
      s.updatedSim = ctx.now;
      if (s.progress >= work && s.state === "building") {
        s.state = "complete";
        s.progress = work;
        if (s.form === "fire") {
          // The igniter (ember/torch) is consumed as part of the materials.
          s.props.lit = true;
          s.props.fuel = (Number(s.materials.branch ?? 0) * 45 + Number(s.materials.log ?? 0) * 180) * 60;
        }
        if (s.form === "field") s.props.growth = 0;
        const firstOfKind = ctx.discover(`form:${s.form}`);
        const names = s.builders.map((id) => { const o = ctx.agent(id); return o ? ctx.publicName(o) : "someone"; }).join(" and ");
        ctx.event({
          type: "construction_complete",
          actors: s.builders,
          x: s.x,
          z: s.z,
          summary: firstOfKind ? `The first ${def?.label ?? s.form} in the world was completed by ${names}${s.name ? `: "${s.name}"` : ""}.` : `${names} finished a ${def?.label ?? s.form}${s.name ? ` called "${s.name}"` : ""}.`,
          significance: firstOfKind ? 5 : 3,
          data: { structure: s.id, form: s.form },
        });
        for (const id of s.builders) {
          const o = ctx.agent(id);
          if (o) ctx.memory(o, "achievement", `${s.form === "fire" ? "We made fire" : `We finished a ${def?.label}`}${s.name ? ` ("${s.name}")` : ""} at (${Math.round(s.x)}, ${Math.round(s.z)}).`, firstOfKind ? 9 : 6);
        }
        outcome = s.form === "fire" ? "The fire catches and grows. Warmth and light spill out around you." : `The ${def?.label} is finished.`;
      } else outcome = `You worked on the ${def?.label ?? s.form}. It is about ${Math.round((s.progress / work) * 100)}% done.`;
      ctx.touchStructure(s);
      break;
    }
    case "harvest": {
      const s = ctx.structure(Number(act.data?.structure));
      if (!s || Number(s.props.growth ?? 0) < 1) {
        outcome = "There was nothing ripe to harvest.";
        break;
      }
      s.props.growth = 0;
      s.props.harvests = Number(s.props.harvests ?? 0) + 1;
      ctx.add(a.inventory, "wild_grain", 14);
      ctx.add(a.inventory, "grain_seeds", 6);
      ctx.touchStructure(s);
      const first = ctx.discover("harvest");
      ctx.event({ type: "harvest", actors: [a.id], x: s.x, z: s.z, summary: first ? `${ctx.publicName(a)} brought in the first harvest of sown grain.` : `${ctx.publicName(a)} harvested grain from ${s.name ?? "a field"}.`, significance: first ? 5 : 2 });
      outcome = "You harvested 14 grain heads and 6 seeds. The field will grow again.";
      ctx.memory(a, "achievement", "I harvested grain from a sown field. Seeds placed in soil grow into food.", first ? 9 : 4);
      break;
    }
    case "decorate": {
      const s = ctx.structure(Number(act.data?.structure));
      if (!s || !ctx.take(a.inventory, "pigment", 1)) {
        outcome = "You couldn't finish the painting.";
        break;
      }
      const decos = ((s.props.decorations as { by: string; text: string; sim: number }[]) ??= []);
      decos.push({ by: a.id, text: String(act.data?.text ?? "markings"), sim: ctx.now });
      s.props.decorations = decos;
      ctx.touchStructure(s);
      const first = ctx.discover("art:decorate");
      ctx.event({ type: "art", actors: [a.id], x: s.x, z: s.z, summary: `${ctx.publicName(a)} painted ${s.name ?? `the ${s.form.replace("_", "-")}`}: ${String(act.data?.text ?? "").slice(0, 140)}`, significance: first ? 5 : 3 });
      outcome = "You finish painting. The marks will remain.";
      break;
    }
    default:
      outcome = null;
  }
  // Routine experiences become ordinary memories; notable ones were stored above with more weight.
  if (outcome && ["move_to", "explore", "follow", "gather", "drink", "eat", "rest", "sleep", "build", "inspect"].includes(act.type)) {
    const already = ctx.state.newMemories.some((m) => m.agentId === a.id && m.sim === ctx.now && m.content === outcome);
    if (!already) ctx.memory(a, "experience", outcome, act.type === "inspect" || act.type === "build" ? 4 : 2);
  }
  ctx.touchAgent(a);
  const then = act.then;
  a.action = null;
  if (then) {
    const req = then.data?.request as ActionRequest | undefined;
    if (req) {
      const r = startAction(ctx, a, req, true);
      if (!r.ok) {
        ctx.stimulus(a, { kind: "result", text: `On arriving: ${r.message}` });
        a.nextDecisionSim = ctx.now;
      }
      return null;
    }
  }
  if (outcome) ctx.stimulus(a, { kind: "result", text: outcome });
  if (a.nextDecisionSim < ctx.now) a.nextDecisionSim = ctx.now;
  return outcome;
}
