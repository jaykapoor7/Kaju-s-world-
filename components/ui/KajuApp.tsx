"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { useWorld } from "@/lib/client/world-store";
import { agentLabel, ACTION_WORDS } from "@/lib/client/labels";
import { formatSimTime, partOfDay } from "@/lib/shared/types";
import { Minimap } from "./Minimap";
import { FollowPanel } from "./FollowPanel";
import { InspectCard } from "./Inspect";
import { GenesisVeil } from "./Genesis";
import { HistoryPanel, SocietyPanel, AboutPanel } from "./Panels";
import { SanctuaryPanel } from "./Sanctuary";
import { CreatorPanel, PlacementHandler } from "./Creator";
import { Icon } from "./Icon";
import { Ambience } from "./Ambience";
import { WalkHud, startWalking } from "./WalkHud";
import { PresenceSyncLoader } from "./PresenceSyncLoader";

const WorldScene = dynamic(() => import("../world/Scene").then((m) => m.WorldScene), { ssr: false });

export const useToast = create<{ msg: string | null; show: (m: string) => void }>((set) => ({
  msg: null,
  show: (m) => {
    set({ msg: m });
    setTimeout(() => set((s) => (s.msg === m ? { msg: null } : s)), 4200);
  },
}));

export function KajuApp() {
  const load = useWorld((s) => s.load);
  const loaded = useWorld((s) => s.loaded);
  const error = useWorld((s) => s.error);
  const world = useWorld((s) => s.world);
  const ui = useWorld((s) => s.ui);
  const selected = useWorld((s) => s.selected);
  const walk = useWorld((s) => s.walk);
  const toast = useToast((s) => s.msg);

  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("w") === "sandbox" ? "sandbox" : "genesis";
    void load(w);
    (window as unknown as { __kaju: typeof useWorld }).__kaju = useWorld; // handy for inspecting from the console
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,select")) return;
      const s = useWorld.getState();
      if (e.key === "h") s.setUi({ hidden: !s.ui.hidden });
      if (e.key === "Escape") s.set({ selected: null, following: false, inspect: null, ui: { ...s.ui, panel: null } });
      if (e.key === "g" && s.world?.status === "alive") (s.walk ? s.set({ walk: null }) : startWalking());
      if (e.key === "f") void toggleFullscreen();
      if (e.key === "m") s.setUi({ minimap: !s.ui.minimap });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <div className="stage">{world && <WorldScene />}</div>
      {!loaded && <Splash text="Opening a window…" />}
      {loaded && error && !world && <Splash text={`The world could not be reached: ${error}`} />}
      {world && !ui.hidden && (
        <>
          <Hud />
          {!walk && (!(selected || ui.panel) || !isNarrow()) ? <Population /> : null}
          {ui.minimap && !(walk && isNarrow()) && ui.panel !== "sanctuary" && ui.panel !== "society" && <Minimap shifted={!!selected || ui.panel === "history"} />}
          {walk && <WalkHud />}
          {selected && <FollowPanel key={selected} id={selected} />}
          <InspectCard />
          <PlacementHandler />
          {ui.panel === "history" && <HistoryPanel />}
          {ui.panel === "society" && <SocietyPanel />}
          {ui.panel === "sanctuary" && <SanctuaryPanel />}
          {ui.panel === "creator" && <CreatorPanel />}
          {ui.panel === "about" && <AboutPanel />}
        </>
      )}
      {world && ui.hidden && (
        <button className="icon-btn glass" style={{ position: "fixed", top: 12, right: 12, zIndex: 10, opacity: 0.55 }} onClick={() => useWorld.getState().setUi({ hidden: false })} title="Show interface (h)">
          <Icon name="eye" />
        </button>
      )}
      {world?.status === "unborn" && <GenesisVeil />}
      {ui.sound && <Ambience />}
      {walk?.visible && <PresenceSyncLoader />}
      {toast && <div className="toast glass">{toast}</div>}
    </>
  );
}

function Splash({ text }: { text: string }) {
  return (
    <div className="veil" style={{ background: "linear-gradient(180deg,#a9c4d6,#e9dcc3)" }}>
      <div className="genesis" style={{ color: "#3b3328" }}>
        <h1 style={{ fontSize: 40 }}>Kaju&apos;s World</h1>
        <p>{text}</p>
      </div>
    </div>
  );
}

const isNarrow = () => typeof window !== "undefined" && window.innerWidth <= 720;

async function toggleFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen?.().catch(() => {});
}

const WEATHER_WORDS: Record<string, string> = { clear: "Clear", cloudy: "Cloudy", overcast: "Overcast", rain: "Rain", storm: "Storm", fog: "Fog", snow: "Snow" };

function Hud() {
  const world = useWorld((s) => s.world)!;
  const ui = useWorld((s) => s.ui);
  const unread = useWorld((s) => s.unread);
  const creatorKey = useWorld((s) => s.creatorKey);
  const live = useWorld((s) => s.live);
  const walk = useWorld((s) => s.walk);
  const selected = useWorld((s) => s.selected);
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const sim = useWorld.getState().simNow();
  const stale = world.lastTickReal ? Date.now() - new Date(world.lastTickReal).getTime() > 5 * 60 * 1000 : true;
  const status = world.status !== "alive" ? "Awaiting Genesis" : world.clock.paused ? (world.pauseReason === "budget" ? "Resting until tomorrow (daily thinking budget reached)" : "Time is still") : stale ? "Heartbeat delayed" : `Living · ${world.clock.speed}×`;
  const dotClass = world.status !== "alive" || world.clock.paused ? "paused" : stale ? "off" : "";
  const toggle = (p: typeof ui.panel) => useWorld.getState().setUi({ panel: ui.panel === p ? null : p });
  return (
    <div className="hud-top">
      <div className="clock glass" onClick={() => toggle("about")} style={{ cursor: "pointer" }}>
        <div>
          <div className="world-name">
            {world.kind === "test" ? "Test world" : "Kaju's World"}
          </div>
          <div className="time">{world.status === "alive" ? <>{formatSimTime(sim)}<span className="hide-narrow"> · {partOfDay(sim)}</span></> : "Before the beginning"}</div>
        </div>
        <div className="sub">
          <span className={`dot ${dotClass}`} title={live ? "live connection" : "polling"} />
          <span>
            {status}
            {world.status === "alive" && <> · {WEATHER_WORDS[world.weather.kind] ?? world.weather.kind}</>}
          </span>
        </div>
      </div>
      {!(isNarrow() && (selected || ui.panel)) && <div className="toolbar glass">
        {world.status === "alive" && (
          <button className={`icon-btn ${walk ? "on" : ""}`} title="Walk in the world (g)" onClick={() => (walk ? useWorld.getState().set({ walk: null }) : startWalking())}>
            <Icon name="walk" />
          </button>
        )}
        <button className={`icon-btn ${ui.panel === "history" ? "on" : ""}`} title="History" onClick={() => toggle("history")}>
          <Icon name="scroll" />
        </button>
        <button className={`icon-btn ${ui.panel === "society" ? "on" : ""}`} title="Society" onClick={() => toggle("society")}>
          <Icon name="web" />
        </button>
        <button className={`icon-btn ${ui.panel === "sanctuary" ? "on" : ""}`} title="The Sanctuary" onClick={() => toggle("sanctuary")}>
          <Icon name="flame" />
          {creatorKey && unread > 0 && <span className="badge">{unread}</span>}
        </button>
        <button className={`icon-btn ${ui.panel === "creator" ? "on" : ""}`} title="Creator powers" onClick={() => toggle("creator")}>
          <Icon name="star" />
        </button>
        <button className={`icon-btn ${ui.minimap ? "on" : ""}`} title="Map (m)" onClick={() => useWorld.getState().setUi({ minimap: !ui.minimap })}>
          <Icon name="map" />
        </button>
        <button className={`icon-btn hide-narrow ${ui.sound ? "on" : ""}`} title="Ambient sound" onClick={() => useWorld.getState().setUi({ sound: !ui.sound })}>
          <Icon name={ui.sound ? "sound" : "mute"} />
        </button>
        <button className="icon-btn hide-narrow" title="Fullscreen (f)" onClick={() => void toggleFullscreen()}>
          <Icon name="expand" />
        </button>
        <button className="icon-btn" title="Hide interface (h)" onClick={() => useWorld.getState().setUi({ hidden: true })}>
          <Icon name="eyeoff" />
        </button>
      </div>}
    </div>
  );
}

function Population() {
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  const [open, setOpen] = useState(() => !isNarrow());
  if (!agents.length) return null;
  const alive = agents.filter((a) => a.status !== "departed");
  return (
    <div className="population">
      <button className="chip" onClick={() => setOpen(!open)} title="Inhabitants">
        <span style={{ padding: "0 4px" }}>{alive.length} {alive.length === 1 ? "being" : "beings"}</span>
      </button>
      {open &&
        alive.map((a) => (
          <button
            key={a.id}
            className={`chip ${selected === a.id ? "sel" : ""}`}
            onClick={() => {
              const s = useWorld.getState();
              s.set({ selected: a.id, following: true, inspect: null, flyTo: { x: a.x, z: a.z, dist: 26, t: Date.now() }, ui: { ...s.ui, tab: "now" } });
            }}
          >
            <span className="face" style={{ background: a.appearance.skin, borderColor: a.appearance.accent }} />
            <span>{agentLabel(a)}</span>
            <span className="act">{a.status === "asleep" ? "asleep" : a.action ? ACTION_WORDS[a.action.type] ?? a.action.type : "still"}</span>
          </button>
        ))}
    </div>
  );
}
