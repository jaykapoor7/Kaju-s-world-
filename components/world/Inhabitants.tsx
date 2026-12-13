"use client";
import { Html } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Terrain } from "@/lib/shared/terrain";
import { positionOnPath } from "@/lib/shared/pathing";
import { useWorld, type PubAgent } from "@/lib/client/world-store";
import { agentLabel } from "@/lib/client/labels";

/** Where each inhabitant is drawn right now (shared with camera and minimap). */
import { livePos } from "@/lib/client/walk";
export { livePos };

export function targetPose(a: PubAgent, sim: number) {
  if (a.action?.path && a.action.path.pts.length > 1) {
    const p = positionOnPath(a.action.path, sim);
    return { x: p.x, z: p.z, heading: p.heading, moving: p.moving };
  }
  return { x: a.x, z: a.z, heading: a.heading, moving: false };
}

const WORK = new Set(["gather", "build", "work_on", "combine", "harvest", "decorate", "add_fuel", "deposit", "take", "inspect"]);
const SIT = new Set(["rest", "wait", "write_diary", "leave_note", "message_creator", "eat"]);

export function Inhabitants({ terrain }: { terrain: Terrain }) {
  const agents = useWorld((s) => s.agents);
  return (
    <group>
      {agents
        .filter((a) => a.status !== "departed")
        .map((a) => (
          <Being key={a.id} id={a.id} terrain={terrain} />
        ))}
    </group>
  );
}

function Being({ id, terrain }: { id: string; terrain: Terrain }) {
  const agent = useWorld((s) => s.agents.find((a) => a.id === id))!;
  const selected = useWorld((s) => s.selected === id);
  const walking = useWorld((s) => !!s.walk);
  const [hover, setHover] = useState(false);
  const ap = agent.appearance;
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const state = useRef({ x: agent.x, z: agent.z, h: agent.heading, init: false, walk: 0, lie: 0, sit: 0 });
  const [speech, setSpeech] = useState<string | null>(null);
  const [near, setNear] = useState(false);

  const mats = useMemo(
    () => ({
      skin: new THREE.MeshStandardMaterial({ color: ap.skin, roughness: 0.8 }),
      hair: new THREE.MeshStandardMaterial({ color: ap.hair, roughness: 0.9 }),
      cloth: new THREE.MeshStandardMaterial({ color: ap.cloth, roughness: 0.95 }),
      accent: new THREE.MeshStandardMaterial({ color: ap.accent, roughness: 0.85 }),
      dark: new THREE.MeshStandardMaterial({ color: "#3a2e25", roughness: 1 }),
    }),
    [ap.skin, ap.hair, ap.cloth, ap.accent],
  );
  const scale = ap.height / 1.75;
  const w = ap.build;

  useFrame((st, dt) => {
    const s = useWorld.getState();
    const a = s.agents.find((x) => x.id === id);
    if (!a || !root.current) return;
    const sim = s.simNow();
    const tp = targetPose(a, sim);
    const S = state.current;
    if (!S.init || Math.hypot(tp.x - S.x, tp.z - S.z) > 25) {
      S.x = tp.x;
      S.z = tp.z;
      S.h = tp.heading;
      S.init = true;
    }
    const k = 1 - Math.exp(-dt * 6);
    S.x += (tp.x - S.x) * k;
    S.z += (tp.z - S.z) * k;
    let dh = tp.heading - S.h;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    S.h += dh * k;
    const y = terrain.heightAt(S.x, S.z);
    const water = terrain.waterSurfaceAt(S.x, S.z);
    const gy = water !== null ? Math.max(y, water - 0.6) : y;
    root.current.position.set(S.x, gy, S.z);
    root.current.rotation.y = S.h;
    livePos.set(id, { x: S.x, y: gy, z: S.z, heading: S.h });

    const t = st.clock.elapsedTime;
    const asleep = a.status === "asleep" || a.status === "collapsed" || a.action?.type === "sleep";
    const working = !tp.moving && !!a.action && WORK.has(a.action.type);
    const sitting = !tp.moving && !!a.action && SIT.has(a.action.type);
    const speaking = !!a.speech && sim - a.speech.sim < 600;
    const drinking = !tp.moving && a.action?.type === "drink";
    S.walk += ((tp.moving ? 1 : 0) - S.walk) * k;
    S.lie += ((asleep ? 1 : 0) - S.lie) * (1 - Math.exp(-dt * 2));
    S.sit += ((sitting || drinking ? 1 : 0) - S.sit) * (1 - Math.exp(-dt * 3));

    // Limbs
    const ph = t * 7.5;
    const sw = Math.sin(ph) * 0.65 * S.walk;
    if (legL.current && legR.current) {
      legL.current.rotation.x = sw - S.sit * 1.35;
      legR.current.rotation.x = -sw - S.sit * 1.35;
    }
    if (armL.current && armR.current) {
      let al = -sw * 0.8;
      let ar = sw * 0.8;
      if (working) {
        ar = -1.1 + Math.sin(t * 5) * 0.6;
        al = -0.7 + Math.sin(t * 5 + 1) * 0.3;
      } else if (speaking) {
        ar = -0.5 + Math.sin(t * 3) * 0.35;
      } else if (drinking) {
        al = -1.4;
        ar = -1.4;
      } else if (!tp.moving) {
        al = Math.sin(t * 1.3) * 0.04;
        ar = -Math.sin(t * 1.3) * 0.04;
      }
      armL.current.rotation.x = al;
      armR.current.rotation.x = ar;
    }
    if (body.current) {
      const bob = Math.abs(Math.sin(ph)) * 0.05 * S.walk;
      const breathe = Math.sin(t * 1.6) * 0.008;
      body.current.position.y = bob + breathe - S.sit * 0.42;
      body.current.rotation.x = working ? 0.35 + Math.sin(t * 5) * 0.08 : drinking ? 0.6 : 0;
      // Lying down to sleep.
      body.current.rotation.z = S.lie * (Math.PI / 2);
      body.current.position.y -= S.lie * 0.62;
    }
    if (head.current) head.current.rotation.y = !tp.moving ? Math.sin(t * 0.4 + a.ordinal) * 0.35 : 0;
    if (ring.current) {
      ring.current.visible = selected || hover;
      ring.current.rotation.z = t * 0.6;
    }
    // Speech and proximity (only re-render React when these change).
    const text = speaking ? a.speech!.text : null;
    if (text !== speech) setSpeech(text);
    const camD = st.camera.position.distanceTo(root.current.position);
    const isNear = camD < 140;
    if (isNear !== near) setNear(isNear);
  });

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    const s = useWorld.getState();
    s.set({ selected: id, following: true, inspect: null, ui: { ...s.ui, tab: "now" } });
  };

  const hairGeo = (() => {
    switch (ap.hairStyle) {
      case "long":
        return (
          <>
            <mesh material={mats.hair} position={[0, 0.06, -0.02]} castShadow>
              <sphereGeometry args={[0.165, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
            </mesh>
            <mesh material={mats.hair} position={[0, -0.12, -0.09]} castShadow>
              <boxGeometry args={[0.28, 0.32, 0.08]} />
            </mesh>
          </>
        );
      case "tied":
        return (
          <>
            <mesh material={mats.hair} position={[0, 0.05, -0.01]}>
              <sphereGeometry args={[0.162, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
            </mesh>
            <mesh material={mats.hair} position={[0, 0.06, -0.19]}>
              <sphereGeometry args={[0.07, 8, 6]} />
            </mesh>
          </>
        );
      case "curly":
        return (
          <mesh material={mats.hair} position={[0, 0.07, -0.01]} scale={[1.12, 0.95, 1.1]}>
            <icosahedronGeometry args={[0.175, 1]} />
          </mesh>
        );
      case "shaved":
        return (
          <mesh material={mats.hair} position={[0, 0.04, 0]}>
            <sphereGeometry args={[0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          </mesh>
        );
      default:
        return (
          <mesh material={mats.hair} position={[0, 0.05, -0.01]}>
            <sphereGeometry args={[0.163, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
          </mesh>
        );
    }
  })();

  return (
    <group ref={root}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} visible={false}>
        <ringGeometry args={[0.55, 0.68, 28, 1, 0, Math.PI * 1.7]} />
        <meshBasicMaterial color={selected ? "#fff3c4" : "#ffffff"} transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <group scale={[scale * w, scale, scale * w]}>
        <group
          ref={body}
          onClick={onClick}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHover(true);
            document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => {
            setHover(false);
            document.body.style.cursor = "";
          }}
        >
          {/* legs */}
          <group ref={legL} position={[0.09, 0.82, 0]}>
            <mesh material={mats.cloth} position={[0, -0.38, 0]} castShadow>
              <capsuleGeometry args={[0.075, 0.62, 3, 6]} />
            </mesh>
            <mesh material={mats.dark} position={[0, -0.78, 0.04]}>
              <boxGeometry args={[0.1, 0.06, 0.18]} />
            </mesh>
          </group>
          <group ref={legR} position={[-0.09, 0.82, 0]}>
            <mesh material={mats.cloth} position={[0, -0.38, 0]} castShadow>
              <capsuleGeometry args={[0.075, 0.62, 3, 6]} />
            </mesh>
            <mesh material={mats.dark} position={[0, -0.78, 0.04]}>
              <boxGeometry args={[0.1, 0.06, 0.18]} />
            </mesh>
          </group>
          {/* torso: a simple tunic */}
          <mesh material={mats.cloth} position={[0, 1.12, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.25, 0.64, 10]} />
          </mesh>
          <mesh material={mats.accent} position={[0, 1.1, 0]} rotation={[0, 0, 0.5]}>
            <torusGeometry args={[0.235, 0.035, 5, 14]} />
          </mesh>
          <mesh material={mats.skin} position={[0, 1.47, 0]}>
            <cylinderGeometry args={[0.05, 0.06, 0.1, 6]} />
          </mesh>
          {/* arms */}
          <group ref={armL} position={[0.27, 1.38, 0]}>
            <mesh material={mats.cloth} position={[0, -0.14, 0]} castShadow>
              <capsuleGeometry args={[0.05, 0.2, 3, 6]} />
            </mesh>
            <mesh material={mats.skin} position={[0, -0.38, 0]}>
              <capsuleGeometry args={[0.045, 0.22, 3, 6]} />
            </mesh>
          </group>
          <group ref={armR} position={[-0.27, 1.38, 0]}>
            <mesh material={mats.cloth} position={[0, -0.14, 0]} castShadow>
              <capsuleGeometry args={[0.05, 0.2, 3, 6]} />
            </mesh>
            <mesh material={mats.skin} position={[0, -0.38, 0]}>
              <capsuleGeometry args={[0.045, 0.22, 3, 6]} />
            </mesh>
          </group>
          {/* head */}
          <group ref={head} position={[0, 1.66, 0]} scale={1.15}>
            <mesh material={mats.skin} castShadow>
              <sphereGeometry args={[0.15, 12, 10]} />
            </mesh>
            <mesh material={mats.dark} position={[0.05, 0.01, 0.135]}>
              <sphereGeometry args={[0.018, 5, 4]} />
            </mesh>
            <mesh material={mats.dark} position={[-0.05, 0.01, 0.135]}>
              <sphereGeometry args={[0.018, 5, 4]} />
            </mesh>
            {hairGeo}
          </group>
        </group>
      </group>
      {near && (speech || hover || selected) && (
        <Html position={[0, ap.height + 0.55, 0]} center distanceFactor={walking ? undefined : 18} zIndexRange={[9, 0]} style={{ pointerEvents: "none" }}>
          <div className="bubble-wrap">
            {(hover || selected) && <div className="name-tag">{agentLabel(agent)}</div>}
            {selected && !speech && agent.latestReflection && <div className="thought">{firstSentence(agent.latestReflection)}</div>}
            {speech && <div className="speech">{speech.length > 180 ? speech.slice(0, 177) + "…" : speech}</div>}
          </div>
        </Html>
      )}
    </group>
  );
}

function firstSentence(t: string) {
  const m = t.match(/^.{20,}?[.!?](\s|$)/);
  const out = (m ? m[0] : t).trim();
  return out.length > 150 ? out.slice(0, 147) + "…" : out;
}
