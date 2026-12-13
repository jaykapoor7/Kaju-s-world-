// A* path-finding over the terrain on a 4 m grid. Deep water is impassable,
// steep slopes and dense forest are slow, worn footpaths are quick.

import { REGION_SIZE, type Terrain } from "./terrain";

export const PGRID = 128;
export const PCELL = REGION_SIZE / PGRID; // 4 m

export const cellOf = (x: number, z: number) => {
  const i = Math.max(0, Math.min(PGRID - 1, Math.floor(x / PCELL)));
  const j = Math.max(0, Math.min(PGRID - 1, Math.floor(z / PCELL)));
  return j * PGRID + i;
};
export const cellCenter = (c: number): [number, number] => [((c % PGRID) + 0.5) * PCELL, (Math.floor(c / PGRID) + 0.5) * PCELL];

export interface CostGrid {
  cost: Float32Array; // Infinity = blocked
}

const costCache = new Map<number, Float32Array>();

export function baseCostGrid(terrain: Terrain): Float32Array {
  const hit = costCache.get(terrain.seed);
  if (hit) return hit;
  const cost = new Float32Array(PGRID * PGRID);
  for (let c = 0; c < cost.length; c++) {
    const [x, z] = cellCenter(c);
    if (terrain.isDeepWater(x, z)) {
      cost[c] = Infinity;
      continue;
    }
    const s = terrain.slopeAt(x, z);
    if (s > 1.4) {
      cost[c] = Infinity;
      continue;
    }
    let k = 1 + s * 2.2;
    const b = terrain.biomeAt(x, z);
    if (b === "river" || b === "lake") k += 3; // wading
    if (b === "forest") k += 0.3;
    if (b === "snow") k += 1.5;
    if (b === "alpine" || b === "rock") k += 0.6;
    cost[c] = k;
  }
  costCache.set(terrain.seed, cost);
  return cost;
}

export function findPath(terrain: Terrain, from: [number, number], to: [number, number], wear?: Map<number, number>, blocked?: Set<number>): [number, number][] | null {
  const base = baseCostGrid(terrain);
  const start = cellOf(from[0], from[1]);
  let goal = cellOf(to[0], to[1]);
  const costAt = (c: number) => {
    let k = base[c];
    if (blocked?.has(c)) return Infinity;
    const w = wear?.get(c) ?? 0;
    if (w > 4) k *= w > 20 ? 0.7 : 0.85;
    return k;
  };
  if (!isFinite(costAt(goal))) {
    // Walk to the nearest reachable cell next to the goal (e.g. the water's edge).
    let best = -1;
    let bd = Infinity;
    const gi = goal % PGRID;
    const gj = Math.floor(goal / PGRID);
    for (let dj = -6; dj <= 6; dj++)
      for (let di = -6; di <= 6; di++) {
        const i = gi + di;
        const j = gj + dj;
        if (i < 0 || j < 0 || i >= PGRID || j >= PGRID) continue;
        const c = j * PGRID + i;
        if (!isFinite(costAt(c))) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
    if (best < 0) return null;
    goal = best;
    const [gx, gz] = cellCenter(best);
    to = [gx, gz];
  }
  if (start === goal) return [from, to];

  const N = PGRID * PGRID;
  const g = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  // Binary heap of [f, cell].
  const heap: number[] = [];
  const hf: number[] = [];
  const push = (c: number, f: number) => {
    heap.push(c);
    hf.push(f);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      [hf[p], hf[i]] = [hf[i], hf[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const lastC = heap.pop()!;
    const lastF = hf.pop()!;
    if (heap.length) {
      heap[0] = lastC;
      hf[0] = lastF;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && hf[l] < hf[m]) m = l;
        if (r < heap.length && hf[r] < hf[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        [hf[m], hf[i]] = [hf[i], hf[m]];
        i = m;
      }
    }
    return top;
  };
  const gi = goal % PGRID;
  const gj = Math.floor(goal / PGRID);
  const h = (c: number) => Math.hypot((c % PGRID) - gi, Math.floor(c / PGRID) - gj);
  g[start] = 0;
  push(start, h(start));
  let iter = 0;
  while (heap.length && iter++ < 60000) {
    const c = pop();
    if (c === goal) break;
    if (closed[c]) continue;
    closed[c] = 1;
    const ci = c % PGRID;
    const cj = Math.floor(c / PGRID);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= PGRID || j >= PGRID) continue;
        const n = j * PGRID + i;
        if (closed[n]) continue;
        const k = costAt(n);
        if (!isFinite(k)) continue;
        const step = (di && dj ? 1.414 : 1) * (k + costAt(c)) * 0.5;
        const ng = g[c] + step;
        if (ng < g[n]) {
          g[n] = ng;
          came[n] = c;
          push(n, ng + h(n));
        }
      }
  }
  if (came[goal] < 0) return null;
  const cells: number[] = [];
  for (let c = goal; c !== -1; c = came[c]) cells.push(c);
  cells.reverse();
  // String-pull: keep only the waypoints needed to stay on passable ground.
  const pts: [number, number][] = [from];
  const lineOk = (a: [number, number], b: [number, number]) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(d / 2);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const c = cellOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      const k = costAt(c);
      if (!isFinite(k) || k > 2.6) return false;
    }
    return true;
  };
  let anchor = from;
  for (let i = 1; i < cells.length; i++) {
    const next = i + 1 < cells.length ? cellCenter(cells[i + 1]) : to;
    if (!lineOk(anchor, next)) {
      const p = cellCenter(cells[i]);
      pts.push(p);
      anchor = p;
    }
  }
  pts.push(to);
  return pts;
}

// Travel time in seconds for a path at walking pace, honouring terrain.
export function timePath(terrain: Terrain, pts: [number, number][], startSim: number, wear?: Map<number, number>): number[] {
  const base = baseCostGrid(terrain);
  const ts = [startSim];
  let t = startSim;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const d = Math.hypot(bx - ax, bz - az);
    const mid = cellOf((ax + bx) / 2, (az + bz) / 2);
    let k = base[mid];
    if (!isFinite(k)) k = 4;
    const w = wear?.get(mid) ?? 0;
    if (w > 4) k *= w > 20 ? 0.7 : 0.85;
    const climb = Math.max(0, terrain.heightAt(bx, bz) - terrain.heightAt(ax, az));
    t += (d / 1.25) * Math.min(3, Math.max(0.8, k)) + climb * 1.5;
    ts.push(t);
  }
  return ts;
}

export function positionOnPath(path: { pts: [number, number][]; ts: number[] }, sim: number): { x: number; z: number; heading: number; moving: boolean } {
  const { pts, ts } = path;
  if (sim <= ts[0]) return { x: pts[0][0], z: pts[0][1], heading: headingOf(pts[0], pts[1] ?? pts[0]), moving: false };
  for (let i = 1; i < pts.length; i++) {
    if (sim <= ts[i]) {
      const t = (sim - ts[i - 1]) / Math.max(1e-6, ts[i] - ts[i - 1]);
      return {
        x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
        z: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
        heading: headingOf(pts[i - 1], pts[i]),
        moving: true,
      };
    }
  }
  const n = pts.length - 1;
  return { x: pts[n][0], z: pts[n][1], heading: headingOf(pts[Math.max(0, n - 1)], pts[n]), moving: false };
}

export function headingOf(a: [number, number], b: [number, number]) {
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}
