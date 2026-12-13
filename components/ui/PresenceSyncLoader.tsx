"use client";
import { useEffect } from "react";
import { useWorld, creatorCall } from "@/lib/client/world-store";
import { walker } from "@/lib/client/walk";

/** While the creator walks visibly, keep the engine told where they stand. */
export function PresenceSyncLoader() {
  useEffect(() => {
    let last = { x: -1, z: -1, t: 0 };
    const send = () => {
      if (!useWorld.getState().walk?.visible) return;
      const moved = Math.hypot(walker.x - last.x, walker.z - last.z) > 2;
      if (!moved && Date.now() - last.t < 40000) return;
      last = { x: walker.x, z: walker.z, t: Date.now() };
      void creatorCall("presence", { x: walker.x, z: walker.z, visible: true }).catch(() => {});
    };
    send();
    const t = setInterval(send, 3000);
    const bye = () => {
      const key = useWorld.getState().creatorKey ?? "";
      void fetch("/api/creator/presence", { method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-creator-key": key }, body: JSON.stringify({ world: useWorld.getState().worldId, visible: false }) });
    };
    window.addEventListener("pagehide", bye);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", bye);
      void creatorCall("presence", { visible: false }).catch(() => {});
    };
  }, []);
  return null;
}
