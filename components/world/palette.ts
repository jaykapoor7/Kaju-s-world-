// Ground colouring: a painterly palette keyed on biome, height, moisture
// and slope, with worn ground (footpaths) blended in from the wear grid.

import * as THREE from "three";
import { CELL, GRID, WATER_LEVEL, type Terrain } from "@/lib/shared/terrain";
import { PCELL, PGRID } from "@/lib/shared/pathing";
import { createNoise2D } from "simplex-noise";
import { mulberry32 } from "@/lib/shared/rng";

const c = (h: string) => new THREE.Color(h);
export const GROUND = {
  sand: c("#d8c79a"),
  wetSand: c("#a99b72"),
  grass: c("#8fb35a"),
  grassDry: c("#b5b768"),
  meadow: c("#7fb85a"),
  forest: c("#4f7d3c"),
  forestFloor: c("#5d6e38"),
  foothill: c("#98a05e"),
  rock: c("#8c857a"),
  rockDark: c("#6c665f"),
  alpine: c("#9aa08f"),
  snow: c("#f2f4f6"),
  dirt: c("#9c7f58"),
  path: c("#b59a70"),
  bed: c("#6f6a4e"),
};

function hash2(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Base (unworn) colour of every terrain vertex. */
export function baseColors(t: Terrain): Float32Array {
  const out = new Float32Array(GRID * GRID * 3);
  const col = new THREE.Color();
  const nz = createNoise2D(mulberry32(t.seed ^ 0x77));
  const warm = new THREE.Color("#c2b866");
  const cool = new THREE.Color("#5f9a55");
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = i * CELL;
      const z = j * CELL;
      const k = j * GRID + i;
      const h = t.heights[k];
      const m = t.moisture[k];
      const sl = t.slopeAt(x, z);
      const n = hash2(i, j);
      const n2 = hash2(i * 0.13 + 7, j * 0.13 + 3);
      // Grass tint by moisture.
      col.copy(GROUND.grassDry).lerp(GROUND.grass, THREE.MathUtils.smoothstep(m, 0.3, 0.55));
      col.lerp(GROUND.meadow, THREE.MathUtils.smoothstep(m, 0.5, 0.65) * 0.8);
      col.lerp(GROUND.forestFloor, THREE.MathUtils.smoothstep(m, 0.62, 0.75));
      // Broad painterly patches: sun-dried and lush swathes.
      const patchA = nz(x / 70, z / 70) * 0.6 + nz(x / 23, z / 23) * 0.4;
      if (patchA > 0.25) col.lerp(warm, Math.min(0.45, (patchA - 0.25) * 1.2));
      if (patchA < -0.3) col.lerp(cool, Math.min(0.4, (-patchA - 0.3) * 1.2));
      // Foothills and altitude.
      col.lerp(GROUND.foothill, THREE.MathUtils.smoothstep(h, 16, 30) * 0.7);
      col.lerp(GROUND.alpine, THREE.MathUtils.smoothstep(h, 36, 52));
      // Rock on steep ground and high up.
      const rocky = Math.max(THREE.MathUtils.smoothstep(sl, 0.55, 1.0), THREE.MathUtils.smoothstep(h, 42, 56) * 0.8);
      col.lerp(n > 0.5 ? GROUND.rock : GROUND.rockDark, rocky);
      col.lerp(GROUND.snow, THREE.MathUtils.smoothstep(h, 64, 74) * (1 - THREE.MathUtils.smoothstep(sl, 1.1, 1.6) * 0.6));
      // Shores and beds.
      const shore = 1 - THREE.MathUtils.smoothstep(h, WATER_LEVEL + 0.2, WATER_LEVEL + 1.4);
      col.lerp(GROUND.sand, shore * 0.9);
      if (t.waterSurfaceAt(x, z) !== null) col.lerp(GROUND.bed, 0.7);
      // Gentle painterly variation.
      const v = 0.94 + n * 0.08 + (n2 - 0.5) * 0.06;
      out[k * 3] = col.r * v;
      out[k * 3 + 1] = col.g * v;
      out[k * 3 + 2] = col.b * v;
    }
  }
  return out;
}

/** Apply worn-ground tint from the wear grid into the colour buffer. */
export function applyWear(base: Float32Array, target: Float32Array, wear: Map<number, number>) {
  target.set(base);
  if (wear.size === 0) return;
  const path = GROUND.path;
  for (const [cell, w] of wear) {
    if (w < 3) continue;
    const ci = cell % PGRID;
    const cj = Math.floor(cell / PGRID);
    const strength = Math.min(0.85, (w - 2) / 30);
    // Each wear cell spans PCELL / CELL = 2 terrain cells; soften with a radius of 1 extra vertex.
    const i0 = Math.round((ci * PCELL) / CELL) - 1;
    const j0 = Math.round((cj * PCELL) / CELL) - 1;
    for (let dj = 0; dj <= 3; dj++) {
      for (let di = 0; di <= 3; di++) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
        const edge = di === 0 || dj === 0 || di === 3 || dj === 3 ? 0.45 : 1;
        const k = (j * GRID + i) * 3;
        const s = strength * edge;
        target[k] += (path.r - target[k]) * s;
        target[k + 1] += (path.g - target[k + 1]) * s;
        target[k + 2] += (path.b - target[k + 2]) * s;
      }
    }
  }
}
