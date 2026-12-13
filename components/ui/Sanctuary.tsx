"use client";
import { SheetHandle } from "./SheetHandle";
import { useCallback, useEffect, useState } from "react";
import { useWorld, creatorCall } from "@/lib/client/world-store";
import { agentLabel, itemLabel, ago } from "@/lib/client/labels";
import { formatSimTime } from "@/lib/shared/types";
import { Portrait } from "./FollowPanel";
import { KeyEntry } from "./Creator";
import { useToast } from "./KajuApp";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type M = Record<string, any>;

const CHANNEL_WORDS: Record<string, string> = { message: "A message", letter: "A letter", prayer: "A prayer", petition: "A petition", question: "A question", request: "A request", offering: "An offering", feature_request: "A request for a new capability", spoken: "Said to you face to face" };

/** The Sanctuary: only what inhabitants genuinely chose to send. */
export function SanctuaryPanel() {
  const creatorKey = useWorld((s) => s.creatorKey);
  const worldId = useWorld((s) => s.worldId);
  const [data, setData] = useState<{ inbound: M[]; outbound: M[] } | null>(null);
  const [filter, setFilter] = useState("all");
  const [reply, setReply] = useState<number | null>(null);
  const [text, setText] = useState("");
  const toast = useToast((s) => s.show);
  const load = useCallback(async () => {
    if (!creatorKey) return;
    const r = await fetch(`/api/sanctuary?w=${worldId}`, { headers: { "x-creator-key": creatorKey }, cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      setData(d);
      const unread = d.inbound.filter((m: M) => !m.read_by_creator).map((m: M) => m.id);
      if (unread.length) {
        await creatorCall("read", { ids: unread }).catch(() => {});
        useWorld.getState().set({ unread: 0 });
      }
    }
  }, [creatorKey, worldId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30000);
    return () => clearInterval(t);
  }, [load]);
  const close = () => useWorld.getState().setUi({ panel: null });
  const send = async (m: M) => {
    try {
      await creatorCall("message", { to: [m.from_id], body: text, channel: m.channel === "prayer" ? "answer" : "reply", replyTo: m.id });
      setText("");
      setReply(null);
      toast("Your answer is on its way.");
      void load();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const items = (data?.inbound ?? []).filter((m) => filter === "all" || m.channel === filter);
  return (
    <div className="panel glass sanctuary wide">
      <SheetHandle />
      <div className="panel-head">
        <div>
          <h2>The Sanctuary</h2>
          <div className="meta">Prayers, letters, questions, requests and offerings. Only what they chose to send you.</div>
        </div>
        <button className="close" onClick={close}>
          ×
        </button>
      </div>
      {!creatorKey ? (
        <div className="panel-body">
          <p className="muted">The Sanctuary is private to the creator.</p>
          <KeyEntry />
        </div>
      ) : (
        <>
          <div className="tabs">
            {["all", "message", "letter", "prayer", "petition", "question", "request", "offering", "feature_request"].map((c) => (
              <button key={c} className={filter === c ? "on" : ""} onClick={() => setFilter(c)}>
                {c === "all" ? "Everything" : c === "feature_request" ? "capabilities" : c + "s"}
              </button>
            ))}
          </div>
          <div className="panel-body">
            {!data && <div className="empty">Opening the doors…</div>}
            {data && items.length === 0 && <div className="empty">Nothing has been sent to you{filter !== "all" ? " of this kind" : ""} yet. They are under no obligation to.</div>}
            {items.map((m) => (
              <div key={m.id} className={`letter ${m.read_by_creator ? "" : "unread"}`}>
                <div className="from">
                  {m.appearance && <Portrait a={{ appearance: m.appearance }} size={24} />}
                  <strong>{m.name ?? `Inhabitant #${m.ordinal}`}</strong>
                  <span>· {CHANNEL_WORDS[m.channel] ?? m.channel}</span>
                  <span>· {formatSimTime(m.sim)}</span>
                  <span>· {ago(m.real_at)}</span>
                </div>
                <div className="body">{m.body}</div>
                {m.items && Object.keys(m.items).length > 0 && (
                  <div style={{ marginTop: 6 }}>
                    <span className="tag">Offered: {Object.entries(m.items).map(([k, n]) => `${n} ${itemLabel(k)}`).join(", ")}</span>
                  </div>
                )}
                {reply === m.id ? (
                  <div style={{ marginTop: 8 }}>
                    <textarea className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer…" />
                    <div className="row" style={{ marginTop: 6, justifyContent: "flex-end" }}>
                      <button className="btn" onClick={() => setReply(null)}>
                        Cancel
                      </button>
                      <button className="btn primary" disabled={!text.trim()} onClick={() => send(m)}>
                        Answer
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn" onClick={() => setReply(m.id)}>
                      Answer
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        const a = useWorld.getState().agents.find((x) => x.id === m.from_id);
                        if (a) useWorld.getState().set({ selected: a.id, following: true, flyTo: { x: a.x, z: a.z, dist: 26, t: Date.now() }, ui: { ...useWorld.getState().ui, panel: null, tab: "messages" } });
                      }}
                    >
                      Go to {m.name ?? `#${m.ordinal}`}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {data && data.outbound.length > 0 && (
              <>
                <div className="label">What you have said</div>
                {data.outbound.slice(0, 30).map((m) => (
                  <div className="entry" key={m.id}>
                    <div className="when">
                      <span>To {m.to_kind === "all" ? "everyone" : (m.to_ids as string[]).map((id) => { const a = useWorld.getState().agents.find((x) => x.id === id); return a ? agentLabel(a) : "?"; }).join(", ")}</span>
                      <span>· {m.channel}</span>
                      <span>· {formatSimTime(m.sim)}</span>
                      {!m.delivered && <span className="tag">on its way</span>}
                    </div>
                    <div className="serif">{m.body}</div>
                  </div>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
