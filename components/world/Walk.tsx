"use client";
// Walking in the world as the creator: a third-person camera that follows a
// figure of soft golden light across the land. When the creator chooses to be
// seen, the engine is told where the figure stands and inhabitants nearby can
// see it and speak with it.

import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { REGION_SIZE, type Terrain } from "@/lib/shared/terrain";
import { useWorld } from "@/lib/client/world-store";
import { cameraState, walkInput, walker } from "@/lib/client/walk";

const keys = new Set<string>();

export function WalkRig({ terrain }: { terrain: Terrain }) {
  const walk = useWorld((s) => s.walk);
  const { camera, gl } = useThree();
  const camPos = useRef(new THREE.Vector3());
  const started = useRef(false);

  // Keyboard.
  useEffect(() => {
    if (!walk) return;
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      keys.add(e.key.toLowerCase());
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    const blur = () => keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      keys.clear();
    };
  }, [walk]);

  // Dragging on the land turns the view.
  useEffect(() => {
    if (!walk) return;
    const el = gl.domElement;
    const pts = new Map<number, { x: number; y: number }>();
    const down = (e: PointerEvent) => pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const k = e.pointerType === "touch" ? 0.007 : 0.005;
      walker.yaw -= (e.clientX - p.x) * k;
      walker.pitch = THREE.MathUtils.clamp(walker.pitch + (e.clientY - p.y) * k * 0.8, -0.35, 1.1);
      p.x = e.clientX;
      p.y = e.clientY;
    };
    const up = (e: PointerEvent) => pts.delete(e.pointerId);
    const wheel = (e: WheelEvent) => {
      walker.pitch = THREE.MathUtils.clamp(walker.pitch + e.deltaY * 0.0012, -0.35, 1.1);
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [walk, gl]);

  useEffect(() => {
    started.current = false;
  }, [walk]);

  useFrame((_, rawDt) => {
    if (!walk) return;
    const dt = Math.min(rawDt, 0.1);
    let fwd = walkInput.fz;
    let side = walkInput.fx;
    if (keys.has("w") || keys.has("arrowup")) fwd += 1;
    if (keys.has("s") || keys.has("arrowdown")) fwd -= 1;
    if (keys.has("d")) side += 1;
    if (keys.has("a")) side -= 1;
    if (keys.has("arrowleft") || keys.has("q")) walker.yaw += dt * 1.8;
    if (keys.has("arrowright") || keys.has("e")) walker.yaw -= dt * 1.8;
    const run = walkInput.run || keys.has("shift");
    const len = Math.hypot(fwd, side);
    if (len > 1) {
      fwd /= len;
      side /= len;
    }
    const sp = (run ? 9 : 4.2) * Math.min(1, len);
    const fx = -Math.sin(walker.yaw);
    const fz = -Math.cos(walker.yaw);
    const rx = Math.cos(walker.yaw);
    const rz = -Math.sin(walker.yaw);
    const nx = THREE.MathUtils.clamp(walker.x + (fx * fwd + rx * side) * sp * dt, 3, REGION_SIZE - 3);
    const nz = THREE.MathUtils.clamp(walker.z + (fz * fwd + rz * side) * sp * dt, 3, REGION_SIZE - 3);
    // Deep water stops the walker; they can wade along the edges.
    if (!terrain.isWater(nx, nz) || terrain.isWater(walker.x, walker.z)) {
      walker.x = nx;
      walker.z = nz;
    } else if (!terrain.isWater(nx, walker.z)) walker.x = nx;
    else if (!terrain.isWater(walker.x, nz)) walker.z = nz;
    walker.speed = sp;
    walker.y = terrain.heightAt(walker.x, walker.z);

    // Third-person camera, behind and a little above.
    const d = 6.2;
    const want = new THREE.Vector3(
      walker.x + Math.sin(walker.yaw) * d * Math.cos(walker.pitch),
      walker.y + 1.7 + d * Math.sin(walker.pitch),
      walker.z + Math.cos(walker.yaw) * d * Math.cos(walker.pitch),
    );
    const ground = terrain.heightAt(THREE.MathUtils.clamp(want.x, 0, REGION_SIZE), THREE.MathUtils.clamp(want.z, 0, REGION_SIZE));
    if (want.y < ground + 0.8) want.y = ground + 0.8;
    if (!started.current) {
      camPos.current.copy(camera.position);
      started.current = true;
    }
    camPos.current.lerp(want, 1 - Math.exp(-dt * 5));
    camera.position.copy(camPos.current);
    camera.lookAt(walker.x, walker.y + 1.5, walker.z);
    cameraState.x = walker.x;
    cameraState.z = walker.z;
    cameraState.yaw = walker.yaw;
    cameraState.dist = d;
  });

  return walk ? <CreatorFigure visible={walk.visible} /> : null;
}

/** The creator's figure: soft golden light, solid when seen, faint when unseen. */
function CreatorFigure({ visible }: { visible: boolean }) {
  const root = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const [said, setSaid] = useState<string | null>(null);
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#fff0c8", emissive: "#ffc965", emissiveIntensity: 0.85, roughness: 0.4, transparent: true, opacity: 0.95 }),
    [],
  );
  useEffect(() => {
    mat.opacity = visible ? 0.95 : 0.32;
    mat.emissiveIntensity = visible ? 0.9 : 0.45;
    mat.depthWrite = visible;
  }, [visible, mat]);
  useFrame(({ clock }) => {
    const g = root.current;
    if (!g) return;
    const t = clock.elapsedTime;
    g.position.set(walker.x, walker.y + 0.05 + Math.sin(t * 1.6) * 0.04, walker.z);
    g.rotation.y = walker.yaw;
    if (halo.current) halo.current.rotation.z = t * 0.6;
    const s = walker.said && walker.said.until > Date.now() ? walker.said.text : null;
    if (s !== said) setSaid(s);
  });
  return (
    <group ref={root}>
      <mesh material={mat} position={[0, 0.72, 0]} castShadow={visible}>
        <cylinderGeometry args={[0.2, 0.42, 1.44, 16]} />
      </mesh>
      <mesh material={mat} position={[0, 1.55, 0]} castShadow={visible}>
        <cylinderGeometry args={[0.11, 0.2, 0.3, 12]} />
      </mesh>
      <mesh material={mat} position={[0, 1.83, 0]} castShadow={visible}>
        <sphereGeometry args={[0.17, 16, 12]} />
      </mesh>
      <mesh ref={halo} position={[0, 2.12, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2, 0.018, 6, 28]} />
        <meshBasicMaterial color="#ffe7a3" transparent opacity={visible ? 0.9 : 0.35} />
      </mesh>
      {visible && <pointLight position={[0, 1.4, 0]} color="#ffd88a" intensity={5} distance={9} decay={2} />}
      {said && (
        <Html position={[0, 2.5, 0]} center zIndexRange={[9, 0]} style={{ pointerEvents: "none" }}>
          <div className="speech creator-speech">{said.length > 180 ? said.slice(0, 177) + "…" : said}</div>
        </Html>
      )}
    </group>
  );
}
