"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { mulberry32 } from "@/lib/shared/rng";
import { REGION_SIZE } from "@/lib/shared/terrain";
import { useWorld } from "@/lib/client/world-store";
import { atmosphere } from "./atmosphere";

/** Soft, drifting cumulus built from flattened blobs; cover follows the real weather. */
export function Clouds() {
  const N = 26;
  const geo = useMemo(() => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    return g;
  }, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, transparent: true, opacity: 0.92, depthWrite: false, flatShading: false }), []);
  const ref = useRef<THREE.InstancedMesh>(null);
  const clouds = useMemo(() => {
    const r = mulberry32(7);
    return Array.from({ length: N }, (_, i) => {
      const puffs = Array.from({ length: 5 }, () => ({ dx: (r() - 0.5) * 34, dy: r() * 6, dz: (r() - 0.5) * 18, s: 8 + r() * 9 }));
      return { x: r() * REGION_SIZE * 2.2 - REGION_SIZE * 0.6, z: r() * REGION_SIZE * 2.2 - REGION_SIZE * 0.6, y: 120 + r() * 50, threshold: i / N, puffs };
    });
  }, []);
  const count = N * 5;
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() }), []);
  const cover = useRef(0.3);
  useFrame((st, dt) => {
    const s = useWorld.getState();
    const w = s.world?.weather;
    const a = atmosphere(s.simNow(), w);
    cover.current += ((w?.cloud ?? 0.3) - cover.current) * Math.min(1, dt * 0.3);
    const wind = 0.6 + (w?.wind ?? 0.3) * 4;
    const t = st.clock.elapsedTime;
    const mesh = ref.current;
    if (!mesh) return;
    let k = 0;
    const gloom = Math.min(1, cover.current * 1.1);
    mat.color.setRGB(1, 1, 1).lerp(new THREE.Color("#8c949c"), Math.max(0, gloom - 0.4) * 1.2).multiplyScalar(0.35 + (1 - a.night) * 0.65);
    mat.color.lerp(a.skyHorizon, 0.15);
    for (const c of clouds) {
      const vis = Math.min(1, Math.max(0, (cover.current - c.threshold) * 4 + 0.15));
      const span = REGION_SIZE * 2.4;
      const x = ((((c.x + t * wind) % span) + span) % span) - REGION_SIZE * 0.7;
      for (const p of c.puffs) {
        const sc = p.s * vis * (1 + gloom * 0.4);
        tmp.m.compose(tmp.p.set(x + p.dx, c.y + p.dy - gloom * 25, c.z + p.dz), tmp.q, tmp.s.set(sc * 1.4, sc * 0.55, sc));
        mesh.setMatrixAt(k++, tmp.m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, count]} frustumCulled={false} castShadow />;
}

/** Rain or snow falling around the camera (wrapped in a shader so it never pops). */
const precipVert = `
attribute float top; attribute float len;
uniform float uOff; uniform float uSlant; uniform vec3 uBase;
void main() {
  float y = mod(top - uOff, 70.0);
  vec3 p = vec3(position.x + uSlant * (y + len) * 0.3, y - len, position.z);
  vec4 mv = modelViewMatrix * vec4(p + uBase, 1.0);
  gl_PointSize = 3.0 * (30.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const precipFrag = `uniform vec3 uColor; uniform float uOpacity; void main(){ gl_FragColor = vec4(uColor, uOpacity); }`;

export function Precipitation() {
  const { camera } = useThree();
  const N = 2600;
  const make = (segments: boolean) => {
    const g = new THREE.BufferGeometry();
    const per = segments ? 2 : 1;
    const p = new Float32Array(N * per * 3);
    const top = new Float32Array(N * per);
    const len = new Float32Array(N * per);
    const r = mulberry32(segments ? 3 : 5);
    for (let i = 0; i < N; i++) {
      const x = (r() - 0.5) * 120;
      const z = (r() - 0.5) * 120;
      const y = r() * 70;
      for (let k = 0; k < per; k++) {
        p.set([x, 0, z], (i * per + k) * 3);
        top[i * per + k] = y;
        len[i * per + k] = k * 0.9;
      }
    }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("top", new THREE.BufferAttribute(top, 1));
    g.setAttribute("len", new THREE.BufferAttribute(len, 1));
    return g;
  };
  const rainGeo = useMemo(() => make(true), []); // eslint-disable-line react-hooks/exhaustive-deps
  const snowGeo = useMemo(() => make(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const mk = (color: string) =>
    new THREE.ShaderMaterial({ vertexShader: precipVert, fragmentShader: precipFrag, transparent: true, depthWrite: false, uniforms: { uOff: { value: 0 }, uSlant: { value: 0 }, uBase: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.5 } } });
  const rainMat = useMemo(() => mk("#c8d6e4"), []); // eslint-disable-line react-hooks/exhaustive-deps
  const snowMat = useMemo(() => mk("#ffffff"), []); // eslint-disable-line react-hooks/exhaustive-deps
  const rain = useRef<THREE.LineSegments>(null);
  const snow = useRef<THREE.Points>(null);
  const off = useRef({ r: 0, s: 0 });
  useFrame((_, dt) => {
    const w = useWorld.getState().world?.weather;
    const isSnow = w?.kind === "snow";
    const amount = w?.rain ?? 0;
    off.current.r += dt * 26;
    off.current.s += dt * 2.2;
    const base = new THREE.Vector3(Math.round(camera.position.x / 4) * 4, camera.position.y - 40, Math.round(camera.position.z / 4) * 4);
    if (rain.current) {
      rain.current.visible = !isSnow && amount > 0.05;
      rainMat.uniforms.uOff.value = off.current.r;
      rainMat.uniforms.uBase.value.copy(base);
      rainMat.uniforms.uSlant.value = (w?.wind ?? 0) * 0.4;
      rainMat.uniforms.uOpacity.value = Math.min(0.5, amount * 0.6);
      rainGeo.setDrawRange(0, Math.floor(N * 2 * Math.min(1, amount * 1.3)));
    }
    if (snow.current) {
      snow.current.visible = isSnow;
      snowMat.uniforms.uOff.value = off.current.s;
      snowMat.uniforms.uBase.value.copy(base);
      snowMat.uniforms.uSlant.value = (w?.wind ?? 0) * 0.3;
      snowMat.uniforms.uOpacity.value = 0.85;
    }
  });
  return (
    <>
      <lineSegments ref={rain} geometry={rainGeo} material={rainMat} frustumCulled={false} />
      <points ref={snow} geometry={snowGeo} material={snowMat} frustumCulled={false} />
    </>
  );
}
