"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useWorld } from "@/lib/client/world-store";
import { atmosphere } from "./atmosphere";
import { mulberry32 } from "@/lib/shared/rng";

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // always at the far plane
}`;
const frag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uMoon; uniform float uNight;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHor, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  if (d.y < 0.0) col = mix(uHor, uHor * 0.75, clamp(-d.y * 4.0, 0.0, 1.0));
  float s = max(dot(d, normalize(uSun)), 0.0);
  col += uSunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.18 * (1.0 - uNight));
  float m = max(dot(d, normalize(uMoon)), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.9996, m) * 1.4 + pow(m, 60.0) * 0.08) * uNight;
  gl_FragColor = vec4(col, 1.0);
}`;

export function SkyDome() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color() }, uMoon: { value: new THREE.Vector3() }, uNight: { value: 0 } },
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  const { camera } = useThree();
  useFrame(() => {
    const s = useWorld.getState();
    const a = atmosphere(s.simNow(), s.world?.weather);
    mat.uniforms.uTop.value.copy(a.skyTop);
    mat.uniforms.uHor.value.copy(a.skyHorizon);
    mat.uniforms.uSun.value.copy(a.sunDir);
    mat.uniforms.uSunColor.value.copy(a.sunColor);
    mat.uniforms.uMoon.value.copy(a.moonDir);
    mat.uniforms.uNight.value = a.night;
    ref.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[1500, 32, 16]} />
    </mesh>
  );
}

export function Stars() {
  const geo = useMemo(() => {
    const r = mulberry32(99);
    const n = 1600;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1;
      const th = r() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.05;
      const rr = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * rr * 1300, y * 1300, Math.sin(th) * rr * 1300], i * 3);
      size[i] = 0.6 + r() * r() * 2.6;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("size", new THREE.BufferAttribute(size, 1));
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 } },
        vertexShader: `attribute float size; uniform float uTime; varying float vTw; void main(){ vTw = 0.7 + 0.3*sin(uTime*1.7 + position.x*0.37); vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size; gl_Position = projectionMatrix*mv; gl_Position.z = gl_Position.w*0.9999; }`,
        fragmentShader: `uniform float uAlpha; varying float vTw; void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(vec3(0.92,0.95,1.0), uAlpha*vTw*smoothstep(0.5,0.0,d)); }`,
      }),
    [],
  );
  const ref = useRef<THREE.Points>(null);
  const { camera } = useThree();
  useFrame((st) => {
    const s = useWorld.getState();
    const a = atmosphere(s.simNow(), s.world?.weather);
    mat.uniforms.uAlpha.value = a.stars;
    mat.uniforms.uTime.value = st.clock.elapsedTime;
    ref.current?.position.copy(camera.position);
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={-9} />;
}

export function Lights() {
  const sun = useRef<THREE.DirectionalLight>(null);
  const moon = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const { scene, camera } = useThree();
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const s = useWorld.getState();
    const a = atmosphere(s.simNow(), s.world?.weather);
    // Shadow frustum follows what the camera looks at.
    const look = new THREE.Vector3();
    camera.getWorldDirection(look);
    const focus = camera.position.clone().add(look.multiplyScalar(Math.min(220, Math.max(30, camera.position.y * 1.6))));
    target.position.set(focus.x, 0, focus.z);
    if (sun.current) {
      sun.current.position.copy(target.position).add(a.sunDir.clone().multiplyScalar(260));
      sun.current.color.copy(a.sunColor);
      sun.current.intensity = a.sunIntensity;
      sun.current.target = target;
      const span = Math.min(260, Math.max(70, camera.position.distanceTo(focus) * 1.1));
      const cam = sun.current.shadow.camera as THREE.OrthographicCamera;
      if (Math.abs(cam.right - span) > 5) {
        cam.left = -span;
        cam.right = span;
        cam.top = span;
        cam.bottom = -span;
        cam.updateProjectionMatrix();
      }
    }
    if (moon.current) {
      moon.current.position.copy(target.position).add(a.moonDir.clone().multiplyScalar(200));
      moon.current.intensity = a.night * 0.35;
      moon.current.target = target;
    }
    if (hemi.current) {
      hemi.current.color.copy(a.ambient);
      hemi.current.groundColor.set(a.night > 0.5 ? "#0b0f1a" : "#5a5238");
      hemi.current.intensity = a.ambientIntensity * 1.3;
    }
    const fog = scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.color.copy(a.fog);
      fog.density = a.fogDensity;
    }
  });
  return (
    <>
      <primitive object={target} />
      <hemisphereLight ref={hemi} />
      <directionalLight ref={sun} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.6} shadow-camera-near={1} shadow-camera-far={700} />
      <directionalLight ref={moon} color="#9fb4ff" />
    </>
  );
}
