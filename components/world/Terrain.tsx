"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { createNoise2D } from "simplex-noise";
import { CELL, GRID, REGION_SIZE, type Terrain } from "@/lib/shared/terrain";
import { mulberry32 } from "@/lib/shared/rng";
import { useWorld } from "@/lib/client/world-store";
import { applyWear, baseColors, GROUND } from "./palette";
import type { ThreeEvent } from "@react-three/fiber";

export function TerrainMesh({ terrain }: { terrain: Terrain }) {
  const wearVersion = useWorld((s) => s.wearVersion);
  const { geo, base } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(GRID * GRID * 3);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        pos[k * 3] = i * CELL;
        pos[k * 3 + 1] = terrain.heights[k];
        pos[k * 3 + 2] = j * CELL;
      }
    const idx = new Uint32Array((GRID - 1) * (GRID - 1) * 6);
    let o = 0;
    for (let j = 0; j < GRID - 1; j++)
      for (let i = 0; i < GRID - 1; i++) {
        const a = j * GRID + i;
        const b = a + 1;
        const c = a + GRID;
        const d = c + 1;
        // Alternate the diagonal for a less regular look.
        if ((i + j) % 2) {
          idx.set([a, c, b, b, c, d], o);
        } else {
          idx.set([a, c, d, a, d, b], o);
        }
        o += 6;
      }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const base = baseColors(terrain);
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(base), 3));
    g.computeBoundingSphere();
    return { geo: g, base };
  }, [terrain]);

  useEffect(() => {
    const attr = geo.getAttribute("color") as THREE.BufferAttribute;
    applyWear(base, attr.array as Float32Array, useWorld.getState().wear);
    attr.needsUpdate = true;
  }, [wearVersion, geo, base]);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    useWorld.getState().set({ inspect: { kind: "point", x: e.point.x, z: e.point.z }, selected: null, following: false });
  };

  return (
    <mesh geometry={geo} receiveShadow castShadow onClick={onClick} name="terrain">
      <meshStandardMaterial vertexColors roughness={0.95} metalness={0} />
    </mesh>
  );
}

/** Low-detail land beyond the region's edge, fading into haze: the unexplored world. */
export function OuterLand({ terrain }: { terrain: Terrain }) {
  const geo = useMemo(() => {
    const inner = baseColors(terrain);
    const N = 120;
    const span = REGION_SIZE * 5;
    const off = -REGION_SIZE * 2;
    const noise = createNoise2D(mulberry32(terrain.seed ^ 0x51ed));
    const g = new THREE.PlaneGeometry(span, span, N, N);
    g.rotateX(-Math.PI / 2);
    g.translate(off + span / 2, 0, off + span / 2);
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const cx = Math.min(REGION_SIZE, Math.max(0, x));
      const cz = Math.min(REGION_SIZE, Math.max(0, z));
      const out = Math.hypot(x - cx, z - cz);
      const edgeH = terrain.heightAt(cx, cz);
      const ridge = 1 - Math.abs(noise(x / 260, z / 260));
      const hills = (noise(x / 120, z / 120) * 0.5 + 0.5) * 18 + ridge * ridge * 70;
      const blend = Math.min(1, out / 160);
      // The river leaves the known land to the south-east: keep a valley open for it.
      const ex = terrain.river[terrain.river.length - 1];
      const ex0 = terrain.river[terrain.river.length - 4];
      const dx = ex.x - ex0.x, dz = ex.z - ex0.z, dl = Math.hypot(dx, dz) || 1;
      const along = ((x - ex.x) * dx + (z - ex.z) * dz) / dl;
      const across = Math.abs(((x - ex.x) * dz - (z - ex.z) * dx) / dl);
      const valley = along > -60 ? Math.min(1, Math.max(0, (across - 30) / 160)) : 1;
      let h = edgeH * (1 - blend) + (hills * valley + Math.min(edgeH, 2) * (1 - valley)) * blend;
      const inside = x > 0.5 && x < REGION_SIZE - 0.5 && z > 0.5 && z < REGION_SIZE - 0.5;
      if (inside) h -= 6; // tuck under the detailed region; boundary vertices match it exactly
      // Far ocean on the south-east, where the river leaves.
      const sea = Math.min(1, Math.max(0, (x + z - REGION_SIZE * 2.9) / 300));
      h = h * (1 - sea) - sea * 6;
      pos.setY(i, h);
      col.copy(GROUND.foothill).lerp(GROUND.forest, Math.max(0, noise(x / 90 + 9, z / 90) * 0.7));
      // Continue the region's own colours across the seam, fading outward.
      const gi = Math.round((cx / REGION_SIZE) * (GRID - 1));
      const gj = Math.round((cz / REGION_SIZE) * (GRID - 1));
      const ki = (gj * GRID + gi) * 3;
      const edgeCol = new THREE.Color(inner[ki], inner[ki + 1], inner[ki + 2]);
      col.lerp(edgeCol, 1 - Math.min(1, out / 120));
      col.lerp(GROUND.rock, Math.min(1, Math.max(0, (h - 40) / 30)));
      col.lerp(GROUND.snow, Math.min(1, Math.max(0, (h - 70) / 15)));
      col.lerp(new THREE.Color("#3f6f8a"), sea);
      cols.set([col.r, col.g, col.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  }, [terrain]);
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial vertexColors roughness={1} />
    </mesh>
  );
}
