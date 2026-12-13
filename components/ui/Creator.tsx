"use client";
import { SheetHandle } from "./SheetHandle";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { useWorld, creatorCall } from "@/lib/client/world-store";
import { agentLabel, itemLabel, nodeLabel } from "@/lib/client/labels";
import { ITEM_KINDS, NODES } from "@/lib/shared/rules";
import { useToast } from "./KajuApp";

type Placing = { action: "resource" | "mystery" | "spawn" | "carry"; kind?: string; description?: string; name?: string; agent?: string; label?: string } | null;
export const usePlacing = create<{ mode: Placing; set: (m: Placing) => void }>((set) => ({ mode: null, set: (mode) => set({ mode }) }));

export function KeyEntry({ dark }: { dark?: boolean }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast((s) => s.show);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/creator/verify", { method: "POST", headers: { "x-creator-key": key.trim() }, body: "{}" });
      const d = await r.json();
      if (d.ok) {
        localStorage.setItem("kaju.creatorKey", key.trim());
        useWorld.getState().set({ creatorKey: key.trim() });
        toast("Welcome, creator.");
      } else toast("That key is not recognised.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row" style={{ justifyContent: "center" }}>
      <input className="field" style={{ maxWidth: 260, ...(dark ? {} : {}) }} type="password" placeholder="Creator key" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      <button className="btn primary" disabled={busy || !key.trim()} onClick={submit}>
        Unlock
      </button>
    </div>
  );
}

const SPEEDS = [1, 2, 4, 8, 12];
const WEATHERS = ["clear", "cloudy", "rain", "storm", "fog", "snow"];
const PLACEABLE = Object.keys(NODES).filter((k) => k !== "cave");

export function CreatorPanel() {
  const creatorKey = useWorld((s) => s.creatorKey);
  const world = useWorld((s) => s.world)!;
  const agents = useWorld((s) => s.agents);
  const usage = useWorld((s) => s.usage);
  const [tab, setTab] = useState("speak");
  const toast = useToast((s) => s.show);
  const placing = usePlacing();

  const close = () => useWorld.getState().setUi({ panel: null });
  return (
    <div className="panel left glass creator">
      <SheetHandle />
      <div className="panel-head">
        <div>
          <h2>Creator</h2>
          <div className="meta">Every intervention is real, and becomes part of history.</div>
        </div>
        <button className="close" onClick={close} style={{ color: "#b9b2a5" }}>
          ×
        </button>
      </div>
      {!creatorKey ? (
        <div className="panel-body">
          <p className="muted">Enter your creator key to use your powers. Anyone with the link can watch, but only you can intervene.</p>
          <KeyEntry />
        </div>
      ) : (
        <>
          <div className="tabs">
            {[
              ["speak", "Speak"],
              ["time", "Time & sky"],
              ["shape", "Shape the land"],
              ["beings", "Beings"],
              ["world", "World"],
            ].map(([k, l]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="panel-body">
            {tab === "speak" && <Speak />}
            {tab === "time" && (
              <>
                <div className="label">Time</div>
                <div className="row">
                  <button className="btn" onClick={() => creatorCall("clock", { paused: !world.clock.paused }).then(() => toast(world.clock.paused ? "Time flows again." : "Time is still.")).catch((e) => toast(e.message))}>
                    {world.clock.paused ? "Resume time" : "Pause time"}
                  </button>
                  {SPEEDS.map((s) => (
                    <button key={s} className={`btn ${world.clock.speed === s ? "primary" : ""}`} onClick={() => creatorCall("clock", { speed: s }).catch((e) => toast(e.message))}>
                      {s}×
                    </button>
                  ))}
                </div>
                <p className="muted" style={{ fontSize: 12 }}>
                  Faster time means more thinking per real hour. If the daily thinking budget would be exceeded the world slows itself, and pauses rather than inventing activity.
                </p>
                <div className="label">Weather (6 hours)</div>
                <div className="row">
                  {WEATHERS.map((w) => (
                    <button key={w} className="btn" onClick={() => creatorCall("weather", { kind: w, hours: 6 }).then(() => toast(`You called ${w} weather.`)).catch((e) => toast(e.message))}>
                      {w}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tab === "shape" && (
              <>
                <div className="label">Introduce a resource</div>
                <div className="row">
                  {PLACEABLE.map((k) => (
                    <button key={k} className="btn" onClick={() => placing.set({ action: "resource", kind: k })}>
                      {nodeLabel(k)}
                    </button>
                  ))}
                </div>
                <MysteryForm />
                <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>Terrain sculpting and new regions are planned (see docs/ROADMAP).</p>
              </>
            )}
            {tab === "beings" && <Beings />}
            {tab === "world" && (
              <>
                <div className="label">This world</div>
                <div className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
                  {world.kind === "canonical" ? "The canonical world." : "The disposable test world."} Seed {world.seed}. {agents.length} beings. {world.tickCount} heartbeats.
                  <br />
                  Thinking today: {usage ? `$${usage.costUsd.toFixed(3)} of $${usage.budgetUsd.toFixed(2)} (${usage.calls} calls)` : "—"}
                </div>
                <div className="label">Worlds</div>
                <div className="row">
                  <a className="btn" href="/">Canonical world</a>
                  <a className="btn" href="/?w=sandbox">Test world</a>
                </div>
                {world.kind === "test" && (
                  <>
                    <div className="label">Test world</div>
                    <button
                      className="btn"
                      onClick={() => {
                        if (confirm("Erase the test world completely?")) creatorCall("reset-sandbox", {}).then(() => location.reload()).catch((e) => toast(e.message));
                      }}
                    >
                      Erase test world
                    </button>
                  </>
                )}
                <div className="label">Creator key</div>
                <button
                  className="btn"
                  onClick={() => {
                    localStorage.removeItem("kaju.creatorKey");
                    useWorld.getState().set({ creatorKey: null });
                  }}
                >
                  Forget key on this device
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MysteryForm() {
  const [desc, setDesc] = useState("a smooth dark stone that hums faintly");
  const placing = usePlacing();
  return (
    <>
      <div className="label">Place a mysterious object</div>
      <input className="field" value={desc} onChange={(e) => setDesc(e.target.value)} />
      <button className="btn" style={{ marginTop: 6 }} onClick={() => placing.set({ action: "mystery", description: desc })}>
        Choose where…
      </button>
    </>
  );
}

function Beings() {
  const [name, setName] = useState("");
  const placing = usePlacing();
  return (
    <>
      <div className="label">Introduce a new being</div>
      <p className="muted" style={{ fontSize: 12.5 }}>They begin with the same foundation as everyone else: no personality, no purpose, no past.</p>
      <input className="field" placeholder="Name (optional; they may choose their own)" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn" style={{ marginTop: 6 }} onClick={() => placing.set({ action: "spawn", name: name.trim() || undefined })}>
        Choose where…
      </button>
    </>
  );
}

function Speak() {
  const agents = useWorld((s) => s.agents);
  const [to, setTo] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [channel, setChannel] = useState("message");
  const [gifts, setGifts] = useState<Record<string, number>>({});
  const [gift, setGift] = useState("berries");
  const [busy, setBusy] = useState(false);
  const toast = useToast((s) => s.show);
  const send = async () => {
    setBusy(true);
    try {
      await creatorCall("message", { to: to.length ? to : "all", body: text, channel: to.length ? channel : channel === "message" ? "announcement" : channel, items: gifts });
      setText("");
      setGifts({});
      toast("Sent. It reaches them at the next heartbeat.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="label">To</div>
      <div className="row">
        <button className={`btn ${to.length === 0 ? "primary" : ""}`} onClick={() => setTo([])}>
          Everyone
        </button>
        {agents.map((a) => (
          <button key={a.id} className={`btn ${to.includes(a.id) ? "primary" : ""}`} onClick={() => setTo(to.includes(a.id) ? to.filter((x) => x !== a.id) : [...to, a.id])}>
            {agentLabel(a)}
          </button>
        ))}
      </div>
      <div className="label">As</div>
      <div className="row">
        {["message", "letter", "blessing", "answer"].map((c) => (
          <button key={c} className={`btn ${channel === c ? "primary" : ""}`} onClick={() => setChannel(c)}>
            {c}
          </button>
        ))}
      </div>
      <textarea className="field" style={{ marginTop: 10 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your words…" />
      <div className="label">Gifts (optional)</div>
      <div className="row">
        <select className="field" style={{ width: "auto" }} value={gift} onChange={(e) => setGift(e.target.value)}>
          {ITEM_KINDS.map((k) => (
            <option key={k} value={k}>
              {itemLabel(k)}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => setGifts({ ...gifts, [gift]: (gifts[gift] ?? 0) + 1 })}>
          + add
        </button>
        {Object.entries(gifts).map(([k, n]) => (
          <span key={k} className="tag" style={{ cursor: "pointer" }} onClick={() => setGifts(Object.fromEntries(Object.entries(gifts).filter(([x]) => x !== k)))}>
            {n} {itemLabel(k)} ×
          </span>
        ))}
      </div>
      <button className="btn primary" style={{ marginTop: 12, width: "100%" }} disabled={busy || !text.trim()} onClick={send}>
        Send {to.length ? `to ${to.length}` : "to everyone"}
      </button>
    </>
  );
}

/** The next tap on the land carries out a chosen power there (always mounted). */
export function PlacementHandler() {
  const placing = usePlacing();
  const toast = useToast((s) => s.show);
  const inspect = useWorld((s) => s.inspect);
  useEffect(() => {
    const m = usePlacing.getState().mode;
    if (!m || !inspect) return;
    usePlacing.getState().set(null);
    const body: Record<string, unknown> = { x: inspect.x, z: inspect.z };
    if (m.action === "resource") body.kind = m.kind;
    if (m.action === "mystery") body.description = m.description;
    if (m.action === "spawn" && m.name) body.name = m.name;
    if (m.action === "carry") body.agent = m.agent;
    creatorCall(m.action, body)
      .then(() => toast(m.action === "spawn" ? "A new being has come into existence." : m.action === "carry" ? `You set ${m.label ?? "them"} down.` : "It is done."))
      .catch((e) => toast(e.message))
      .finally(() => useWorld.getState().set({ inspect: null }));
  }, [inspect, toast]);
  if (!placing.mode) return null;
  const what = placing.mode.action === "resource" ? nodeLabel(placing.mode.kind!) : placing.mode.action === "spawn" ? "a new being" : placing.mode.action === "carry" ? placing.mode.label ?? "them" : "the object";
  return (
    <div className="place-hint">
      Tap the land to {placing.mode.action === "carry" ? "set down" : "place"} {what} ·{" "}
      <a style={{ textDecoration: "underline", cursor: "pointer" }} onClick={() => placing.set(null)}>
        cancel
      </a>
    </div>
  );
}
