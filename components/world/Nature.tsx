"use client";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { REGION_SIZE, type Terrain } from "@/lib/shared/terrain";
import { mulberry32 } from "@/lib/shared/rng";
import { cellOf } from "@/lib/shared/pathing";
import { useWorld, type NodeTuple } from "@/lib/client/world-store";
import * as Mo from "./models";

// --- Wind-swayed vertex-coloured material -----------------------------------
const windUniforms = { uTime: { value: 0 }, uWind: { value: 0.3 } };
export function windMaterial(stiffness = 1) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uWind;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        #else
          vec2 ip = vec2(0.0);
        #endif
        float sw = uWind * pow(max(position.y, 0.0), 1.4) * ${(0.035 / stiffness).toFixed(4)};
        float ph = uTime * (1.2 + uWind) + ip.x * 0.21 + ip.y * 0.17;
        transformed.x += (sin(ph) + 0.4 * sin(ph * 2.3)) * sw;
        transformed.z += cos(ph * 0.8) * sw * 0.6;`,
      );
  };
  return m;
}
export const plainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });

export function WindDriver() {
  useFrame((st) => {
    windUniforms.uTime.value = st.clock.elapsedTime;
    const w = useWorld.getState().world?.weather;
    const target = 0.15 + (w?.wind ?? 0.3) * 1.2;
    windUniforms.uWind.value += (target - windUniforms.uWind.value) * 0.01;
  });
  return null;
}

// --- Resource nodes ------------------------------------------------------------
type Visual = { key: string; s: number } | null;

function visualFor(n: NodeTuple): Visual[] {
  const [, kind, , , qty, max] = n;
  const f = max > 0 ? Math.min(1, qty / max) : 1;
  switch (kind) {
    case "pine":
      return [qty >= 1 ? { key: "pine", s: 0.85 + f * 0.15 } : { key: "stump", s: 1 }];
    case "broadleaf":
      return [qty >= 1 ? { key: "broadleaf", s: 0.85 + f * 0.15 } : { key: "stump", s: 1.2 }];
    case "fruit_tree":
      return [{ key: qty >= 3 ? "fruit_tree" : "fruit_bare", s: 0.8 }];
    case "nut_tree":
      return [{ key: "nut_tree", s: 1.05 }];
    case "berry_bush":
      return [{ key: "bush", s: 1 }, qty >= 2 ? { key: "berries", s: 0.6 + f * 0.4 } : null];
    case "mushroom_patch":
      return [qty >= 1 ? { key: "mushroom", s: 0.6 + f * 0.6 } : null];
    case "herb_patch":
      return [qty >= 1 ? { key: "herb", s: 0.5 + f * 0.6 } : null];
    case "reed_bed":
      return [qty >= 2 ? { key: "reed", s: 0.5 + f * 0.7 } : null];
    case "fiber_plants":
      return [qty >= 2 ? { key: "fiber", s: 0.5 + f * 0.7 } : null];
    case "wild_grain":
      return [qty >= 2 ? { key: "grain", s: 0.5 + f * 0.7 } : null];
    case "deadfall":
      return [qty >= 1 ? { key: "deadfall", s: 0.6 + f * 0.5 } : null];
    case "loose_stones":
      return [qty >= 1 ? { key: "stones", s: 0.5 + f * 0.6 } : null];
    case "flint_nodules":
      return [qty >= 1 ? { key: "flint", s: 0.5 + f * 0.6 } : null];
    case "clay_bank":
      return [{ key: "clay", s: 0.6 + f * 0.6 }];
    case "ochre_vein":
      return [{ key: "ochre", s: 0.6 + f * 0.5 }];
    case "copper_outcrop":
      return [{ key: "copper", s: 0.7 + f * 0.4 }];
    case "cave":
      return [{ key: "cave", s: 1 }];
    case "spring":
      return [{ key: "spring", s: 1 }];
    case "rabbit_warren":
      return [{ key: "warren", s: 1 }];
    default:
      return [];
  }
}

const KEYS_BY_KIND: Record<string, string[]> = {
  pine: ["pine", "stump"], broadleaf: ["broadleaf", "stump"], fruit_tree: ["fruit_tree", "fruit_bare"], nut_tree: ["nut_tree"],
  berry_bush: ["bush", "berries"], mushroom_patch: ["mushroom"], herb_patch: ["herb"], reed_bed: ["reed"], fiber_plants: ["fiber"],
  wild_grain: ["grain"], deadfall: ["deadfall"], loose_stones: ["stones"], flint_nodules: ["flint"], clay_bank: ["clay"],
  ochre_vein: ["ochre"], copper_outcrop: ["copper"], cave: ["cave"], spring: ["spring"], rabbit_warren: ["warren"],
};

const SWAY: Record<string, number> = { pine: 2.2, broadleaf: 2.4, fruit_tree: 2.4, fruit_bare: 2.4, nut_tree: 2.4, bush: 0.6, berries: 0.6, herb: 0.25, reed: 0.35, fiber: 0.3, grain: 0.3 };

export function ResourceNodes({ terrain }: { terrain: Terrain }) {
  const nodes = useWorld((s) => s.nodes);
  const version = useWorld((s) => s.nodesVersion);
  const geos = useMemo(
    () => ({
      pine: Mo.pineTree(),
      broadleaf: Mo.broadleafTree("plain"),
      fruit_tree: Mo.broadleafTree("fruit"),
      fruit_bare: Mo.broadleafTree("plain"),
      nut_tree: Mo.broadleafTree("nut"),
      stump: Mo.stump(),
      bush: Mo.bush(null, 3),
      berries: Mo.berriesOnly("#3b3a7a", 3),
      mushroom: Mo.mushrooms(5),
      herb: Mo.tuft("#5f9a5a", "#78b06a", 9, 0.35, 8, "#d7e8a6"),
      reed: Mo.reeds(13),
      fiber: Mo.tuft("#7f9e50", "#9bb062", 11, 1.2, 17),
      grain: Mo.tuft("#c9b469", "#b9a85c", 14, 0.95, 19, "#e2c97a"),
      deadfall: Mo.deadfall(23),
      stones: Mo.rocks("#aca596", 7, 0.3, 29),
      flint: Mo.rocks("#c9c2b0", 6, 0.3, 31, "#2f3438"),
      clay: Mo.patch("#a3876a", 1.6, 37),
      ochre: Mo.rocks("#8d7b6d", 5, 0.5, 43, "#b5562e"),
      copper: Mo.rocks("#7d7a73", 6, 0.6, 47, "#3f9c8a"),
      cave: Mo.caveMouth(),
      spring: Mo.springPool(),
      warren: Mo.warren(),
    }),
    [],
  );
  const mats = useMemo(() => {
    const out: Record<string, THREE.Material> = {};
    for (const k of Object.keys(geos)) out[k] = SWAY[k] ? windMaterial(SWAY[k]) : plainMaterial;
    return out;
  }, [geos]);

  // Group nodes into instance lists by visual key.
  const groups = useMemo(() => {
    const g: Record<string, { ids: number[] }> = {};
    for (const k of Object.keys(geos)) g[k] = { ids: [] };
    for (const n of nodes.values()) {
      const kinds = KEYS_BY_KIND[n[1]] ?? [];
      for (const k of kinds) g[k]?.ids.push(n[0]);
    }
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, nodes.size, geos]);

  return (
    <group>
      {Object.entries(groups).map(([key, { ids }]) =>
        ids.length ? <NodeInstances key={key + ids.length} vkey={key} ids={ids} geo={geos[key as keyof typeof geos]} mat={mats[key]} terrain={terrain} version={version} /> : null,
      )}
    </group>
  );
}

function NodeInstances({ vkey, ids, geo, mat, terrain, version }: { vkey: string; ids: number[]; geo: THREE.BufferGeometry; mat: THREE.Material; terrain: Terrain; version: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const nodes = useWorld.getState().nodes;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    ids.forEach((id, i) => {
      const n = nodes.get(id);
      const v = n ? visualFor(n).find((x) => x?.key === vkey) : null;
      if (!n || !v) {
        m.makeScale(0, 0, 0);
      } else {
        const sc = n[6] * v.s;
        const h = terrain.heightAt(n[2], n[3]);
        q.setFromAxisAngle(up, n[7]);
        m.compose(new THREE.Vector3(n[2], h - 0.05, n[3]), q, new THREE.Vector3(sc, sc, sc));
      }
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [ids, vkey, terrain, version]);
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6 || e.instanceId === undefined) return;
    e.stopPropagation();
    const id = ids[e.instanceId];
    const n = useWorld.getState().nodes.get(id);
    if (n) useWorld.getState().set({ inspect: { kind: "node", id, x: n[2], z: n[3] }, selected: null, following: false });
  };
  const big = ["pine", "broadleaf", "fruit_tree", "fruit_bare", "nut_tree", "cave", "bush"].includes(vkey);
  return <instancedMesh ref={ref} args={[geo, mat, ids.length]} castShadow={big} receiveShadow onClick={onClick} frustumCulled={false} />;
}

// --- Animals at their real habitat nodes -----------------------------------------
export function Animals({ terrain }: { terrain: Terrain }) {
  const nodes = useWorld((s) => s.nodes);
  const version = useWorld((s) => s.nodesVersion);
  const geos = useMemo(() => ({ deer: Mo.deer(), rabbit: Mo.rabbit(), fish: Mo.fish() }), []);
  const herds = useMemo(() => {
    const out: { kind: "deer" | "rabbit" | "fish"; x: number; z: number; seed: number; count: number }[] = [];
    for (const n of nodes.values()) {
      const f = n[5] > 0 ? n[4] / n[5] : 0;
      if (n[1] === "deer_herd") out.push({ kind: "deer", x: n[2], z: n[3], seed: n[0], count: Math.ceil(f * 4) });
      if (n[1] === "rabbit_warren") out.push({ kind: "rabbit", x: n[2], z: n[3], seed: n[0], count: Math.ceil(f * 3) });
      if (n[1] === "fish_shoal") out.push({ kind: "fish", x: n[2], z: n[3], seed: n[0], count: Math.ceil(f * 6) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, version]);
  const refs = { deer: useRef<THREE.InstancedMesh>(null), rabbit: useRef<THREE.InstancedMesh>(null), fish: useRef<THREE.InstancedMesh>(null) };
  const counts = { deer: 0, rabbit: 0, fish: 0 };
  for (const h of herds) counts[h.kind] += h.count;
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0) }), []);
  useFrame((st) => {
    const t = st.clock.elapsedTime;
    const idx = { deer: 0, rabbit: 0, fish: 0 };
    for (const h of herds) {
      const mesh = refs[h.kind].current;
      if (!mesh) continue;
      for (let i = 0; i < h.count; i++) {
        const r = mulberry32(h.seed * 31 + i);
        const ph = r() * 100;
        let x: number, z: number, y: number, heading: number;
        if (h.kind === "deer") {
          const sp = 0.025;
          x = h.x + Math.sin(t * sp + ph) * 14 + Math.sin(t * sp * 2.3 + ph * 2) * 5;
          z = h.z + Math.cos(t * sp * 0.8 + ph) * 14;
          const dx = Math.cos(t * sp + ph) * 14 * sp + Math.cos(t * sp * 2.3 + ph * 2) * 5 * sp * 2.3;
          const dz = -Math.sin(t * sp * 0.8 + ph) * 14 * sp * 0.8;
          heading = Math.atan2(dx, dz);
          y = terrain.heightAt(x, z);
          if (terrain.isWater(x, z)) y = -50;
        } else if (h.kind === "rabbit") {
          const hop = Math.floor(t * 0.7 + ph);
          const rr = mulberry32(hop * 7 + i);
          x = h.x + (rr() - 0.5) * 7;
          z = h.z + (rr() - 0.5) * 7;
          heading = rr() * 6.28;
          y = terrain.heightAt(x, z) + Math.max(0, Math.sin((t * 0.7 + ph) * Math.PI * 2)) * 0.12;
        } else {
          const a = t * 0.4 + ph;
          x = h.x + Math.cos(a) * (2 + i * 0.4);
          z = h.z + Math.sin(a) * (2 + i * 0.4);
          heading = a + Math.PI;
          const s = terrain.waterSurfaceAt(x, z);
          y = s === null ? -50 : s - 0.35;
        }
        tmp.q.setFromAxisAngle(tmp.up, heading);
        tmp.m.compose(tmp.v.set(x, y, z), tmp.q, tmp.s);
        mesh.setMatrixAt(idx[h.kind]++, tmp.m);
      }
    }
    for (const k of ["deer", "rabbit", "fish"] as const) if (refs[k].current) refs[k].current!.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      {(["deer", "rabbit", "fish"] as const).map((k) =>
        counts[k] > 0 ? <instancedMesh key={k + counts[k]} ref={refs[k]} args={[geos[k], plainMaterial, counts[k]]} castShadow={k === "deer"} frustumCulled={false} /> : null,
      )}
    </group>
  );
}

// --- Decorative ground cover (not resources: purely the look of the land) -------
export function GroundCover({ terrain, density }: { terrain: Terrain; density: number }) {
  const wearVersion = useWorld((s) => s.wearVersion);
  const geos = useMemo(
    () => ({
      grass: Mo.grassClump(3),
      grass2: Mo.tuft("#a6c26a", "#b8c978", 6, 0.55, 9),
      flowerY: Mo.flowerClump("#f3d35b", 4),
      flowerW: Mo.flowerClump("#f4efe4", 6),
      flowerP: Mo.flowerClump("#b98ad8", 7),
      boulder: Mo.boulder(11),
      pebbles: Mo.rocks("#9c968a", 4, 0.22, 13),
    }),
    [],
  );
  const mats = useMemo(() => ({ wind: windMaterial(0.4), plain: plainMaterial }), []);
  const placements = useMemo(() => {
    const r = mulberry32(terrain.seed ^ 0xa11ce);
    const out: Record<string, { x: number; z: number; s: number; rot: number }[]> = { grass: [], grass2: [], flowerY: [], flowerW: [], flowerP: [], boulder: [], pebbles: [] };
    const tries = Math.round(26000 * density);
    for (let i = 0; i < tries; i++) {
      const x = r() * REGION_SIZE;
      const z = r() * REGION_SIZE;
      const b = terrain.biomeAt(x, z);
      const pick = r();
      const s = 0.7 + r() * 0.8;
      const rot = r() * 6.28;
      if (b === "grassland" || b === "meadow") {
        if (b === "meadow" && pick < 0.12) out[pick < 0.05 ? "flowerY" : pick < 0.09 ? "flowerW" : "flowerP"].push({ x, z, s, rot });
        else if (pick < 0.55) out.grass.push({ x, z, s, rot });
        else if (pick < 0.75) out.grass2.push({ x, z, s, rot });
      } else if (b === "forest") {
        if (pick < 0.25) out.grass2.push({ x, z, s: s * 0.8, rot });
      } else if (b === "foothills") {
        if (pick < 0.3) out.grass2.push({ x, z, s, rot });
        else if (pick < 0.31) out.boulder.push({ x, z, s: s * 1.1, rot });
      } else if (b === "rock" || b === "alpine") {
        if (pick < 0.03) out.boulder.push({ x, z, s: s * 1.5, rot });
        else if (pick < 0.08) out.pebbles.push({ x, z, s: s * 2, rot });
      } else if (b === "shore") {
        if (pick < 0.15) out.pebbles.push({ x, z, s, rot });
      }
    }
    return out;
  }, [terrain, density]);
  return (
    <group>
      {Object.entries(placements).map(([k, list]) =>
        list.length ? <CoverInstances key={k} list={list} geo={geos[k as keyof typeof geos]} mat={k.startsWith("grass") || k.startsWith("flower") ? mats.wind : mats.plain} terrain={terrain} wearVersion={wearVersion} shadow={k === "boulder"} /> : null,
      )}
    </group>
  );
}

function CoverInstances({ list, geo, mat, terrain, wearVersion, shadow }: { list: { x: number; z: number; s: number; rot: number }[]; geo: THREE.BufferGeometry; mat: THREE.Material; terrain: Terrain; wearVersion: number; shadow: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const wear = useWorld.getState().wear;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((p, i) => {
      // Trampled ground loses its grass.
      const w = wear.get(cellOf(p.x, p.z)) ?? 0;
      const s = shadow ? p.s : p.s * Math.max(0, 1 - w / 25);
      q.setFromAxisAngle(up, p.rot);
      m.compose(new THREE.Vector3(p.x, terrain.heightAt(p.x, p.z) - 0.04, p.z), q, new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [list, terrain, wearVersion, shadow]);
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} receiveShadow castShadow={shadow} raycast={() => null} />;
}
