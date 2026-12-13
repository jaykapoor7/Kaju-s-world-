"use client";
import { SheetHandle } from "./SheetHandle";
import { useEffect, useMemo, useState } from "react";
import { useWorld } from "@/lib/client/world-store";
import { agentLabel } from "@/lib/client/labels";
import { formatSimTime, simDayTime } from "@/lib/shared/types";
import { Portrait } from "./FollowPanel";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type D = Record<string, any>;

export function HistoryPanel() {
  const worldId = useWorld((s) => s.worldId);
  const [min, setMin] = useState(3);
  const [events, setEvents] = useState<D[] | null>(null);
  useEffect(() => {
    setEvents(null);
    fetch(`/api/history?w=${worldId}&min=${min}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setEvents(d.events ?? []));
  }, [worldId, min]);
  const byDay = useMemo(() => {
    const m = new Map<number, D[]>();
    for (const e of events ?? []) {
      const d = simDayTime(e.sim).day;
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(e);
    }
    return [...m.entries()];
  }, [events]);
  return (
    <div className="panel glass">
      <SheetHandle />
      <div className="panel-head">
        <div>
          <h2>History</h2>
          <div className="meta">The permanent record. Nothing here is invented.</div>
        </div>
        <button className="close" onClick={() => useWorld.getState().setUi({ panel: null })}>
          ×
        </button>
      </div>
      <div className="tabs">
        {[
          [5, "Turning points"],
          [4, "Significant"],
          [3, "Notable"],
          [2, "Everything"],
        ].map(([v, l]) => (
          <button key={v} className={min === v ? "on" : ""} onClick={() => setMin(v as number)}>
            {l}
          </button>
        ))}
      </div>
      <div className="panel-body">
        {!events && <div className="empty">Reading the record…</div>}
        {events && events.length === 0 && <div className="empty">Nothing has happened yet.</div>}
        {byDay.map(([day, list]) => (
          <div key={day}>
            <div className="timeline-day">Day {day}</div>
            {list.map((e) => (
              <div
                key={e.id}
                className={`entry sig-${e.significance}`}
                style={{ cursor: e.x != null ? "pointer" : "default" }}
                onClick={() => e.x != null && useWorld.getState().set({ following: false, flyTo: { x: e.x, z: e.z, dist: 40, t: Date.now() } })}
              >
                <div className="when">
                  <span>{formatSimTime(e.sim).split(", ")[1]}</span>
                  <span className="tag">{String(e.type).replace(/_/g, " ")}</span>
                </div>
                <div>{e.summary}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SocietyPanel() {
  const worldId = useWorld((s) => s.worldId);
  const [d, setD] = useState<D | null>(null);
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [hist, setHist] = useState<D[] | null>(null);
  useEffect(() => {
    fetch(`/api/society?w=${worldId}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setD);
  }, [worldId]);
  useEffect(() => {
    if (!pair) return;
    setHist(null);
    fetch(`/api/society?w=${worldId}&a=${pair[0]}&b=${pair[1]}`)
      .then((r) => r.json())
      .then((x) => setHist(x.history));
  }, [pair, worldId]);
  const layout = useMemo(() => {
    if (!d) return null;
    const agents: D[] = d.agents;
    // Force-directed layout, seeded by their real positions in the valley.
    const pos = new Map<string, { x: number; y: number; vx: number; vy: number }>();
    agents.forEach((a, i) => pos.set(a.id, { x: 300 + Math.cos(i * 2.4) * 140, y: 210 + Math.sin(i * 2.4) * 140, vx: 0, vy: 0 }));
    const edges = new Map<string, { a: string; b: string; w: number; aff: number }>();
    for (const r of d.relationships as D[]) {
      const k = [r.agent_id, r.other_id].sort().join(":");
      const e = edges.get(k) ?? { a: r.agent_id, b: r.other_id, w: 0, aff: 0 };
      e.w = Math.max(e.w, r.familiarity);
      e.aff += r.affinity / 2;
      edges.set(k, e);
    }
    for (let it = 0; it < 300; it++) {
      for (const a of pos.values())
        for (const b of pos.values()) {
          if (a === b) continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = Math.max(100, dx * dx + dy * dy);
          a.vx += (dx / d2) * 900;
          a.vy += (dy / d2) * 900;
        }
      for (const e of edges.values()) {
        const a = pos.get(e.a);
        const b = pos.get(e.b);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const f = 0.004 * (0.3 + e.w);
        a.vx += dx * f;
        a.vy += dy * f;
        b.vx -= dx * f;
        b.vy -= dy * f;
      }
      for (const p of pos.values()) {
        p.vx += (300 - p.x) * 0.002;
        p.vy += (210 - p.y) * 0.002;
        p.x += p.vx * 0.5;
        p.y += p.vy * 0.5;
        p.vx *= 0.6;
        p.vy *= 0.6;
        p.x = Math.max(30, Math.min(570, p.x));
        p.y = Math.max(30, Math.min(390, p.y));
      }
    }
    return { agents, pos, edges: [...edges.values()] };
  }, [d]);
  const nameOf = (id: string) => {
    const a = d?.agents.find((x: D) => x.id === id) as { name: string | null; ordinal: number } | undefined;
    return a ? agentLabel(a) : "?";
  };
  return (
    <div className="panel glass wide society">
      <SheetHandle />
      <div className="panel-head">
        <div>
          <h2>Society</h2>
          <div className="meta">Relationships formed through real encounters. Select a line to see what shaped it.</div>
        </div>
        <button className="close" onClick={() => useWorld.getState().setUi({ panel: null })}>
          ×
        </button>
      </div>
      <div className="panel-body">
        {!layout && <div className="empty">Mapping who knows whom…</div>}
        {layout && (
          <svg viewBox="0 0 600 420">
            {layout.edges.map((e) => {
              const a = layout.pos.get(e.a)!;
              const b = layout.pos.get(e.b)!;
              const on = pair && ((pair[0] === e.a && pair[1] === e.b) || (pair[0] === e.b && pair[1] === e.a));
              return (
                <line
                  key={e.a + e.b}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={on ? "#b5683a" : e.aff > 0.15 ? "#7aa35a" : e.aff < -0.15 ? "#b9584a" : "#8a8070"}
                  strokeWidth={1 + e.w * 6}
                  strokeOpacity={on ? 1 : 0.55}
                  style={{ cursor: "pointer" }}
                  onClick={() => setPair([e.a, e.b])}
                />
              );
            })}
            {layout.agents.map((a: D) => {
              const p = layout.pos.get(a.id)!;
              return (
                <g key={a.id} transform={`translate(${p.x},${p.y})`} style={{ cursor: "pointer" }} onClick={() => useWorld.getState().set({ selected: a.id, following: true, flyTo: { x: a.x, z: a.z, dist: 26, t: Date.now() } })}>
                  <circle r={13} fill={a.appearance.skin} stroke={a.appearance.accent} strokeWidth={4} />
                  <text y={28} textAnchor="middle" fontSize={12} fill="#2b2620">
                    {agentLabel(a as { name: string | null; ordinal: number })}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {pair && (
          <>
            <div className="label">
              {nameOf(pair[0])} & {nameOf(pair[1])}
            </div>
            {!hist ? <div className="muted">Reading…</div> : hist.length === 0 ? <div className="muted">No shared events recorded.</div> : hist.map((e) => (
              <div className="entry" key={e.id}>
                <div className="when">{formatSimTime(e.sim)}</div>
                {e.summary}
              </div>
            ))}
          </>
        )}
        {d && (
          <>
            <div className="label">Groups</div>
            {d.groups.length === 0 ? (
              <div className="muted">No groups have formed.</div>
            ) : (
              d.groups.map((g: D) => (
                <div className="entry" key={g.id}>
                  <strong>{g.name}</strong> {g.purpose && <span className="muted">— {g.purpose}</span>}
                  <div className="row" style={{ marginTop: 4 }}>
                    {(g.members as string[]).map((m) => (
                      <span key={m} className="tag">
                        {nameOf(m)}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
            <div className="label">Agreements</div>
            {d.agreements.length === 0 ? (
              <div className="muted">No agreements have been proposed.</div>
            ) : (
              d.agreements.map((a: D) => (
                <div className="entry" key={a.id}>
                  <div className="when">
                    {formatSimTime(a.sim)} <span className="tag">{a.status}</span>
                  </div>
                  <div className="serif">{a.text}</div>
                  <div className="muted">Proposed by {nameOf(a.proposer)}</div>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function AboutPanel() {
  const world = useWorld((s) => s.world)!;
  const agents = useWorld((s) => s.agents);
  const usage = useWorld((s) => s.usage);
  const events = useWorld((s) => s.events);
  return (
    <div className="panel left glass">
      <SheetHandle />
      <div className="panel-head">
        <div>
          <h2>{world.kind === "canonical" ? "Kaju's World" : "Test world"}</h2>
          <div className="meta">{world.status === "alive" ? `Began ${world.genesisReal ? new Date(world.genesisReal).toLocaleString() : ""}` : "Not yet begun"}</div>
        </div>
        <button className="close" onClick={() => useWorld.getState().setUi({ panel: null })}>
          ×
        </button>
      </div>
      <div className="panel-body">
        <p className="serif" style={{ fontSize: 15, lineHeight: 1.6 }}>
          Independent minds living in a persistent valley. Nothing they do is scripted; every action is chosen by them and checked against the rules of this world before it changes anything.
        </p>
        <dl className="kv">
          <dt>Beings</dt>
          <dd>{agents.filter((a) => a.status !== "departed").length}</dd>
          <dt>Heartbeats</dt>
          <dd>{world.tickCount}</dd>
          <dt>Time</dt>
          <dd>{world.clock.paused ? "still" : `${world.clock.speed}× real time`}</dd>
          <dt>Thinking</dt>
          <dd>{usage ? `${usage.calls} thoughts today` : "—"}</dd>
        </dl>
        <div className="label">Lately</div>
        {[...events]
          .reverse()
          .slice(0, 12)
          .map((e, i) => (
            <div className="entry" key={e.id ?? i}>
              <div className="when">{formatSimTime(e.sim)}</div>
              {e.summary}
            </div>
          ))}
        <div className="label">Keys</div>
        <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.7 }}>
          Drag to orbit · right-drag or two fingers to pan · scroll or pinch to zoom · click a being to follow · h hides the interface · f fullscreen · m map · Esc deselects
        </div>
        {agents.length > 0 && (
          <>
            <div className="label">Beings</div>
            {agents.map((a) => (
              <div key={a.id} className="row" style={{ margin: "6px 0" }}>
                <Portrait a={a} size={26} /> {agentLabel(a)}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
