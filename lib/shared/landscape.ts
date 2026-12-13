// Places natural resources where they would plausibly occur: reeds at the
// shore, flint in river gravels, deadfall under forest canopy, wild grasses on
// the open valley floor, caves at the foot of the western cliffs.

import { mulberry32, range } from "./rng";
import { NODES, type NodeKind } from "./rules";
import { REGION_SIZE, WATER_LEVEL, type Terrain } from "./terrain";

export interface NodeSeed {
  kind: NodeKind;
  x: number;
  z: number;
  qty: number;
  scale: number;
  rot: number;
}

export function generateNodes(terrain: Terrain, seed: number): NodeSeed[] {
  const r = mulberry32(seed ^ 0x51ed270b);
  const S = REGION_SIZE;
  const out: NodeSeed[] = [];
  const taken: { x: number; z: number; rad: number }[] = [];
  const free = (x: number, z: number, rad: number) => taken.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > (t.rad + rad) ** 2);
  const push = (kind: NodeKind, x: number, z: number, rad: number, scale = 1) => {
    taken.push({ x, z, rad });
    out.push({ kind, x: +x.toFixed(2), z: +z.toFixed(2), qty: NODES[kind].maxQty, scale: +scale.toFixed(2), rot: +range(r, 0, Math.PI * 2).toFixed(2) });
  };
  const tryPlace = (kind: NodeKind, count: number, rad: number, accept: (x: number, z: number) => number, tries = 40000, margin = 6) => {
    let placed = 0;
    for (let i = 0; i < tries && placed < count; i++) {
      const x = range(r, margin, S - margin);
      const z = range(r, margin, S - margin);
      const p = accept(x, z);
      if (p <= 0 || r() > p) continue;
      if (!free(x, z, rad)) continue;
      push(kind, x, z, rad, range(r, 0.8, 1.25));
      placed++;
    }
  };
  const B = (x: number, z: number) => terrain.biomeAt(x, z);
  const H = (x: number, z: number) => terrain.heightAt(x, z);
  const M = (x: number, z: number) => terrain.moistureAt(x, z);
  const SL = (x: number, z: number) => terrain.slopeAt(x, z);
  const riverD = (x: number, z: number) => terrain.riverDistance(x, z).d;
  const lakeD = (x: number, z: number) => Math.hypot(x - terrain.lake.x, z - terrain.lake.z) - terrain.lake.r;

  // Caves: at the foot of steep western and northern rock, reachable from the valley.
  let caves = 0;
  for (let i = 0; i < 30000 && caves < 3; i++) {
    const x = range(r, 30, S * 0.42);
    const z = range(r, 30, S * 0.85);
    const h = H(x, z);
    const b = B(x, z);
    if (b === "lake" || b === "river") continue;
    if (h < 10 || h > 30) continue;
    // Must have steep rising ground just to the west or north (a cliff face).
    const rise = Math.max(H(x - 14, z) - h, H(x, z - 14) - h);
    if (rise < 9 || SL(x, z) > 0.8) continue;
    if (!free(x, z, 60)) continue;
    push("cave", x, z, 60, 1);
    caves++;
  }
  // Springs.
  tryPlace("spring", 2, 50, (x, z) => (H(x, z) > 8 && H(x, z) < 30 && riverD(x, z) > 60 && SL(x, z) < 0.4 ? 1 : 0));

  tryPlace("flint_nodules", 9, 6, (x, z) => (riverD(x, z) > 3 && riverD(x, z) < 14 && !terrain.isWater(x, z) && H(x, z) > 4 ? 0.5 : ["foothills", "rock"].includes(B(x, z)) && H(x, z) < 34 ? 0.08 : 0));
  tryPlace("clay_bank", 5, 10, (x, z) => (lakeD(x, z) > 0 && lakeD(x, z) < 14 && !terrain.isWater(x, z) ? 0.6 : riverD(x, z) > 3 && riverD(x, z) < 8 && !terrain.isWater(x, z) && H(x, z) < 8 ? 0.3 : 0));
  tryPlace("ochre_vein", 3, 8, (x, z) => (["foothills", "rock"].includes(B(x, z)) && H(x, z) < 36 ? 0.5 : 0));
  tryPlace("copper_outcrop", 2, 8, (x, z) => (["rock", "alpine"].includes(B(x, z)) && H(x, z) > 30 && H(x, z) < 55 ? 0.6 : 0));
  tryPlace("fish_shoal", 6, 10, (x, z) => (B(x, z) === "lake" && H(x, z) < WATER_LEVEL - 1 ? 0.7 : 0));
  tryPlace("fish_shoal", 4, 10, (x, z) => (B(x, z) === "river" && riverD(x, z) < 2 && terrain.riverDistance(x, z).p.t > 0.35 ? 0.7 : 0));
  tryPlace("rabbit_warren", 6, 8, (x, z) => (["grassland", "meadow"].includes(B(x, z)) && SL(x, z) < 0.35 ? 0.5 : 0));
  tryPlace("deer_herd", 3, 10, (x, z) => (["meadow", "foothills", "forest"].includes(B(x, z)) && SL(x, z) < 0.5 ? 0.5 : 0));

  // Trees.
  tryPlace("pine", 520, 3.2, (x, z) => {
    const b = B(x, z);
    const h = H(x, z);
    if (b === "lake" || b === "river" || b === "shore" || b === "snow") return 0;
    if (SL(x, z) > 1.1) return 0;
    if (b === "forest") return h > 14 ? 0.9 : 0.35;
    if (b === "foothills") return 0.35;
    if (b === "alpine" || b === "rock") return h < 60 ? 0.12 : 0;
    return 0.015;
  }, 200000);
  tryPlace("broadleaf", 380, 3.6, (x, z) => {
    const b = B(x, z);
    const h = H(x, z);
    if (b === "forest") return h < 22 ? 0.85 : 0.2;
    if (b === "meadow") return 0.05;
    if (b === "grassland") return 0.02;
    return 0;
  }, 200000);
  tryPlace("fruit_tree", 18, 4, (x, z) => (["meadow", "forest"].includes(B(x, z)) && H(x, z) < 20 ? 0.5 : 0));
  tryPlace("nut_tree", 16, 4.5, (x, z) => (["forest", "meadow"].includes(B(x, z)) && H(x, z) < 26 ? 0.4 : 0));

  // Ground-level life.
  const clusters = (kind: NodeKind, clustersN: number, per: number, spread: number, rad: number, accept: (x: number, z: number) => boolean) => {
    let c = 0;
    for (let i = 0; i < 20000 && c < clustersN; i++) {
      const cx = range(r, 10, S - 10);
      const cz = range(r, 10, S - 10);
      if (!accept(cx, cz)) continue;
      c++;
      let left = per;
      for (let k = 0; k < per * 6; k++) {
        const x = cx + range(r, -spread, spread);
        const z = cz + range(r, -spread, spread);
        if (x < 4 || z < 4 || x > S - 4 || z > S - 4) continue;
        if (!accept(x, z) || !free(x, z, rad)) continue;
        push(kind, x, z, rad, range(r, 0.8, 1.2));
        if (--left <= 0) break;
      }
    }
  };
  clusters("berry_bush", 14, 5, 14, 2.2, (x, z) => ["meadow", "grassland", "forest"].includes(B(x, z)) && H(x, z) < 24 && SL(x, z) < 0.5);
  clusters("mushroom_patch", 12, 3, 12, 2, (x, z) => B(x, z) === "forest" && M(x, z) > 0.6);
  clusters("herb_patch", 10, 3, 12, 2, (x, z) => ["meadow", "forest", "foothills"].includes(B(x, z)));
  clusters("reed_bed", 14, 4, 10, 2.5, (x, z) => {
    const b = B(x, z);
    const h = H(x, z);
    return (b === "shore" || (b === "lake" && h > WATER_LEVEL - 0.7) || (b === "river" && riverD(x, z) > 1.5)) && (lakeD(x, z) < 25 || riverD(x, z) < 6);
  });
  clusters("fiber_plants", 12, 4, 14, 2.2, (x, z) => ["meadow", "grassland"].includes(B(x, z)) && M(x, z) > 0.45);
  clusters("wild_grain", 12, 5, 16, 2.6, (x, z) => B(x, z) === "grassland" && SL(x, z) < 0.25 && H(x, z) < 18);
  tryPlace("deadfall", 70, 3, (x, z) => (B(x, z) === "forest" ? 0.6 : B(x, z) === "foothills" ? 0.15 : 0));
  tryPlace("loose_stones", 60, 3, (x, z) => {
    const b = B(x, z);
    if (b === "rock" || b === "foothills") return 0.5;
    if (riverD(x, z) < 12 && riverD(x, z) > 3 && b !== "river") return 0.6;
    if (b === "grassland") return 0.03;
    return 0;
  });
  return out;
}
