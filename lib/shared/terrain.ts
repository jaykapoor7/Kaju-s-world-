// Seeded procedural terrain for a world region.
//
// The region is a square of REGION_SIZE metres. x grows east, z grows south.
// The geography is built to be coherent rather than random: a mountain spring
// in the north-west feeds a winding river that runs down a broad fertile valley
// into a lake in the south-east, and flows on beyond the known land. Ranges
// rise to the west and north; softer hills lie to the east.
//
// The same function runs on the server (authoritative physics: walkability,
// water, slopes) and in the browser (rendering), so both see the same land.

import { createNoise2D } from "simplex-noise";
import { mulberry32 } from "./rng";

export const REGION_SIZE = 512; // metres
export const GRID = 257; // vertices per side
export const CELL = REGION_SIZE / (GRID - 1); // 2 m
export const WATER_LEVEL = 2.2; // lake surface height

export type Biome =
  | "lake"
  | "river"
  | "shore"
  | "meadow"
  | "grassland"
  | "forest"
  | "foothills"
  | "rock"
  | "alpine"
  | "snow";

export interface RiverPoint {
  x: number;
  z: number;
  t: number; // 0 at the spring, 1 at the lake, >1 below the lake
  bed: number; // riverbed height
  width: number;
}

export interface TerrainEdit {
  x: number;
  z: number;
  radius: number;
  amount: number; // metres added (negative to dig)
}

export interface Terrain {
  seed: number;
  heights: Float32Array; // GRID*GRID
  moisture: Float32Array; // GRID*GRID, 0..1
  river: RiverPoint[];
  lake: { x: number; z: number; r: number };
  heightAt(x: number, z: number): number;
  moistureAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  isDeepWater(x: number, z: number): boolean;
  waterSurfaceAt(x: number, z: number): number | null;
  biomeAt(x: number, z: number): Biome;
  riverDistance(x: number, z: number): { d: number; p: RiverPoint };
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function buildRiver(seed: number) {
  const r = mulberry32(seed ^ 0x9e3779b9);
  const S = REGION_SIZE;
  const lake = { x: S * (0.66 + (r() - 0.5) * 0.04), z: S * (0.72 + (r() - 0.5) * 0.04), r: S * 0.1 };
  // Control points: spring (north-west mountains) -> valley meanders -> lake -> outflow to the south-east edge.
  const ctrl: [number, number][] = [
    [S * 0.26, S * -0.02],
    [S * 0.3, S * 0.06],
    [S * (0.36 + (r() - 0.5) * 0.06), S * 0.18],
    [S * (0.28 + (r() - 0.5) * 0.08), S * 0.32],
    [S * (0.42 + (r() - 0.5) * 0.08), S * 0.44],
    [S * (0.5 + (r() - 0.5) * 0.06), S * 0.56],
    [S * (0.58 + (r() - 0.5) * 0.04), S * 0.64],
    [lake.x, lake.z],
  ];
  const outflow: [number, number][] = [
    [lake.x, lake.z],
    [lake.x + S * 0.1, lake.z + S * 0.08],
    [S * 0.86, S * 0.9],
    [S * 0.92, S * 1.04],
    [S * 0.95, S * 1.1],
  ];
  const sample = (pts: [number, number][], steps: number) => {
    const out: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        out.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  };
  const upper = sample(ctrl, 14);
  const lower = sample(outflow, 10).slice(1);
  const pts: RiverPoint[] = [];
  // Arc length parameterisation for the upper river.
  let len = 0;
  const lens = [0];
  for (let i = 1; i < upper.length; i++) {
    len += Math.hypot(upper[i][0] - upper[i - 1][0], upper[i][1] - upper[i - 1][1]);
    lens.push(len);
  }
  upper.forEach(([x, z], i) => {
    const t = lens[i] / len;
    // The spring sits high in the mountains; the bed falls quickly at first, then gently through the valley.
    const bed = WATER_LEVEL - 0.8 + 30 * Math.pow(1 - t, 2.6);
    pts.push({ x, z, t, bed, width: 2.5 + 4.5 * t });
  });
  let l2 = 0;
  lower.forEach(([x, z], i) => {
    if (i > 0) l2 += Math.hypot(x - lower[i - 1][0], z - lower[i - 1][1]);
    const t = 1 + l2 / len;
    pts.push({ x, z, t, bed: WATER_LEVEL - 0.9 - (t - 1) * 2.5, width: 6.5 });
  });
  return { river: pts, lake };
}

export function createTerrain(seed: number, edits: TerrainEdit[] = []): Terrain {
  const rand = mulberry32(seed);
  const n1 = createNoise2D(rand);
  const n2 = createNoise2D(rand);
  const n3 = createNoise2D(rand);
  const n4 = createNoise2D(rand);
  const S = REGION_SIZE;
  const { river, lake } = buildRiver(seed);

  const fbm = (nz: (x: number, y: number) => number, x: number, z: number, oct: number, freq: number) => {
    let a = 1,
      f = freq,
      sum = 0,
      norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += a * nz(x * f, z * f);
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  };
  const ridged = (x: number, z: number) => {
    let a = 1,
      f = 1 / 140,
      sum = 0,
      norm = 0;
    for (let i = 0; i < 5; i++) {
      const v = 1 - Math.abs(n2(x * f, z * f));
      sum += a * v * v;
      norm += a;
      a *= 0.5;
      f *= 2.1;
    }
    return sum / norm;
  };

  const riverDistance = (x: number, z: number) => {
    let best = Infinity;
    let bp = river[0];
    for (let i = 0; i < river.length - 1; i++) {
      const a = river[i];
      const b = river[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      let t = ((x - a.x) * dx + (z - a.z) * dz) / l2;
      t = Math.max(0, Math.min(1, t));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d < best) {
        best = d;
        bp = { x: px, z: pz, t: a.t + (b.t - a.t) * t, bed: a.bed + (b.bed - a.bed) * t, width: a.width + (b.width - a.width) * t };
      }
    }
    return { d: Math.sqrt(best), p: bp };
  };

  // Continuous (soft-min weighted) riverbed height, free of seams where two reaches are equidistant.
  const softBed = (x: number, z: number, dmin: number) => {
    let ws = 0,
      bs = 0;
    for (let i = 0; i < river.length; i += 2) {
      const q = river[i];
      const d = Math.hypot(x - q.x, z - q.z);
      const w = Math.exp(-(d - dmin) / 18);
      ws += w;
      bs += w * q.bed;
    }
    return bs / ws;
  };

  const rawHeight = (x: number, z: number) => {
    // Domain warp for organic forms.
    const wx = x + 28 * n3(x / 260, z / 260);
    const wz = z + 28 * n3(x / 260 + 40, z / 260 + 40);
    const u = wx / S;
    const v = wz / S;
    const { d, p } = riverDistance(x, z);

    // Mountain field: high to the west and north, soft hills east and south.
    const west = smooth(0.32, 0.0, u);
    const north = smooth(0.26, 0.0, v);
    const east = smooth(0.7, 1.0, u) * 0.45;
    const south = smooth(0.85, 1.05, v) * 0.25;
    const mountainMask = Math.min(1, Math.max(west, north * 0.9, east, south));
    const mountains = mountainMask * (28 + 40 * ridged(wx, wz)) * (0.75 + 0.25 * mountainMask);

    // Gentle rolling valley floor.
    const rolling = 2.2 * fbm(n1, wx, wz, 4, 1 / 90) + 1.2 * fbm(n4, wx, wz, 3, 1 / 30);

    // The valley widens around the river; land rises away from it.
    const valleyRise = smooth(6, 120, d) * 9 + smooth(80, 260, d) * 10;
    // Near the river the land follows the riverbed; far away it follows a smooth regional slope,
    // so distant river reaches never create seams.
    const regional = WATER_LEVEL + 2 + 14 * smooth(0.8, 0.0, v);
    const bedSoft = d < 12 ? p.bed : p.bed + (softBed(x, z, d) - p.bed) * smooth(12, 40, d);
    const near = Math.max(bedSoft + 1.4, WATER_LEVEL + 0.6);
    const base = near + (regional - near) * smooth(14, 110, d) + valleyRise + rolling;
    const mountainWeight = smooth(22, 140, d);
    let h = base + mountains * mountainWeight;

    // River channel: carve to the bed with soft banks.
    const half = p.width * 0.5;
    const carve = 1 - smooth(half, half + 7, d);
    if (carve > 0) h = h * (1 - carve) + (p.bed - 0.3 * carve) * carve;

    // Lake basin with an irregular shoreline.
    const ld = Math.hypot(x - lake.x, z - lake.z) / (lake.r * (1 + 0.26 * n4(x / 60, z / 60) + 0.1 * n4(x / 21 + 40, z / 21)));
    if (ld < 1.6) {
      const shore = smooth(0.82, 1.45, ld);
      const depth = WATER_LEVEL - 4.5 * (1 - Math.min(1, ld) ** 2) - 0.2;
      h = Math.min(h, depth * (1 - shore) + h * shore);
    }
    return h;
  };

  const heights = new Float32Array(GRID * GRID);
  const moisture = new Float32Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = i * CELL;
      const z = j * CELL;
      let h = rawHeight(x, z);
      for (const e of edits) {
        const dd = Math.hypot(x - e.x, z - e.z);
        if (dd < e.radius) h += e.amount * (0.5 + 0.5 * Math.cos((Math.PI * dd) / e.radius));
      }
      heights[j * GRID + i] = h;
      const { d } = riverDistance(x, z);
      const ld = Math.hypot(x - lake.x, z - lake.z) / lake.r;
      const wet = Math.max(1 - smooth(4, 70, d), 1 - smooth(0.9, 2.2, ld));
      moisture[j * GRID + i] = Math.min(1, Math.max(0, 0.45 + 0.4 * fbm(n3, x + 500, z, 3, 1 / 110) + 0.45 * wet));
    }
  }

  const sampleGrid = (arr: Float32Array, x: number, z: number) => {
    const fx = Math.min(GRID - 1.0001, Math.max(0, x / CELL));
    const fz = Math.min(GRID - 1.0001, Math.max(0, z / CELL));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = arr[j * GRID + i];
    const b = arr[j * GRID + i + 1];
    const c = arr[(j + 1) * GRID + i];
    const d = arr[(j + 1) * GRID + i + 1];
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
  };

  const heightAt = (x: number, z: number) => sampleGrid(heights, x, z);
  const moistureAt = (x: number, z: number) => sampleGrid(moisture, x, z);
  const slopeAt = (x: number, z: number) => {
    const e = CELL;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  };
  const waterSurfaceAt = (x: number, z: number): number | null => {
    const h = heightAt(x, z);
    const ld = Math.hypot(x - lake.x, z - lake.z) / lake.r;
    if (ld < 2.0 && h < WATER_LEVEL) return WATER_LEVEL;
    const { d, p } = riverDistance(x, z);
    if (d < p.width * 0.5 + 1.5) {
      const surf = Math.max(p.bed + 0.75, p.t >= 0.99 ? WATER_LEVEL - 0.05 : -Infinity);
      if (h < surf) return surf;
    }
    return null;
  };
  const isWater = (x: number, z: number) => waterSurfaceAt(x, z) !== null;
  const isDeepWater = (x: number, z: number) => {
    const s = waterSurfaceAt(x, z);
    return s !== null && s - heightAt(x, z) > 1.1;
  };
  const biomeAt = (x: number, z: number): Biome => {
    const s = waterSurfaceAt(x, z);
    if (s !== null) {
      const ld = Math.hypot(x - lake.x, z - lake.z) / lake.r;
      return ld < 2.0 ? "lake" : "river";
    }
    const h = heightAt(x, z);
    const m = moistureAt(x, z);
    const sl = slopeAt(x, z);
    if (h > 70) return "snow";
    if (h > 44 || sl > 0.95) return h > 50 ? "alpine" : "rock";
    if (h < WATER_LEVEL + 1.0) return "shore";
    if (h > 22) return m > 0.5 ? "forest" : "foothills";
    if (m > 0.66) return "forest";
    if (m > 0.52) return "meadow";
    return "grassland";
  };

  return {
    seed,
    heights,
    moisture,
    river,
    lake,
    heightAt,
    moistureAt,
    slopeAt,
    isWater,
    isDeepWater,
    waterSurfaceAt,
    biomeAt,
    riverDistance,
  };
}

export function describeDirection(dx: number, dz: number): string {
  const ang = (Math.atan2(dx, -dz) * 180) / Math.PI; // 0 = north, clockwise
  const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return dirs[(Math.round(((ang + 360) % 360) / 45) % 8 + 8) % 8];
}
