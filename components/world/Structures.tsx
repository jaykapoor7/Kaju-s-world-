"use client";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { Terrain } from "@/lib/shared/terrain";
import type { Structure } from "@/lib/shared/types";
import { mulberry32 } from "@/lib/shared/rng";
import { useWorld } from "@/lib/client/world-store";
import * as Mo from "./models";
import { plainMaterial } from "./Nature";
import { atmosphere } from "./atmosphere";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Mx = (p: THREE.Vector3, rot: THREE.Euler, s: THREE.Vector3 = V(1, 1, 1)) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(rot), s);
const E = (x = 0, y = 0, z = 0) => new THREE.Euler(x, y, z);

function pole(len: number, r: number, color: string, from: THREE.Vector3, to: THREE.Vector3) {
  const g = new THREE.CylinderGeometry(r * 0.8, r, len, 5);
  const dir = to.clone().sub(from);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
  const m = new THREE.Matrix4().compose(from.clone().add(dir.multiplyScalar(0.5)), q, V(1, 1, 1));
  return Mo.part(g, color, m, 0.1);
}
const poleAB = (a: THREE.Vector3, b: THREE.Vector3, r = 0.06, c = "#7a5a3c") => pole(a.distanceTo(b), r, c, a, b);

function stoneRing(radius: number, n: number, size: number, seed: number, color = "#8f8a80") {
  const r = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    parts.push(Mo.part(new THREE.DodecahedronGeometry(size * (0.8 + r() * 0.4), 0), color, Mx(V(Math.cos(a) * radius, size * 0.4, Math.sin(a) * radius), E(r(), r(), r()), V(1, 0.7, 1)), 0.2, seed + i));
  }
  return parts;
}

/** Build a structure's geometry. `p` is completion 0..1 so unfinished work looks unfinished. */
export function buildGeometry(s: Structure): THREE.BufferGeometry {
  const done = s.state === "complete" ? 1 : Math.min(1, s.progress / Math.max(1, Number(s.props.work ?? 60)));
  const seed = s.id * 97;
  const parts: THREE.BufferGeometry[] = [];
  const ruined = s.state === "ruined";
  switch (s.form) {
    case "fire": {
      parts.push(...stoneRing(0.55, 8, 0.16, seed));
      parts.push(Mo.part(new THREE.CircleGeometry(0.5, 10), "#2b2520", Mx(V(0, 0.03, 0), E(-Math.PI / 2))));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        parts.push(poleAB(V(Math.cos(a) * 0.45, 0.05, Math.sin(a) * 0.45), V(Math.cos(a) * 0.05, 0.42, Math.sin(a) * 0.05), 0.045, i % 2 ? "#6b4a30" : "#7d5a3a"));
      }
      break;
    }
    case "windbreak": {
      const n = Math.max(1, Math.round(9 * done));
      for (let i = 0; i < n; i++) {
        const x = -1.6 + (i / 8) * 3.2;
        parts.push(poleAB(V(x, 0, 0), V(x * 0.95, 1.5 + (i % 3) * 0.12, -0.55), 0.045));
      }
      parts.push(poleAB(V(-1.7, 0.9, -0.3), V(1.7, 0.9, -0.3), 0.04));
      break;
    }
    case "lean_to": {
      const fr = [V(-1.3, 0, 1), V(1.3, 0, 1)];
      for (const f of fr) parts.push(poleAB(f, f.clone().add(V(0, 1.7, 0)), 0.06));
      parts.push(poleAB(V(-1.4, 1.7, 1), V(1.4, 1.7, 1), 0.05));
      const n = Math.round(10 * done);
      for (let i = 0; i < n; i++) {
        const x = -1.25 + (i / 9) * 2.5;
        parts.push(poleAB(V(x, 1.72, 1), V(x, 0, -1.2), 0.035));
      }
      if (done > 0.6) {
        const roof = new THREE.PlaneGeometry(2.8, 2.79, 4, 4);
        parts.push(Mo.part(roof, "#a8915e", Mx(V(0, 0.88, -0.08), E(Math.atan2(2.2, 1.72), 0, 0)), 0.15, seed));
        parts.push(Mo.part(roof.clone(), "#8f7a4e", Mx(V(0, 0.86, -0.1), E(Math.atan2(2.2, 1.72) + Math.PI, 0, Math.PI)), 0.15, seed + 1));
      }
      break;
    }
    case "hut": {
      const wallH = 1.5 * Math.min(1, done * 1.6);
      const n = 18;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        if (i === 0 || i === 1) continue; // doorway
        parts.push(poleAB(V(Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9), V(Math.cos(a) * 1.85, wallH, Math.sin(a) * 1.85), 0.07, i % 2 ? "#7a5a3c" : "#6e5035"));
      }
      if (done > 0.5) {
        const wall = new THREE.CylinderGeometry(1.86, 1.9, wallH, 18, 1, true, 0.75, Math.PI * 2 - 0.9);
        parts.push(Mo.part(wall, "#9b8259", Mx(V(0, wallH / 2, 0), E(0, Math.PI / 2, 0)), 0.12, seed));
      }
      if (done > 0.75) {
        const roofH = 1.9 * Math.min(1, (done - 0.75) * 4);
        parts.push(Mo.part(new THREE.ConeGeometry(2.4, roofH, 14), "#b39a5e", Mx(V(0, wallH + roofH / 2 - 0.05, 0), E()), 0.18, seed + 1));
        parts.push(Mo.part(new THREE.ConeGeometry(0.4, 0.4, 8), "#8a7448", Mx(V(0, wallH + roofH - 0.05, 0), E())));
      }
      break;
    }
    case "storage": {
      const h = 0.9 * Math.max(0.2, done);
      parts.push(Mo.part(new THREE.CylinderGeometry(0.75, 0.6, h, 10), "#a08560", Mx(V(0, h / 2, 0), E()), 0.15, seed));
      if (done >= 1) parts.push(Mo.part(new THREE.ConeGeometry(0.95, 0.5, 10), "#b39a5e", Mx(V(0, h + 0.22, 0), E()), 0.15, seed + 2));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        parts.push(poleAB(V(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78), V(Math.cos(a) * 0.78, h + 0.1, Math.sin(a) * 0.78), 0.04));
      }
      break;
    }
    case "drying_rack": {
      for (const x of [-1, 1]) {
        parts.push(poleAB(V(x, 0, -0.4), V(x, 1.4, 0), 0.04));
        parts.push(poleAB(V(x, 0, 0.4), V(x, 1.4, 0), 0.04));
      }
      parts.push(poleAB(V(-1.1, 1.38, 0), V(1.1, 1.38, 0), 0.035));
      if (done > 0.6) parts.push(poleAB(V(-1.05, 0.9, 0.2), V(1.05, 0.9, 0.2), 0.03));
      break;
    }
    case "cairn": {
      const n = Math.max(1, Math.round(7 * done));
      const r = mulberry32(seed);
      for (let i = 0; i < n; i++) {
        const s0 = 0.38 - i * 0.04;
        parts.push(Mo.part(new THREE.DodecahedronGeometry(s0, 0), "#8f8a80", Mx(V((r() - 0.5) * 0.1, 0.18 + i * 0.27, (r() - 0.5) * 0.1), E(r(), r(), r()), V(1, 0.65, 1)), 0.2, seed + i));
      }
      break;
    }
    case "stone_circle": {
      const n = Math.max(1, Math.round(12 * done));
      const r = mulberry32(seed);
      for (let i = 0; i < n; i++) {
        const a = (i / 12) * Math.PI * 2;
        const h = 0.8 + r() * 0.7;
        parts.push(Mo.part(new THREE.BoxGeometry(0.45, h, 0.3), "#8d877c", Mx(V(Math.cos(a) * 3.2, h / 2 - 0.05, Math.sin(a) * 3.2), E((r() - 0.5) * 0.1, -a, (r() - 0.5) * 0.12)), 0.2, seed + i));
      }
      break;
    }
    case "monument": {
      const h = 3.2 * Math.max(0.15, done);
      const wood = Number(s.materials.log ?? 0) >= 3 && !s.materials.stone;
      if (wood) parts.push(Mo.part(new THREE.CylinderGeometry(0.3, 0.38, h, 7), "#7a5a3c", Mx(V(0, h / 2, 0), E()), 0.15, seed));
      else parts.push(Mo.part(new THREE.BoxGeometry(0.9, h, 0.55), "#8f8a80", Mx(V(0, h / 2, 0), E(0, 0, 0.02)), 0.2, seed));
      parts.push(...stoneRing(1.1, 6, 0.22, seed + 3));
      break;
    }
    case "field": {
      const growth = Number(s.props.growth ?? 0);
      parts.push(Mo.part(new THREE.PlaneGeometry(6, 5, 6, 5), "#7a5d3e", Mx(V(0, 0.05, 0), E(-Math.PI / 2)), 0.12, seed));
      for (let row = 0; row < 6; row++) parts.push(Mo.part(new THREE.BoxGeometry(5.6, 0.08, 0.22), "#6a4f33", Mx(V(0, 0.08, -2 + row * 0.8), E())));
      if (done >= 1 && growth > 0.02) {
        const crop = growth >= 1 ? "#d9bb62" : growth > 0.6 ? "#a8b05a" : "#7fae55";
        const h = 0.15 + growth * 0.85;
        for (let row = 0; row < 6; row++)
          for (let k = 0; k < 9; k++) parts.push(Mo.part(new THREE.ConeGeometry(0.09, h, 3), crop, Mx(V(-2.6 + k * 0.65, h / 2 + 0.06, -2 + row * 0.8), E(0, k, 0)), 0.2, seed + row * 9 + k));
      }
      break;
    }
    case "bench": {
      parts.push(Mo.part(new THREE.CylinderGeometry(0.22, 0.22, 2, 7), "#7d5d3e", Mx(V(0, 0.42, 0), E(0, 0, Math.PI / 2)), 0.1, seed));
      parts.push(Mo.part(new THREE.DodecahedronGeometry(0.28, 0), "#8f8a80", Mx(V(-0.75, 0.15, 0), E())));
      parts.push(Mo.part(new THREE.DodecahedronGeometry(0.28, 0), "#8f8a80", Mx(V(0.75, 0.15, 0), E())));
      break;
    }
    case "marker": {
      parts.push(poleAB(V(0, 0, 0), V(0, 1.6, 0), 0.07, "#7a5a3c"));
      parts.push(Mo.part(new THREE.BoxGeometry(0.18, 0.12, 0.18), "#b5562e", Mx(V(0, 1.45, 0), E())));
      break;
    }
    case "mystery": {
      parts.push(Mo.part(new THREE.BoxGeometry(0.9, 2.6, 0.35), "#1d1f26", Mx(V(0, 1.3, 0), E(0, 0, 0))));
      break;
    }
    default:
      parts.push(...stoneRing(0.6, 5, 0.2, seed));
  }
  // Unfinished work: a small pile of gathered materials beside it.
  if (s.state === "building") parts.push(Mo.rocks("#8a7a5c", 3, 0.2, seed + 50).translate(1.6, 0, 1.2));
  const g = Mo.merge(parts);
  if (ruined) {
    const c = g.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * 0.6, c.getY(i) * 0.6, c.getZ(i) * 0.6);
  }
  return g;
}

export function Structures({ terrain }: { terrain: Terrain }) {
  const structures = useWorld((s) => s.structures);
  return (
    <group>
      {structures.map((s) => (
        <StructureView key={s.id} s={s} terrain={terrain} />
      ))}
    </group>
  );
}

function StructureView({ s, terrain }: { s: Structure; terrain: Terrain }) {
  const geo = useMemo(() => buildGeometry(s), [s]);
  const y = terrain.heightAt(s.x, s.z);
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    useWorld.getState().set({ inspect: { kind: "structure", id: s.id, x: s.x, z: s.z }, selected: null, following: false });
  };
  const lit = s.form === "fire" && s.state === "complete" && !!s.props.lit;
  return (
    <group position={[s.x, y - 0.02, s.z]} rotation={[0, s.rot, 0]}>
      <mesh geometry={geo} material={plainMaterial} castShadow receiveShadow onClick={onClick} />
      {lit && <Flame seed={s.id} />}
      {s.form === "mystery" && <MysteryGlow />}
    </group>
  );
}

const flameMat = new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
const flameMat2 = new THREE.MeshBasicMaterial({ color: "#ff6a1a", transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });

function Flame({ seed }: { seed: number }) {
  const light = useRef<THREE.PointLight>(null);
  const f1 = useRef<THREE.Mesh>(null);
  const f2 = useRef<THREE.Mesh>(null);
  const embers = useRef<THREE.Points>(null);
  const emberGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(30 * 3);
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, []);
  useFrame((st) => {
    const t = st.clock.elapsedTime + seed;
    const fl = 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 23.7) * 0.06 + Math.sin(t * 5.3) * 0.05;
    const s = useWorld.getState();
    const a = atmosphere(s.simNow(), s.world?.weather);
    if (light.current) light.current.intensity = (6 + a.night * 26) * fl;
    if (f1.current) {
      f1.current.scale.set(1, fl * 1.1, 1);
      f1.current.rotation.y = t * 2;
    }
    if (f2.current) {
      f2.current.scale.set(0.9, 0.7 + Math.sin(t * 9) * 0.12, 0.9);
      f2.current.rotation.y = -t * 3;
    }
    if (embers.current) {
      const p = emberGeo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < 30; i++) {
        const life = (t * 0.45 + i / 30) % 1;
        const r = mulberry32(i * 13 + Math.floor(t * 0.45 + i / 30));
        p.setXYZ(i, (r() - 0.5) * 0.5 + Math.sin(t + i) * 0.1 * life, 0.4 + life * 3.2, (r() - 0.5) * 0.5);
      }
      p.needsUpdate = true;
    }
  });
  return (
    <group>
      <pointLight ref={light} position={[0, 1.1, 0]} color="#ff9a4a" distance={22} decay={1.6} castShadow={false} />
      <mesh ref={f1} material={flameMat} position={[0, 0.55, 0]}>
        <coneGeometry args={[0.28, 0.9, 7]} />
      </mesh>
      <mesh ref={f2} material={flameMat2} position={[0.05, 0.42, 0.02]}>
        <coneGeometry args={[0.36, 0.6, 6]} />
      </mesh>
      <points ref={embers} geometry={emberGeo}>
        <pointsMaterial color="#ffb060" size={0.07} transparent opacity={0.8} blending={THREE.AdditiveBlending} depthWrite={false} />
      </points>
    </group>
  );
}

function MysteryGlow() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((st) => {
    if (ref.current) (ref.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(st.clock.elapsedTime * 1.3) * 0.15;
  });
  return (
    <mesh ref={ref} position={[0, 1.3, 0]}>
      <boxGeometry args={[1.0, 2.75, 0.45]} />
      <meshBasicMaterial color="#8fd0ff" transparent opacity={0.3} blending={THREE.AdditiveBlending} depthWrite={false} />
    </mesh>
  );
}
