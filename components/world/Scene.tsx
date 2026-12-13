"use client";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { REGION_SIZE, type Terrain } from "@/lib/shared/terrain";
import { clientTerrain } from "@/lib/client/terrain-cache";
import { useWorld } from "@/lib/client/world-store";
import { Lights, SkyDome, Stars } from "./Sky";
import { OuterLand, TerrainMesh } from "./Terrain";
import { WaterMesh } from "./Water";
import { Animals, GroundCover, ResourceNodes, WindDriver } from "./Nature";
import { Inhabitants, livePos } from "./Inhabitants";
import { Structures } from "./Structures";
import { Clouds, Precipitation } from "./Weather";
import { WalkRig } from "./Walk";
import { cameraState, walker } from "@/lib/client/walk";

export { cameraState };

function CameraRig({ terrain }: { terrain: Terrain }) {
  const controls = useRef<OrbitImpl>(null);
  const { camera } = useThree();
  const fly = useRef<{ from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number } | null>(null);
  const lastFly = useRef(0);
  const walk = useWorld((s) => s.walk);
  const wasWalking = useRef(false);
  useEffect(() => {
    // Returning from a walk: hover just above where the walker stands.
    if (walk) {
      wasWalking.current = true;
      return;
    }
    if (!wasWalking.current || !controls.current) return;
    wasWalking.current = false;
    const c = controls.current;
    c.target.set(walker.x, walker.y + 1, walker.z);
    camera.position.set(walker.x + Math.sin(walker.yaw) * 30, walker.y + 22, walker.z + Math.cos(walker.yaw) * 30);
    c.update();
  }, [walk, camera]);
  useEffect(() => {
    // Open on a gentle aerial view over the valley, centred on the inhabitants if any exist.
    const s = useWorld.getState();
    const alive = s.agents.filter((a) => a.status !== "departed");
    const cx = alive.length ? alive.reduce((t, a) => t + a.x, 0) / alive.length : REGION_SIZE * 0.45;
    const cz = alive.length ? alive.reduce((t, a) => t + a.z, 0) / alive.length : REGION_SIZE * 0.5;
    const ty = terrain.heightAt(cx, cz);
    controls.current?.target.set(cx, ty, cz);
    camera.position.set(cx - 40, ty + (alive.length ? 70 : 190), cz + (alive.length ? 110 : 330));
    controls.current?.update();
  }, [camera, terrain]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const s = useWorld.getState();
    if (s.walk) return; // the walk rig drives the camera
    // Fly-to requests (minimap clicks, selecting from the list, inspecting history).
    if (s.flyTo && s.flyTo.t !== lastFly.current) {
      lastFly.current = s.flyTo.t;
      const y = terrain.heightAt(s.flyTo.x, s.flyTo.z);
      const to = new THREE.Vector3(s.flyTo.x, y, s.flyTo.z);
      const offset = camera.position.clone().sub(c.target);
      const want = s.flyTo.dist ?? Math.min(offset.length(), 90);
      offset.setLength(want);
      if (offset.y < want * 0.35) offset.y = want * 0.5;
      fly.current = { from: c.target.clone(), to, camFrom: camera.position.clone(), camTo: to.clone().add(offset), t: 0 };
    }
    if (fly.current) {
      const f = fly.current;
      f.t = Math.min(1, f.t + dt / 1.6);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      c.target.lerpVectors(f.from, f.to, e);
      camera.position.lerpVectors(f.camFrom, f.camTo, e);
      if (f.t >= 1) fly.current = null;
    } else if (s.following && s.selected) {
      const p = livePos.get(s.selected);
      if (p) {
        const want = new THREE.Vector3(p.x, p.y + 1.2, p.z);
        const delta = want.sub(c.target).multiplyScalar(1 - Math.exp(-dt * 3));
        c.target.add(delta);
        camera.position.add(delta);
      }
    }
    // Keep the camera above ground and the view within reach of the land.
    c.target.x = THREE.MathUtils.clamp(c.target.x, -60, REGION_SIZE + 60);
    c.target.z = THREE.MathUtils.clamp(c.target.z, -60, REGION_SIZE + 60);
    const ground = terrain.heightAt(THREE.MathUtils.clamp(camera.position.x, 0, REGION_SIZE), THREE.MathUtils.clamp(camera.position.z, 0, REGION_SIZE));
    if (camera.position.y < ground + 1.5) camera.position.y = ground + 1.5;
    c.update();
    cameraState.x = c.target.x;
    cameraState.z = c.target.z;
    cameraState.yaw = Math.atan2(camera.position.x - c.target.x, camera.position.z - c.target.z);
    cameraState.dist = camera.position.distanceTo(c.target);
  });
  return (
    <OrbitControls
      ref={controls as never}
      makeDefault
      enabled={!walk}
      enableDamping
      dampingFactor={0.08}
      minDistance={4}
      maxDistance={650}
      maxPolarAngle={Math.PI * 0.47}
      screenSpacePanning={false}
      zoomSpeed={0.9}
      onStart={() => {
        fly.current = null;
      }}
    />
  );
}

export function WorldScene() {
  const seed = useWorld((s) => s.world?.seed);
  const terrain = useMemo(() => (seed ? clientTerrain(seed) : null), [seed]);
  const mobile = typeof window !== "undefined" && (window.innerWidth < 820 || /Mobi|Android/i.test(navigator.userAgent));
  if (!terrain) return null;
  return (
    <Canvas
      shadows={{ type: THREE.PCFSoftShadowMap }}
      dpr={mobile ? [1, 1.5] : [1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 45, near: 0.5, far: 4000, position: [200, 200, 600] }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        scene.fog = new THREE.FogExp2("#cfe3ee", 0.0016);
      }}
      onPointerMissed={() => useWorld.getState().set({ inspect: null })}
    >
      <SkyDome />
      <Stars />
      <Lights />
      <WindDriver />
      <TerrainMesh terrain={terrain} />
      <OuterLand terrain={terrain} />
      <WaterMesh terrain={terrain} />
      <ResourceNodes terrain={terrain} />
      <Animals terrain={terrain} />
      <GroundCover terrain={terrain} density={mobile ? 0.45 : 1} />
      <Structures terrain={terrain} />
      <Inhabitants terrain={terrain} />
      <Clouds />
      <Precipitation />
      <CameraRig terrain={terrain} />
      <WalkRig terrain={terrain} />
    </Canvas>
  );
}
