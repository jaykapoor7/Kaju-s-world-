"use client";
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { CELL, GRID, type Terrain } from "@/lib/shared/terrain";
import { useWorld } from "@/lib/client/world-store";
import { atmosphere } from "./atmosphere";

const vert = /* glsl */ `
attribute float depth;
attribute vec2 flow;
varying float vDepth;
varying vec3 vWorld;
varying vec2 vFlow;
varying float vFogDepth;
void main() {
  vDepth = depth;
  vFlow = flow;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mv = viewMatrix * w;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uSun; uniform vec3 uSunColor; uniform float uSunI;
uniform vec3 uSkyTop; uniform vec3 uSkyHor;
uniform vec3 uFogColor; uniform float uFogDensity;
uniform float uNight; uniform float uRain;
varying float vDepth; varying vec3 vWorld; varying vec2 vFlow; varying float vFogDepth;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
vec2 grad(vec2 p){ float e=0.08; return vec2(noise(p+vec2(e,0))-noise(p-vec2(e,0)), noise(p+vec2(0,e))-noise(p-vec2(0,e)))/(2.0*e); }

void main() {
  if (vDepth < 0.0) discard;
  vec2 p = vWorld.xz;
  vec2 drift = vFlow * uTime * 0.9;
  vec2 g = grad(p * 0.35 - drift * 0.35 + uTime * 0.05) * 0.6 + grad(p * 0.9 + vec2(uTime * 0.11, -uTime * 0.07) - drift) * 0.35;
  g += grad(p * 3.0 + uTime * 0.6) * uRain * 0.5;
  vec3 n = normalize(vec3(-g.x * 0.25, 1.0, -g.y * 0.25));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 refl = mix(uSkyHor, uSkyTop, clamp(reflect(-v, n).y * 1.5, 0.0, 1.0));
  float d = clamp(vDepth / 2.4, 0.0, 1.0);
  vec3 shallow = vec3(0.36, 0.68, 0.66);
  vec3 deep = vec3(0.08, 0.27, 0.40);
  vec3 body = mix(shallow, deep, d) * mix(1.0, 0.25, uNight);
  vec3 col = mix(body, refl, 0.15 + fres * 0.55);
  vec3 h = normalize(normalize(uSun) + v);
  float spec = pow(max(dot(n, h), 0.0), 220.0) * uSunI * 1.6;
  col += uSunColor * spec;
  // Soft foam along the shore.
  float foam = smoothstep(0.12, 0.0, vDepth) * (0.5 + 0.5 * noise(p * 2.2 + uTime * 0.4));
  col = mix(col, vec3(0.93, 0.96, 0.95) * mix(1.0, 0.3, uNight), foam * 0.45);
  float alpha = mix(0.3, 0.94, smoothstep(0.0, 1.6, vDepth)) + fres * 0.08;
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}`;

export function WaterMesh({ terrain }: { terrain: Terrain }) {
  const geo = useMemo(() => {
    const surf = new Float32Array(GRID * GRID).fill(NaN);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const s = terrain.waterSurfaceAt(i * CELL, j * CELL);
        if (s !== null) surf[j * GRID + i] = s;
      }
    // Dilate twice so the water surface meets the banks cleanly.
    for (let pass = 0; pass < 3; pass++) {
      const copy = surf.slice();
      for (let j = 0; j < GRID; j++)
        for (let i = 0; i < GRID; i++) {
          const k = j * GRID + i;
          if (!Number.isNaN(copy[k])) continue;
          let best = NaN;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
            const v = copy[jj * GRID + ii];
            if (!Number.isNaN(v) && (Number.isNaN(best) || v < best)) best = v;
          }
          if (!Number.isNaN(best)) surf[k] = best;
        }
    }
    // Flow direction from the river spline (lake is still).
    const flowAt = (x: number, z: number): [number, number] => {
      const { d, p } = terrain.riverDistance(x, z);
      const ld = Math.hypot(x - terrain.lake.x, z - terrain.lake.z);
      if (ld < terrain.lake.r * 1.2 || d > 14) return [0, 0];
      const i = terrain.river.indexOf(p);
      const q = terrain.river[Math.min(terrain.river.length - 1, i + 1)];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      const speed = 0.6 + (1 - Math.min(1, p.t)) * 1.2;
      return [(dx / l) * speed, (dz / l) * speed];
    };
    const pos: number[] = [];
    const depth: number[] = [];
    const flow: number[] = [];
    const map = new Int32Array(GRID * GRID).fill(-1);
    const idx: number[] = [];
    const vert = (k: number) => {
      if (map[k] >= 0) return map[k];
      const i = k % GRID;
      const j = Math.floor(k / GRID);
      const x = i * CELL;
      const z = j * CELL;
      map[k] = pos.length / 3;
      pos.push(x, surf[k], z);
      depth.push(surf[k] - terrain.heights[k]);
      const f = flowAt(x, z);
      flow.push(f[0], f[1]);
      return map[k];
    };
    for (let j = 0; j < GRID - 1; j++)
      for (let i = 0; i < GRID - 1; i++) {
        const a = j * GRID + i;
        const b = a + 1;
        const c = a + GRID;
        const d = c + 1;
        if ([a, b, c, d].some((k) => Number.isNaN(surf[k]))) continue;
        // Skip quads entirely above ground; the shader trims the rest smoothly.
        if ([a, b, c, d].every((k) => surf[k] < terrain.heights[k])) continue;
        idx.push(vert(a), vert(c), vert(b), vert(b), vert(c), vert(d));
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("depth", new THREE.Float32BufferAttribute(depth, 1));
    g.setAttribute("flow", new THREE.Float32BufferAttribute(flow, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }, [terrain]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uSun: { value: new THREE.Vector3(0, 1, 0) },
          uSunColor: { value: new THREE.Color() },
          uSunI: { value: 1 },
          uSkyTop: { value: new THREE.Color() },
          uSkyHor: { value: new THREE.Color() },
          uFogColor: { value: new THREE.Color() },
          uFogDensity: { value: 0.002 },
          uNight: { value: 0 },
          uRain: { value: 0 },
        },
      }),
    [],
  );
  useFrame((st) => {
    const s = useWorld.getState();
    const a = atmosphere(s.simNow(), s.world?.weather);
    const u = mat.uniforms;
    u.uTime.value = st.clock.elapsedTime;
    u.uSun.value.copy(a.sunDir);
    u.uSunColor.value.copy(a.sunColor);
    u.uSunI.value = a.sunIntensity;
    u.uSkyTop.value.copy(a.skyTop);
    u.uSkyHor.value.copy(a.skyHorizon);
    u.uFogColor.value.copy(a.fog);
    u.uFogDensity.value = a.fogDensity;
    u.uNight.value = a.night;
    u.uRain.value = s.world?.weather.rain ?? 0;
  });
  return <mesh geometry={geo} material={mat} renderOrder={2} />;
}
