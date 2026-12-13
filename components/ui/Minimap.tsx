"use client";
import { useEffect, useMemo, useRef } from "react";
import { REGION_SIZE } from "@/lib/shared/terrain";
import { clientTerrain } from "@/lib/client/terrain-cache";
import { useWorld } from "@/lib/client/world-store";
import { baseColors } from "../world/palette";
import { GRID } from "@/lib/shared/terrain";
import { livePos } from "../world/Inhabitants";
import { cameraState } from "@/lib/client/walk";

const SIZE = 168;

export function Minimap({ shifted }: { shifted?: boolean }) {
  const seed = useWorld((s) => s.world?.seed);
  const ref = useRef<HTMLCanvasElement>(null);
  const bg = useMemo(() => {
    if (!seed || typeof document === "undefined") return null;
    const t = clientTerrain(seed);
    const cols = baseColors(t);
    const c = document.createElement("canvas");
    c.width = c.height = GRID;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(GRID, GRID);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const water = t.waterSurfaceAt((i * REGION_SIZE) / (GRID - 1), (j * REGION_SIZE) / (GRID - 1)) !== null;
        // Hill shading from the height gradient.
        const h = t.heights[k];
        const hx = t.heights[Math.min(GRID * GRID - 1, k + 1)] - h;
        const hz = t.heights[Math.min(GRID * GRID - 1, k + GRID)] - h;
        const shade = Math.max(0.6, Math.min(1.25, 1 - (hx + hz) * 0.12));
        const o = k * 4;
        if (water) {
          img.data[o] = 92;
          img.data[o + 1] = 150;
          img.data[o + 2] = 168;
        } else {
          img.data[o] = Math.min(255, cols[k * 3] * 255 * shade);
          img.data[o + 1] = Math.min(255, cols[k * 3 + 1] * 255 * shade);
          img.data[o + 2] = Math.min(255, cols[k * 3 + 2] * 255 * shade);
        }
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    return c;
  }, [seed]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const cv = ref.current;
      if (cv && bg) {
        const ctx = cv.getContext("2d")!;
        const dpr = window.devicePixelRatio || 1;
        if (cv.width !== SIZE * dpr) {
          cv.width = cv.height = SIZE * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.drawImage(bg, 0, 0, SIZE, SIZE);
        const k = SIZE / REGION_SIZE;
        const s = useWorld.getState();
        // Structures
        for (const st of s.structures) {
          ctx.fillStyle = st.form === "fire" && st.props.lit ? "#ff9a3a" : st.form === "mystery" ? "#6fd0ff" : "#5a4230";
          ctx.fillRect(st.x * k - 1.5, st.z * k - 1.5, 3, 3);
        }
        // Camera view direction
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 1.2;
        const cx = cameraState.x * k;
        const cz = cameraState.z * k;
        const r = Math.min(40, Math.max(6, cameraState.dist * k * 0.6));
        ctx.beginPath();
        ctx.moveTo(cx, cz);
        const va = Math.atan2(-Math.cos(cameraState.yaw), -Math.sin(cameraState.yaw));
        ctx.arc(cx, cz, r, va - 0.45, va + 0.45);
        ctx.closePath();
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fill();
        ctx.stroke();
        // Inhabitants
        for (const a of s.agents) {
          if (a.status === "departed") continue;
          const p = livePos.get(a.id) ?? { x: a.x, z: a.z };
          ctx.beginPath();
          ctx.arc(p.x * k, p.z * k, a.id === s.selected ? 4 : 2.8, 0, Math.PI * 2);
          ctx.fillStyle = a.appearance.accent;
          ctx.fill();
          ctx.strokeStyle = a.id === s.selected ? "#fff3c4" : "rgba(255,255,255,0.85)";
          ctx.lineWidth = a.id === s.selected ? 2 : 1;
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bg]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * REGION_SIZE;
    const z = ((e.clientY - r.top) / r.height) * REGION_SIZE;
    useWorld.getState().set({ following: false, flyTo: { x, z, t: Date.now() } });
  };
  return (
    <div className={`minimap glass ${shifted ? "shifted" : ""}`}>
      <div className="mm-head">
        <span>The valley</span>
        <span>N ↑</span>
      </div>
      <canvas ref={ref} style={{ width: SIZE, height: SIZE }} onClick={onClick} />
    </div>
  );
}
