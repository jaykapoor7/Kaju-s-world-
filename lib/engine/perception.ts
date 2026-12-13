// Perception: what an inhabitant can actually see from where they stand.
// It also records what they learn about the land (resource locations,
// explored ground) into their own knowledge, never shared automatically.

import { ITEMS, NODES, type ItemKind, type NodeKind } from "../shared/rules";
import { describeDirection, REGION_SIZE } from "../shared/terrain";
import { activePresence, formatSimTime, isDark, partOfDay, type Agent } from "../shared/types";
import type { Ctx } from "./context";

const qtyWord = (q: number, max: number) => {
  if (max <= 0) return "";
  const f = q / max;
  if (q < 1) return "(none left)";
  if (f < 0.25) return "(a little left)";
  if (f < 0.7) return "(some)";
  return "(plenty)";
};

export function sightRadius(ctx: Ctx, a: Agent) {
  const dark = isDark(ctx.now);
  let r = dark ? 16 : 55;
  if (ctx.world.weather.kind === "fog") r = Math.min(r, 22);
  if (ctx.world.weather.kind === "storm") r = Math.min(r, 30);
  if (dark && (ctx.litFireNear(a, 20) || ctx.count(a.inventory, "torch") > 0)) r = 26;
  return r;
}

const EXPLORE_CELL = 32;
export function exploredCell(x: number, z: number) {
  return Math.floor(z / EXPLORE_CELL) * (REGION_SIZE / EXPLORE_CELL) + Math.floor(x / EXPLORE_CELL);
}

export function terrainWords(ctx: Ctx, x: number, z: number) {
  const b = ctx.terrain.biomeAt(x, z);
  const map: Record<string, string> = {
    lake: "standing in the shallows of the lake",
    river: "standing in the river",
    shore: "on the sandy shore",
    meadow: "in a flowering meadow",
    grassland: "on open grassland",
    forest: "among trees",
    foothills: "on rolling foothills",
    rock: "on bare rocky ground",
    alpine: "high on a windswept mountainside",
    snow: "in snow high on the mountain",
  };
  return map[b] ?? b;
}

// Returns the observation text and updates the agent's knowledge.
export function perceive(ctx: Ctx, a: Agent): string {
  const r = sightRadius(ctx, a);
  const lines: string[] = [];
  const h = ctx.terrain.heightAt(a.x, a.z);
  const w = ctx.world.weather;
  lines.push(`Time: ${formatSimTime(ctx.now)} (${partOfDay(ctx.now)}). Weather: ${w.kind}, ${Math.round(w.temp)}°C${w.wind > 0.65 ? ", strong wind" : ""}.`);
  lines.push(`You are at (${Math.round(a.x)}, ${Math.round(a.z)}), elevation ${Math.round(h)} m, ${terrainWords(ctx, a.x, a.z)}. You can see about ${r} m.`);

  // Explored ground.
  const cell = exploredCell(a.x, a.z);
  if (!a.explored.includes(cell)) {
    a.explored.push(cell);
    ctx.touchAgent(a);
  }

  // Landscape at a distance: water and high ground are visible further.
  const far: string[] = [];
  if (!ctx.nearWater(a, 6)) {
    const wpos = ctx.nearestWater(a, isDark(ctx.now) ? 30 : 160);
    if (wpos) far.push(`water ${ctx.where(a, wpos)}`);
  } else far.push("water is within reach");
  if (!isDark(ctx.now)) {
    const peaks: string[] = [];
    for (const [dx, dz, dir] of [[0, -1, "north"], [1, 0, "east"], [0, 1, "south"], [-1, 0, "west"]] as const) {
      const hh = ctx.terrain.heightAt(a.x + dx * 150, a.z + dz * 150);
      if (hh > h + 25) peaks.push(dir);
    }
    if (peaks.length) far.push(`mountains rise to the ${peaks.join(" and ")}`);
    const edge = [a.x < 40 && "west", a.x > REGION_SIZE - 40 && "east", a.z < 40 && "north", a.z > REGION_SIZE - 40 && "south"].filter(Boolean);
    if (edge.length) far.push(`to the ${edge.join(" and ")} the land fades into an impassable haze: the edge of the world that exists so far`);
  }
  if (far.length) lines.push(`In the distance: ${far.join("; ")}.`);

  // Shelter / fire here.
  const sh = ctx.shelterAt(a);
  if (sh) lines.push(`You are sheltered by ${sh.label}.`);

  // Natural resources nearby, grouped by kind.
  const seen = ctx.state.nodes.filter((n) => Math.abs(n.x - a.x) < r && Math.abs(n.z - a.z) < r && ctx.dist(n, a) < r);
  const byKind = new Map<NodeKind, typeof seen>();
  for (const n of seen) {
    const arr = byKind.get(n.kind) ?? [];
    arr.push(n);
    byKind.set(n.kind, arr);
  }
  const res: string[] = [];
  const know = a.knowledge.resources;
  for (const [kind, arr] of byKind) {
    arr.sort((p, q) => ctx.dist(p, a) - ctx.dist(q, a));
    const def = NODES[kind];
    const show = kind === "pine" || kind === "broadleaf" ? 2 : 3;
    const items = arr.slice(0, show).map((n) => `N${n.id} ${ctx.where(a, n)} ${qtyWord(n.qty, n.maxQty)}`.trim());
    res.push(`- ${def.label}${arr.length > show ? ` (${arr.length} in view)` : ""}: ${items.join("; ")}`);
    // Remember locations (up to 6 per kind).
    const list = (know[kind] ??= []);
    for (const n of arr.slice(0, 3)) {
      if (!list.some((k) => k.id === n.id)) {
        list.push({ id: n.id, x: Math.round(n.x), z: Math.round(n.z) });
        if (list.length > 6) list.shift();
        ctx.touchAgent(a);
      }
    }
  }
  if (res.length) lines.push(`Natural things in view:\n${res.join("\n")}`);
  else lines.push("No notable natural resources in view.");

  // Structures.
  const structs = ctx.state.structures.filter((s) => ctx.dist(s, a) < r);
  if (structs.length) {
    lines.push(
      "Made things in view:\n" +
        structs
          .map((s) => {
            const builders = s.builders.map((id) => (id === a.id ? "you" : (() => { const o = ctx.agent(id); return o ? ctx.shortLabel(a, o) : "someone"; })())).join(", ");
            let st = s.state === "building" ? `unfinished (${Math.round((s.progress / Math.max(1, Number(s.props.work ?? 1))) * 100)}% done)` : s.state;
            if (s.form === "fire") st = s.props.lit ? `burning (fuel for ~${Math.round(Number(s.props.fuel ?? 0) / 60)} h)` : "cold ashes";
            if (s.form === "field") st = `sown grain, ${Math.round(Number(s.props.growth ?? 0) * 100)}% ripe`;
            const contents = Object.keys(s.contents).length ? `; holds ${ctx.describeInventory(s.contents)}` : "";
            const label = s.form === "mystery" ? `a strange object placed by the creator: ${s.description ?? ""}` : `${s.name ? `"${s.name}", a ` : ""}${s.form.replace("_", "-")}`;
            return `- S${s.id} ${label} ${ctx.where(a, s)}, ${st}${builders ? `, made by ${builders}` : ""}${contents}`;
          })
          .join("\n"),
    );
  }

  // Notes left in the world.
  const notes = ctx.state.notesNearby.filter((n) => ctx.dist(n, a) < 8);
  for (const n of notes) {
    const author = n.authorId ? ctx.agent(n.authorId) : null;
    lines.push(`A note here${author ? ` left by ${author.id === a.id ? "you" : ctx.shortLabel(a, author)}` : ""} reads: "${n.body.slice(0, 240)}"`);
  }

  // The creator, when walking in the world in visible form.
  const cp = activePresence(ctx.world, ctx.realNow);
  if (cp && ctx.dist(cp, a) < Math.max(r, 30)) {
    const near = ctx.dist(cp, a) < 22;
    lines.push(`The creator is here in the world in a visible form, a tall figure of soft golden light, ${ctx.where(a, cp)}. ${near ? 'They are close enough to speak with face to face (speak with "to": ["creator"]).' : 'They are too far away to speak with; you could approach (move_to "creator").'}`);
  }

  // Other beings.
  const others = ctx.state.agents.filter((o) => o.id !== a.id && o.status !== "departed" && ctx.dist(o, a) < r);
  if (others.length) {
    lines.push(
      "Others in view:\n" +
        others
          .map((o) => {
            const rel = ctx.state.relationships.get(`${a.id}|${o.id}`);
            const doing = o.status === "asleep" ? "asleep" : o.status === "collapsed" ? "lying collapsed" : o.action?.label ?? "standing still";
            const said = o.speech && ctx.now - o.speech.sim < 900 ? `, just said: "${o.speech.text.slice(0, 160)}"` : "";
            const fam = rel && rel.interactions > 0 ? ` [you have interacted ${rel.interactions} time${rel.interactions === 1 ? "" : "s"}${rel.feeling ? `; you feel: ${rel.feeling}` : ""}]` : " [a stranger to you]";
            return `- ${ctx.labelFor(a, o)} ${ctx.where(a, o)}, ${doing}${said}${fam}`;
          })
          .join("\n"),
    );
  } else lines.push("No one else is in view.");

  return lines.join("\n");
}

export function describeKnownPlaces(ctx: Ctx, a: Agent): string {
  const parts: string[] = [];
  for (const p of a.knowledge.places.slice(-8)) parts.push(`"${p.name}" ${ctx.where(a, p)}${p.note ? ` (${p.note})` : ""}`);
  const resParts: string[] = [];
  for (const [kind, list] of Object.entries(a.knowledge.resources)) {
    if (!list?.length || kind === "pine" || kind === "broadleaf") continue;
    const nearest = [...list].sort((p, q) => ctx.dist(p, a) - ctx.dist(q, a))[0];
    if (ctx.dist(nearest, a) < 50) continue; // already in view
    resParts.push(`${NODES[kind as NodeKind]?.label ?? kind} (N${nearest.id}) ${ctx.where(a, nearest)}`);
  }
  const out: string[] = [];
  if (parts.length) out.push(`Places you have named or been told of: ${parts.join("; ")}.`);
  if (resParts.length) out.push(`Things you remember seeing elsewhere: ${resParts.join("; ")}.`);
  out.push(`You have explored ${a.explored.length} of 256 patches of this land.`);
  return out.join("\n");
}

export function describeItems(ctx: Ctx, a: Agent) {
  const inv = a.inventory;
  const keys = Object.keys(inv) as ItemKind[];
  if (!keys.length) return "You carry nothing.";
  return `You carry: ${keys.map((k) => `${inv[k]} ${ITEMS[k]?.label ?? k}`).join(", ")} (${ctx.carried(inv).toFixed(1)} of ${ctx.capacity(a)} kg you can carry).`;
}

export { describeDirection };
