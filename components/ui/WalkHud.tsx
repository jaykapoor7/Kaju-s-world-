"use client";
// Controls while the creator walks in the world: a joystick on touch screens,
// and ways to appear, speak aloud and hand gifts to beings nearby.

import { useEffect, useRef, useState } from "react";
import { useWorld, creatorCall, type PubAgent } from "@/lib/client/world-store";
import { livePos, walkInput, walker, cameraState, placeWalkerNear } from "@/lib/client/walk";
import { agentLabel, itemLabel } from "@/lib/client/labels";
import { ITEMS } from "@/lib/shared/rules";
import { useToast } from "./KajuApp";
import { Portrait } from "./FollowPanel";

const EARSHOT = 22;

export function startWalking() {
  const s = useWorld.getState();
  const sel = s.selected ? s.agents.find((a) => a.id === s.selected) : null;
  const p = sel ? livePos.get(sel.id) ?? sel : null;
  if (p) placeWalkerNear(p.x, p.z, 7);
  else {
    walker.x = cameraState.x;
    walker.z = cameraState.z;
    walker.yaw = cameraState.yaw;
  }
  walker.pitch = 0.18;
  const narrow = window.innerWidth <= 720;
  s.set({ walk: { visible: false }, following: false, inspect: null, selected: narrow ? null : s.selected, ui: { ...s.ui, panel: null } });
}

function useNearby() {
  const agents = useWorld((s) => s.agents);
  const [near, setNear] = useState<(PubAgent & { d: number })[]>([]);
  useEffect(() => {
    const t = setInterval(() => {
      const out = agents
        .filter((a) => a.status !== "departed")
        .map((a) => {
          const p = livePos.get(a.id) ?? a;
          return { ...a, d: Math.hypot(p.x - walker.x, p.z - walker.z) };
        })
        .filter((a) => a.d < 45)
        .sort((p, q) => p.d - q.d);
      setNear((prev) => (prev.length === out.length && prev.every((p, i) => p.id === out[i].id && Math.abs(p.d - out[i].d) < 1) ? prev : out));
    }, 500);
    return () => clearInterval(t);
  }, [agents]);
  return near;
}

export function WalkHud() {
  const walk = useWorld((s) => s.walk)!;
  const creatorKey = useWorld((s) => s.creatorKey);
  const paused = useWorld((s) => s.world?.clock.paused);
  const toast = useToast((s) => s.show);
  const near = useNearby();
  const hearing = near.filter((a) => a.d < EARSHOT && a.status === "awake");
  const [mode, setMode] = useState<null | "speak" | "give">(null);
  const [to, setTo] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [item, setItem] = useState("berries");
  const [qty, setQty] = useState(3);
  const [busy, setBusy] = useState(false);
  const touch = typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);

  useEffect(() => {
    if (to && !hearing.some((a) => a.id === to)) setTo(null);
  }, [hearing, to]);

  const setVisible = (v: boolean) => {
    useWorld.getState().set({ walk: { visible: v } });
    toast(v ? "You are visible. Beings who can see you will notice." : "You walk unseen again.");
  };
  const leave = () => {
    useWorld.getState().set({ walk: null });
    walkInput.fx = walkInput.fz = 0;
  };
  const send = async () => {
    if (mode === "speak" && !text.trim()) return;
    if (mode === "give" && !to) return toast("Choose who to hand it to.");
    setBusy(true);
    try {
      const body = mode === "give" ? (text.trim() || `Here, ${itemLabel(item)} for you.`) : text.trim();
      await creatorCall("message", { to: to ? [to] : "all", channel: "spoken", body, items: mode === "give" ? { [item]: qty } : undefined });
      walker.said = { text: body, until: Date.now() + 10000 };
      setText("");
      setMode(null);
      toast(hearing.length ? (paused ? "Said. They will hear it when time flows again." : "Said aloud. Give them a moment to respond.") : "You speak, but no one is near enough to hear.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="walk-top glass">
        <span className={`dot ${walk.visible ? "" : "paused"}`} />
        <span>{walk.visible ? "Walking · visible to them" : "Walking · unseen"}</span>
        <span className="muted hide-narrow">{touch ? "· joystick to move, drag to look" : "· WASD to move · drag to look · Shift to run"}</span>
      </div>
      {touch && <Joystick />}
      <div className={`walk-bar glass ${mode ? "open" : ""}`}>
        {mode && (
          <div className="walk-compose">
            <div className="row" style={{ gap: 6 }}>
              <button className={`chip ${!to ? "sel" : ""}`} onClick={() => setTo(null)} disabled={mode === "give"}>
                {mode === "give" ? "Hand to…" : `Everyone near (${hearing.length})`}
              </button>
              {hearing.map((a) => (
                <button key={a.id} className={`chip ${to === a.id ? "sel" : ""}`} onClick={() => setTo(a.id)}>
                  <Portrait a={a} size={18} /> {agentLabel(a)}
                </button>
              ))}
            </div>
            {mode === "give" && (
              <div className="row" style={{ marginTop: 8 }}>
                <select className="field" style={{ flex: 1 }} value={item} onChange={(e) => setItem(e.target.value)}>
                  {Object.keys(ITEMS).map((k) => (
                    <option key={k} value={k}>
                      {itemLabel(k)}
                    </option>
                  ))}
                </select>
                <input className="field" style={{ width: 70 }} type="number" min={1} max={50} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(50, Number(e.target.value))))} />
              </div>
            )}
            <div className="row" style={{ marginTop: 8, flexWrap: "nowrap" }}>
              <input
                className="field"
                autoFocus
                placeholder={mode === "give" ? "Words as you hand it over (optional)" : to ? `Say to ${agentLabel(hearing.find((a) => a.id === to)!)}…` : "Say aloud…"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void send()}
              />
              <button className="btn primary" disabled={busy || (mode === "speak" && !text.trim())} onClick={send}>
                {mode === "give" ? "Give" : "Say"}
              </button>
            </div>
          </div>
        )}
        <div className="walk-actions">
          {creatorKey ? (
            <>
              <button className={`btn ${walk.visible ? "" : "primary"}`} onClick={() => setVisible(!walk.visible)}>
                {walk.visible ? "Fade from sight" : "Appear to them"}
              </button>
              <button className={`btn ${mode === "speak" ? "on" : ""}`} disabled={!walk.visible} onClick={() => setMode(mode === "speak" ? null : "speak")} title={walk.visible ? "" : "Appear first, so they can hear you"}>
                Speak
              </button>
              <button className={`btn ${mode === "give" ? "on" : ""}`} disabled={!walk.visible} onClick={() => setMode(mode === "give" ? null : "give")}>
                Give
              </button>
            </>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>Unlock creator powers (★) to appear and speak.</span>
          )}
          <button className="btn" onClick={leave}>
            Rise
          </button>
        </div>
        {walk.visible && (
          <div className="walk-near muted">
            {hearing.length ? `${hearing.length} within earshot: ${hearing.slice(0, 3).map(agentLabel).join(", ")}${hearing.length > 3 ? ` and ${hearing.length - 3} more` : ""}` : near.length ? `Nearest: ${agentLabel(near[0])}, ${Math.round(near[0].d)} m away` : "No one is nearby."}
          </div>
        )}
      </div>
    </>
  );
}

function Joystick() {
  const base = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const R = 46;
  const update = (e: React.PointerEvent) => {
    const b = base.current!.getBoundingClientRect();
    let dx = e.clientX - (b.left + b.width / 2);
    let dy = e.clientY - (b.top + b.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx = (dx / l) * R;
      dy = (dy / l) * R;
    }
    setThumb({ x: dx, y: dy });
    walkInput.fx = dx / R;
    walkInput.fz = -dy / R;
    walkInput.run = l > R * 1.25;
  };
  const end = () => {
    id.current = null;
    setThumb({ x: 0, y: 0 });
    walkInput.fx = walkInput.fz = 0;
    walkInput.run = false;
  };
  return (
    <div
      ref={base}
      className="joystick"
      onPointerDown={(e) => {
        id.current = e.pointerId;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => id.current === e.pointerId && update(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="joy-thumb" style={{ transform: `translate(${thumb.x}px, ${thumb.y}px)` }} />
    </div>
  );
}
