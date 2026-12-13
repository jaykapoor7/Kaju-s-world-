"use client";
import { SheetHandle } from "./SheetHandle";
import { useCallback, useEffect, useState } from "react";
import { useWorld, creatorCall, type PubAgent } from "@/lib/client/world-store";
import { agentLabel, ACTION_WORDS, itemLabel, formLabel, ago } from "@/lib/client/labels";
import { describePlace } from "@/lib/client/terrain-cache";
import { formatSimTime } from "@/lib/shared/types";
import { Icon } from "./Icon";
import { useToast } from "./KajuApp";
import { startWalking } from "./WalkHud";
import { usePlacing } from "./Creator";

const TABS = [
  ["now", "Now"],
  ["reflections", "Thoughts"],
  ["diary", "Diary"],
  ["memories", "Memories"],
  ["relationships", "People"],
  ["possessions", "Belongings"],
  ["life", "Life"],
  ["messages", "Talk"],
] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;

export function Portrait({ a, size = 44 }: { a: Pick<PubAgent, "appearance">; size?: number }) {
  const ap = a.appearance;
  return (
    <div className="portrait" style={{ width: size, height: size, background: ap.skin, borderColor: ap.accent }}>
      {ap.hairStyle !== "shaved" && <div className="hair" style={{ background: ap.hair, height: ap.hairStyle === "long" ? "48%" : "38%", borderRadius: ap.hairStyle === "curly" ? "0 0 40% 40%" : "0" }} />}
    </div>
  );
}

export function NeedBars({ needs }: { needs: PubAgent["needs"] }) {
  const rows: [string, number, boolean][] = [
    ["Hunger", needs.hunger, true],
    ["Thirst", needs.thirst, true],
    ["Fatigue", needs.fatigue, true],
    ["Cold", needs.cold, true],
    ["Health", needs.health, false],
  ];
  return (
    <div className="needs">
      {rows.map(([k, v, bad]) => {
        const level = bad ? v : 100 - v;
        const color = level > 75 ? "#b9584a" : level > 50 ? "#d29a42" : "#7aa35a";
        return (
          <div className="need" key={k}>
            <span>{k}</span> <span className="muted">{Math.round(v)}</span>
            <div className="bar">
              <i style={{ width: `${Math.max(3, v)}%`, background: color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FollowPanel({ id }: { id: string }) {
  const agent = useWorld((s) => s.agents.find((a) => a.id === id));
  const seed = useWorld((s) => s.world?.seed ?? 0);
  const following = useWorld((s) => s.following);
  const tab = useWorld((s) => s.ui.tab);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/agent/${id}?tab=${tab}`, { cache: "no-store" });
      if (r.ok) setData(await r.json());
    } finally {
      setLoading(false);
    }
  }, [id, tab]);
  useEffect(() => {
    setData(null);
    void refresh();
    const t = setInterval(() => void refresh(), 25000);
    return () => clearInterval(t);
  }, [refresh]);
  if (!agent) return null;
  const close = () => useWorld.getState().set({ selected: null, following: false });
  return (
    <div className="panel glass">
      <SheetHandle />
      <div className="panel-head">
        <Portrait a={agent} />
        <div style={{ minWidth: 0 }}>
          <h2>{agentLabel(agent)}</h2>
          <div className="meta">
            {agent.status === "asleep" ? "Asleep" : agent.status === "collapsed" ? "Collapsed" : agent.action ? agent.action.label || ACTION_WORDS[agent.action.type] : "Still"} · {describePlace(seed, agent.x, agent.z)}
          </div>
        </div>
        <button className={`icon-btn ${following ? "on" : ""}`} title={following ? "Stop following" : "Follow"} onClick={() => useWorld.getState().set({ following: !following })}>
          <Icon name="follow" />
        </button>
        <button className="close" onClick={close} aria-label="Close">
          ×
        </button>
      </div>
      <div className="tabs">
        {TABS.map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => useWorld.getState().setUi({ tab: k })}>
            {label}
          </button>
        ))}
      </div>
      <div className="panel-body">
        {!data && loading && <div className="empty">Reading…</div>}
        {data && <TabBody tab={tab} agent={agent} data={data} refresh={refresh} />}
      </div>
    </div>
  );
}

function When({ sim, real }: { sim: number; real?: string }) {
  return (
    <div className="when">
      <span>{formatSimTime(sim)}</span>
      {real && <span>· {ago(real)}</span>}
    </div>
  );
}

function TabBody({ tab, agent, data, refresh }: { tab: string; agent: PubAgent; data: Data; refresh: () => Promise<void> }) {
  const agents = useWorld((s) => s.agents);
  const nameOf = (aid: string) => {
    const a = agents.find((x) => x.id === aid);
    return a ? agentLabel(a) : "someone";
  };
  switch (tab) {
    case "now": {
      const nearby = agents.filter((o) => o.id !== agent.id && o.status !== "departed" && Math.hypot(o.x - agent.x, o.z - agent.z) < 30);
      const inv = Object.entries(agent.inventory ?? {}).filter(([, n]) => (n as number) > 0);
      const thoughts: Data[] = data.thoughts ?? [];
      const last = thoughts.find((t) => t.reflection);
      return (
        <>
          <div className="mind">
            <div className="mind-head">
              <span>On their mind</span>
              {last && <span>{formatSimTime(last.sim)}{last.created_at ? ` · ${ago(last.created_at)}` : ""}</span>}
            </div>
            <div className="mind-text">{agent.latestReflection ?? <span className="muted">They have not yet put any thought into words.</span>}</div>
          </div>
          <div className="doing">
            <span className="ic">▸</span>
            <div>
              <strong>Doing now:</strong> {doingSentence(agent)}
            </div>
            <span className="ic">◎</span>
            <div>
              <strong>Trying to:</strong> {agent.intention ?? <span className="muted">they haven&apos;t said</span>}
            </div>
          </div>
          {agent.goals?.length > 0 && (
            <>
              <div className="label">Goals they chose</div>
              <ul className="goal-list">
                {agent.goals.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </>
          )}
          <CreatorPowers agent={agent} />
          <div className="label">What just happened</div>
          {thoughts.length ? (
            thoughts.slice(0, 6).map((t) => (
              <div className="happened" key={t.id}>
                <div className="when" style={{ fontSize: 11, color: "var(--ink-soft)" }}>{formatSimTime(t.sim)}</div>
                <div>{choiceSentence(t.action, nameOf)}</div>
                {t.outcome && <div className="res">→ {thirdPerson(t.outcome)}</div>}
              </div>
            ))
          ) : (
            <div className="muted" style={{ fontSize: 13 }}>Nothing yet.</div>
          )}
          <div className="label">Condition</div>
          <NeedBars needs={agent.needs} />
          <dl className="kv" style={{ marginTop: 12 }}>
            <dt>Nearby</dt>
            <dd>{nearby.length ? nearby.map(agentLabel).join(", ") : <span className="muted">no one</span>}</dd>
            <dt>Carrying</dt>
            <dd>{inv.length ? inv.map(([k, n]) => `${n} ${itemLabel(k)}`).join(", ") : <span className="muted">nothing</span>}</dd>
            <dt>Existed</dt>
            <dd>{existedFor(useWorld.getState().simNow() - agent.bornSim)}</dd>
          </dl>
          {data.agent?.selfDescription && (
            <>
              <div className="label">Who they feel they are</div>
              <div className="quote">{data.agent.selfDescription}</div>
            </>
          )}
        </>
      );
    }
    case "reflections":
      return list(
        data.thoughts,
        (t) => (
          <div className="entry" key={t.id}>
            <When sim={t.sim} real={t.created_at} />
            {t.kind === "deep" && <span className="tag">night reflection</span>}
            {t.reflection && <div className="serif">{t.reflection}</div>}
            {t.intention && (
              <div>
                <span className="muted">Intention:</span> {t.intention}
              </div>
            )}
            {t.action?.type && <div className="muted">{choiceSentence(t.action, nameOf)}{t.outcome ? ` → ${thirdPerson(t.outcome)}` : ""}</div>}
          </div>
        ),
        "No reflections recorded yet. These are self-reports written for you to read, not hidden reasoning.",
      );
    case "diary":
      return list(
        data.diary,
        (d) => (
          <div className="entry" key={d.id}>
            <When sim={d.sim} real={d.created_at} />
            {d.title && <div style={{ fontWeight: 600 }}>{d.title}</div>}
            <div className="serif" style={{ whiteSpace: "pre-wrap" }}>
              {d.body}
            </div>
          </div>
        ),
        "No diary entries. Writing one is entirely their choice.",
      );
    case "memories":
      return list(
        data.memories,
        (m) => (
          <div className="entry" key={m.id}>
            <When sim={m.sim} />
            <span className="tag">{m.kind}</span> <span>{m.content}</span>
          </div>
        ),
        "No significant memories yet.",
      );
    case "relationships":
      return <Relationships agent={agent} data={data} />;
    case "possessions": {
      const inv = Object.entries(agent.inventory ?? {}).filter(([, n]) => (n as number) > 0);
      return (
        <>
          <div className="label">Carried</div>
          {inv.length ? (
            <div className="row">
              {inv.map(([k, n]) => (
                <span className="tag" key={k} style={{ fontSize: 12.5, padding: "3px 9px" }}>
                  {n as number} {itemLabel(k)}
                </span>
              ))}
            </div>
          ) : (
            <div className="empty">Nothing carried.</div>
          )}
          <div className="label">Built or owned</div>
          {list(
            data.structures,
            (s) => (
              <div className="entry" key={s.id} style={{ cursor: "pointer" }} onClick={() => useWorld.getState().set({ following: false, flyTo: { x: s.x, z: s.z, dist: 24, t: Date.now() } })}>
                <strong>{s.name ?? formLabel(s.form)}</strong> <span className="tag">{s.state}</span>
                {s.contents && Object.keys(s.contents).length > 0 && <div className="muted">Holds: {Object.entries(s.contents).map(([k, n]) => `${n} ${itemLabel(k)}`).join(", ")}</div>}
              </div>
            ),
            "Nothing built yet.",
          )}
        </>
      );
    }
    case "life":
      return list(
        data.events,
        (e) => (
          <div className={`entry sig-${e.significance}`} key={e.id}>
            <When sim={e.sim} />
            <div>{e.summary}</div>
          </div>
        ),
        "Their life has only just begun.",
      );
    case "messages":
      return <Messages agent={agent} data={data} refresh={refresh} nameOf={nameOf} />;
  }
  return null;
}

function list(items: Data[] | undefined, render: (x: Data) => React.ReactNode, empty: string) {
  if (!items?.length) return <div className="empty">{empty}</div>;
  return <>{items.map(render)}</>;
}

function Relationships({ agent, data }: { agent: PubAgent; data: Data }) {
  const [open, setOpen] = useState<string | null>(null);
  const [hist, setHist] = useState<Data[] | null>(null);
  const worldId = useWorld((s) => s.worldId);
  useEffect(() => {
    if (!open) return;
    setHist(null);
    fetch(`/api/society?w=${worldId}&a=${agent.id}&b=${open}`)
      .then((r) => r.json())
      .then((d) => setHist(d.history ?? []));
  }, [open, agent.id, worldId]);
  const rels: Data[] = data.relationships ?? [];
  if (!rels.length) return <div className="empty">They have not met anyone yet.</div>;
  const mutual = new Map<string, Data>((data.mutual ?? []).map((m: Data) => [m.agent_id, m]));
  return (
    <>
      {rels.map((r) => {
        const back = mutual.get(r.other_id);
        return (
          <div className="entry" key={r.other_id}>
            <div className="row" style={{ cursor: "pointer" }} onClick={() => setOpen(open === r.other_id ? null : r.other_id)}>
              <Portrait a={{ appearance: r.appearance }} size={28} />
              <div style={{ flex: 1 }}>
                <strong>{r.known_name ?? "someone unnamed"}</strong> <span className="muted">({r.name ?? `Inhabitant #${r.ordinal}`})</span>
                <div className="muted" style={{ fontSize: 12 }}>
                  {r.interactions} interactions · familiarity {Math.round(r.familiarity * 100)}% · {r.affinity > 0.2 ? "warm" : r.affinity < -0.2 ? "strained" : "neutral"}
                </div>
              </div>
            </div>
            {r.feeling && <div className="serif" style={{ marginTop: 4 }}>“{r.feeling}”</div>}
            {back?.feeling && <div className="muted" style={{ marginTop: 2 }}>They feel: “{back.feeling}”</div>}
            {open === r.other_id && (
              <div style={{ marginTop: 6, paddingLeft: 10, borderLeft: "2px solid var(--line)" }}>
                <div className="label" style={{ marginTop: 4 }}>What shaped this</div>
                {!hist ? <div className="muted">Reading…</div> : hist.length === 0 ? <div className="muted">No shared events recorded.</div> : hist.map((e) => (
                  <div key={e.id} style={{ fontSize: 12.5, margin: "4px 0" }}>
                    <span className="muted">{formatSimTime(e.sim)}</span> {e.summary}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function Messages({ agent, data, refresh, nameOf }: { agent: PubAgent; data: Data; refresh: () => Promise<void>; nameOf: (id: string) => string }) {
  const creatorKey = useWorld((s) => s.creatorKey);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast((s) => s.show);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await creatorCall("message", { to: [agent.id], body: text, channel: "direct" });
      setText("");
      toast(`Sent to ${agentLabel(agent)}. It reaches them at the next heartbeat.`);
      await refresh();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {creatorKey ? (
        <div style={{ marginBottom: 10 }}>
          <textarea className="field" placeholder={`Write to ${agentLabel(agent)}…`} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ marginTop: 6, justifyContent: "space-between" }}>
            <span className="muted" style={{ fontSize: 12 }}>They will remember it. They need not reply or agree.</span>
            <button className="btn primary" disabled={busy || !text.trim()} onClick={send}>
              Send
            </button>
          </div>
        </div>
      ) : (
        <div className="empty">Unlock creator powers (★) to write to them.</div>
      )}
      {list(
        data.messages,
        (m) => (
          <div className="entry" key={m.id}>
            <div className="when">
              <span>{m.from_kind === "creator" ? "You" : nameOf(m.from_id)}</span>
              <span>· {m.channel}</span>
              <span>· {formatSimTime(m.sim)}</span>
              {m.from_kind === "creator" && !m.delivered && <span className="tag">on its way</span>}
            </div>
            <div className="serif" style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
            {m.items && <div className="muted">With: {Object.entries(m.items).map(([k, n]) => `${n} ${itemLabel(k)}`).join(", ")}</div>}
          </div>
        ),
        "No messages yet.",
      )}
    </>
  );
}

function existedFor(sec: number) {
  const h = Math.max(0, sec) / 3600;
  if (h < 1) return "less than an hour";
  if (h < 24) return `${Math.floor(h)} hour${Math.floor(h) === 1 ? "" : "s"}`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"}`;
}

function doingSentence(a: PubAgent) {
  if (a.status === "asleep") return "sleeping";
  if (a.status === "collapsed") return "lying collapsed";
  if (!a.action) return "standing still, deciding what to do";
  return a.action.label || ACTION_WORDS[a.action.type] || a.action.type.replace(/_/g, " ");
}

/** The engine reports results to them in the second person; show them about the being. */
function thirdPerson(t: string) {
  return t
    .replace(/\bYou're\b/g, "They're")
    .replace(/\byou're\b/g, "they're")
    .replace(/\bYou\b/g, "They")
    .replace(/\bYour\b/g, "Their")
    .replace(/\byour\b/g, "their")
    .replace(/\byou\b/g, "them");
}

const quote = (t: unknown) => `"${String(t ?? "").slice(0, 200)}"`;

/** A plain-language account of the action they chose. */
function choiceSentence(act: Data | null, nameOf: (id: string) => string) {
  if (!act?.type) return "Hesitated.";
  const to = Array.isArray(act.to) && act.to.length ? ` to ${act.to.map((x: string) => (/creator/i.test(x) ? "you" : x)).join(", ")}` : "";
  const target = act.target ? ` ${act.target}` : "";
  switch (act.type) {
    case "speak":
      return `Said${to}: ${quote(act.text)}`;
    case "message_creator":
      return `Sent you a ${String(act.channel ?? "message").replace(/_/g, " ")}: ${quote(act.text)}`;
    case "move_to":
      return `Set off toward${target || (act.x != null ? ` (${Math.round(act.x)}, ${Math.round(act.z)})` : " somewhere")}.`;
    case "explore":
      return `Went exploring${act.direction ? ` to the ${act.direction}` : ""}.`;
    case "gather":
      return `Gathered from${target}.`;
    case "eat":
      return `Ate ${act.item ?? "something"}.`;
    case "drink":
      return "Drank.";
    case "rest":
      return "Rested.";
    case "sleep":
      return "Lay down to sleep.";
    case "wait":
      return "Waited.";
    case "inspect":
      return `Looked closely at${target || ` ${act.item ?? "something"}`}.`;
    case "give":
      return `Gave ${act.qty ?? ""} ${act.item ?? "something"}${to}.`;
    case "combine":
      return `Tried combining ${(act.items ?? []).map((i: Data) => i.item).join(" and ")}${act.method ? ` by ${act.method}` : ""}.`;
    case "build":
      return `Began building a ${String(act.form ?? "structure").replace(/_/g, "-")}${act.name ? ` called "${act.name}"` : ""}.`;
    case "work_on":
      return `Worked on${target}.`;
    case "write_diary":
      return "Wrote in their diary.";
    case "leave_note":
      return `Left a note: ${quote(act.text)}`;
    case "name_self":
      return `Chose a name: "${act.name ?? act.text}".`;
    case "name_place":
      return `Named a place "${act.name}".`;
    case "follow":
      return `Followed${target}.`;
    case "propose_agreement":
      return `Proposed an agreement${to}: ${quote(act.text)}`;
    case "found_group":
      return `Founded a group "${act.name}".`;
    default:
      void nameOf;
      return `${String(act.type).replace(/_/g, " ")}${target}.`;
  }
}

function CreatorPowers({ agent }: { agent: PubAgent }) {
  const creatorKey = useWorld((s) => s.creatorKey);
  const toast = useToast((s) => s.show);
  const [bless, setBless] = useState(false);
  if (!creatorKey) return null;
  const label = agentLabel(agent);
  const doBless = async (kind: string) => {
    setBless(false);
    try {
      await creatorCall("bless", { agent: agent.id, kind });
      toast(`You blessed ${label}.`);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  return (
    <>
      <div className="label">You, the creator</div>
      <div className="powers">
        <button className="btn" onClick={() => useWorld.getState().setUi({ tab: "messages" })}>
          Message
        </button>
        <button className="btn" onClick={() => startWalking()}>
          Walk to them
        </button>
        <button className="btn" onClick={() => setBless(!bless)}>
          Bless…
        </button>
        <button
          className="btn"
          onClick={() => {
            usePlacing.getState().set({ action: "carry", agent: agent.id, label });
            useWorld.getState().set({ following: false });
            toast(`Tap the land where you want to set ${label} down.`);
          }}
        >
          Carry elsewhere
        </button>
      </div>
      {bless && (
        <div className="powers">
          <button className="btn" onClick={() => doBless("nourish")}>Take away hunger &amp; thirst</button>
          <button className="btn" onClick={() => doBless("rest")}>Take away weariness</button>
          <button className="btn" onClick={() => doBless("warm")}>Warm them</button>
          <button className="btn" onClick={() => doBless("heal")}>Heal them</button>
          <button className="btn" onClick={() => doBless("all")}>All of these</button>
        </div>
      )}
    </>
  );
}
