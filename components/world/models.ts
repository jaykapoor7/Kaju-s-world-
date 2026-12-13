// Procedural low-poly models with baked vertex colours. Everything is
// original geometry: no external assets.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32 } from "@/lib/shared/rng";

export function part(g: THREE.BufferGeometry, color: string | THREE.Color, m?: THREE.Matrix4, jitter = 0, seed = 1): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g.clone();
  geo.deleteAttribute("uv");
  if (m) geo.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = geo.getAttribute("position").count;
  const cols = new Float32Array(n * 3);
  const r = mulberry32(seed);
  for (let i = 0; i < n; i += 3) {
    const v = 1 + (r() - 0.5) * jitter;
    for (let k = 0; k < 3; k++) cols.set([c.r * v, c.g * v, c.b * v], (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return geo;
}

const M = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

export const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
};

// Blobby foliage: an icosahedron with displaced vertices for an organic, hand-made silhouette.
function blob(radius: number, detail: number, seed: number, squash = 1) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const r = mulberry32(seed);
  const map = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let f = map.get(key);
    if (f === undefined) {
      f = 0.86 + r() * 0.26;
      map.set(key, f);
    }
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * squash, p.getZ(i) * f);
  }
  return g;
}

export function pineTree() {
  const parts = [part(new THREE.CylinderGeometry(0.16, 0.26, 2.6, 6), "#6b4a32", M(0, 1.3, 0))];
  const tiers = [
    [2.2, 3.2, 2.4, "#3f6b45"],
    [1.75, 2.8, 4.0, "#46754a"],
    [1.25, 2.4, 5.4, "#4f8150"],
    [0.7, 1.8, 6.6, "#5a8c56"],
  ] as const;
  tiers.forEach(([r, h, y, c], i) => parts.push(part(new THREE.ConeGeometry(r, h, 7), c, M(0, y, 0, 1, 1, 1, i * 0.7), 0.12, 11 + i)));
  return merge(parts);
}

export function broadleafTree(variant: "plain" | "fruit" | "nut") {
  const leaf = variant === "fruit" ? "#6f9d4a" : variant === "nut" ? "#7a9443" : "#5f9346";
  const leaf2 = variant === "nut" ? "#8aa14c" : "#6fa451";
  const parts = [
    part(new THREE.CylinderGeometry(0.18, 0.32, 3.2, 6), "#6e5038", M(0, 1.6, 0)),
    part(new THREE.CylinderGeometry(0.07, 0.12, 1.6, 5), "#6e5038", M(0.45, 3.2, 0, 1, 1, 1, 0, 0, -0.7)),
    part(blob(1.9, 1, 3), leaf, M(0, 4.4, 0, 1, 0.85, 1), 0.14, 5),
    part(blob(1.3, 1, 7), leaf2, M(1.1, 3.8, 0.5, 1, 0.8, 1), 0.14, 6),
    part(blob(1.2, 1, 9), leaf, M(-0.9, 3.9, -0.6, 1, 0.85, 1), 0.14, 7),
  ];
  if (variant === "fruit") {
    const r = mulberry32(41);
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2;
      const y = 3.3 + r() * 1.8;
      parts.push(part(new THREE.IcosahedronGeometry(0.16, 0), i % 3 ? "#e0533b" : "#f0a33a", M(Math.cos(a) * 1.75, y, Math.sin(a) * 1.75)));
    }
  }
  return merge(parts);
}

export function stump() {
  return merge([
    part(new THREE.CylinderGeometry(0.3, 0.38, 0.5, 7), "#7a5a3c", M(0, 0.25, 0)),
    part(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 7), "#d9b98a", M(0, 0.51, 0)),
  ]);
}

export function bush(berries: string | null, seed: number) {
  const parts = [part(blob(0.8, 1, seed, 0.75), "#4e8044", M(0, 0.5, 0), 0.15, seed), part(blob(0.6, 1, seed + 1, 0.8), "#5b8f4c", M(0.5, 0.45, 0.2), 0.15, seed + 2)];
  if (berries) {
    const r = mulberry32(seed + 9);
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2;
      const e = r() * 0.9;
      parts.push(part(new THREE.IcosahedronGeometry(0.075, 0), berries, M(Math.cos(a) * 0.78 * Math.cos(e) + 0.15, 0.5 + Math.sin(e) * 0.55, Math.sin(a) * 0.78 * Math.cos(e))));
    }
  }
  return merge(parts);
}

export function berriesOnly(color: string, seed: number) {
  const parts: THREE.BufferGeometry[] = [];
  const r = mulberry32(seed + 9);
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2;
    const e = r() * 0.9;
    parts.push(part(new THREE.IcosahedronGeometry(0.075, 0), color, M(Math.cos(a) * 0.8 * Math.cos(e) + 0.15, 0.5 + Math.sin(e) * 0.56, Math.sin(a) * 0.8 * Math.cos(e))));
  }
  return merge(parts);
}

export function upNormals(g: THREE.BufferGeometry, mix = 0.75) {
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i) * (1 - mix);
    const y = n.getY(i) * (1 - mix) + mix;
    const z = n.getZ(i) * (1 - mix);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / l, y / l, z / l);
  }
  return g;
}

export function tuft(colorA: string, colorB: string, blades: number, height: number, seed: number, heads?: string) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < blades; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 0.55;
    const h = height * (0.6 + r() * 0.5);
    const tilt = (r() - 0.5) * 0.5;
    parts.push(part(new THREE.ConeGeometry(0.05, h, 3), r() > 0.5 ? colorA : colorB, M(Math.cos(a) * d, h / 2, Math.sin(a) * d, 1, 1, 1, a, tilt, tilt * 0.5)));
    if (heads && i % 2 === 0) parts.push(part(new THREE.CapsuleGeometry(0.045, 0.18, 2, 4), heads, M(Math.cos(a) * d + tilt * h * 0.4, h + 0.02, Math.sin(a) * d, 1, 1, 1, 0, tilt, 0)));
  }
  return upNormals(merge(parts));
}

export function reeds(seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 1.1;
    const h = 1.4 + r() * 0.9;
    parts.push(part(new THREE.CylinderGeometry(0.02, 0.035, h, 3), i % 3 ? "#7d9a4c" : "#94a95a", M(Math.cos(a) * d, h / 2, Math.sin(a) * d, 1, 1, 1, 0, (r() - 0.5) * 0.2, 0)));
    if (i % 3 === 0) parts.push(part(new THREE.CapsuleGeometry(0.05, 0.22, 2, 4), "#6b4a30", M(Math.cos(a) * d, h + 0.05, Math.sin(a) * d)));
  }
  return merge(parts);
}

export function mushrooms(seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const x = (r() - 0.5) * 0.9;
    const z = (r() - 0.5) * 0.9;
    const s = 0.6 + r() * 0.7;
    parts.push(part(new THREE.CylinderGeometry(0.03 * s, 0.04 * s, 0.14 * s, 5), "#eee4cf", M(x, 0.07 * s, z)));
    parts.push(part(new THREE.SphereGeometry(0.09 * s, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? "#c9b08a" : "#e8dcc0", M(x, 0.13 * s, z)));
  }
  return merge(parts);
}

export function rocks(color: string, count: number, size: number, seed: number, accent?: string) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * size * 1.4;
    const s = size * (0.35 + r() * 0.7);
    parts.push(part(blob(s, 0, seed + i * 7, 0.6), accent && i % 3 === 0 ? accent : color, M(Math.cos(a) * d, s * 0.25, Math.sin(a) * d, 1, 1, 1, r() * 3), 0.18, seed + i));
  }
  return merge(parts);
}

export function deadfall(seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [part(new THREE.CylinderGeometry(0.18, 0.22, 3.2, 6), "#7d6146", M(0, 0.18, 0, 1, 1, 1, 0.3, 0, Math.PI / 2), 0.1, seed)];
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    parts.push(part(new THREE.CylinderGeometry(0.04, 0.06, 1 + r(), 4), "#8a6c4c", M(Math.cos(a) * 0.9, 0.08, Math.sin(a) * 0.9, 1, 1, 1, a, 0, Math.PI / 2 - 0.1)));
  }
  return merge(parts);
}

export function patch(color: string, radius: number, seed: number) {
  const g = new THREE.CircleGeometry(radius, 10);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const r = mulberry32(seed);
  for (let i = 1; i < p.count; i++) {
    const f = 0.75 + r() * 0.4;
    p.setXY(i, p.getX(i) * f, p.getY(i) * f);
  }
  return merge([part(g, color, M(0, 0.06, 0, 1, 1, 1, 0, -Math.PI / 2), 0.1, seed), rocks(color, 3, 0.35, seed + 3)]);
}

export function caveMouth() {
  const parts = [
    part(blob(4.2, 1, 71, 0.8), "#7b746b", M(0, 2.2, 0, 1.4, 1, 1), 0.15, 2),
    part(blob(2.5, 1, 73, 0.9), "#857e74", M(3.5, 1.4, 0.6), 0.15, 3),
    part(blob(2.2, 1, 75, 0.9), "#6f6962", M(-3.4, 1.2, 0.4), 0.15, 4),
    part(new THREE.CircleGeometry(1.9, 12, 0, Math.PI), "#16130f", M(0, 0.1, 3.35, 1.1, 1.25, 1)),
  ];
  return merge(parts);
}

export function springPool() {
  return merge([rocks("#8f8a7f", 7, 0.45, 81), part(new THREE.CircleGeometry(1.1, 12), "#5aa7b0", M(0, 0.08, 0, 1, 1, 1, 0, -Math.PI / 2))]);
}

export function warren() {
  return merge([
    part(blob(1.4, 1, 91, 0.35), "#8a9a58", M(0, 0.1, 0), 0.12, 1),
    part(new THREE.CircleGeometry(0.22, 8), "#2a2118", M(0.7, 0.35, 0.9, 1, 1, 1, 0.6, -0.5)),
    part(new THREE.CircleGeometry(0.2, 8), "#2a2118", M(-0.8, 0.3, 0.6, 1, 1, 1, -0.6, -0.5)),
  ]);
}

export function rabbit() {
  return merge([
    part(new THREE.SphereGeometry(0.16, 6, 5), "#9b8671", M(0, 0.16, 0, 1, 0.85, 1.35)),
    part(new THREE.SphereGeometry(0.09, 6, 5), "#9b8671", M(0, 0.28, 0.2)),
    part(new THREE.CapsuleGeometry(0.025, 0.14, 2, 4), "#a8927c", M(0.04, 0.42, 0.18, 1, 1, 1, 0, -0.2)),
    part(new THREE.CapsuleGeometry(0.025, 0.14, 2, 4), "#a8927c", M(-0.04, 0.42, 0.18, 1, 1, 1, 0, -0.2)),
    part(new THREE.SphereGeometry(0.05, 5, 4), "#f1ece2", M(0, 0.2, -0.22)),
  ]);
}

export function deer() {
  const body = "#a0714a";
  const parts = [
    part(new THREE.CapsuleGeometry(0.32, 0.8, 3, 7), body, M(0, 1.05, 0, 1, 1, 1, 0, Math.PI / 2)),
    part(new THREE.CapsuleGeometry(0.11, 0.55, 2, 5), body, M(0, 1.5, 0.55, 1, 1, 1, 0, 0.6)),
    part(new THREE.ConeGeometry(0.14, 0.42, 6), body, M(0, 1.75, 0.82, 1, 1, 1, 0, Math.PI / 2 + 0.25)),
    part(new THREE.SphereGeometry(0.09, 5, 4), "#f0e7d8", M(0, 1.1, -0.55)),
  ];
  for (const [x, z] of [[0.18, 0.38], [-0.18, 0.38], [0.18, -0.38], [-0.18, -0.38]]) parts.push(part(new THREE.CylinderGeometry(0.045, 0.035, 0.85, 4), "#7c5638", M(x, 0.43, z)));
  for (const s of [1, -1]) parts.push(part(new THREE.ConeGeometry(0.03, 0.4, 3), "#d8c8a8", M(s * 0.1, 2.0, 0.75, 1, 1, 1, 0, -0.3, s * 0.4)));
  return merge(parts);
}

export function fish() {
  return merge([part(new THREE.SphereGeometry(0.12, 6, 4), "#3c5a66", M(0, 0, 0, 0.6, 0.5, 1.6)), part(new THREE.ConeGeometry(0.09, 0.16, 3), "#3c5a66", M(0, 0, -0.26, 1, 1, 0.5, 0, -Math.PI / 2))]);
}

export function grassClump(seed: number) {
  return tuft("#9cbf5e", "#b0c96a", 7, 0.4, seed);
}

export function flowerClump(color: string, seed: number) {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [tuft("#7ba24f", "#8db35a", 4, 0.3, seed)];
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 0.4;
    const h = 0.3 + r() * 0.15;
    parts.push(part(new THREE.CylinderGeometry(0.012, 0.012, h, 3), "#6e9a48", M(Math.cos(a) * d, h / 2, Math.sin(a) * d)));
    parts.push(part(new THREE.IcosahedronGeometry(0.06, 0), color, M(Math.cos(a) * d, h, Math.sin(a) * d, 1, 0.6, 1)));
  }
  return merge(parts);
}

export function boulder(seed: number) {
  return merge([part(blob(1, 1, seed, 0.7), "#a39d90", M(0, 0.3, 0), 0.2, seed)]);
}
