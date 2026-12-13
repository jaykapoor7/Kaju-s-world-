"use client";
import { useState } from "react";
import { useWorld, creatorCall } from "@/lib/client/world-store";
import { useToast } from "./KajuApp";
import { KeyEntry } from "./Creator";

const FIRST_WORDS = "Welcome. You have no names yet. If you wish, each of you may choose your own.";

/** Before the beginning. Only the creator can start Genesis, and only once. */
export function GenesisVeil() {
  const world = useWorld((s) => s.world)!;
  const creatorKey = useWorld((s) => s.creatorKey);
  const [pop, setPop] = useState(10);
  const [first, setFirst] = useState("Kaju");
  const [speed, setSpeed] = useState(4);
  const [words, setWords] = useState(FIRST_WORDS);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const toast = useToast((s) => s.show);
  const [hidden, setHidden] = useState(false);
  if (hidden) {
    return (
      <button className="btn glass" style={{ position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", zIndex: 30 }} onClick={() => setHidden(false)}>
        Return to Genesis
      </button>
    );
  }
  const begin = async () => {
    setBusy(true);
    try {
      await creatorCall("genesis", { population: pop, firstName: first.trim() || null, speed, firstWords: words.trim() });
      toast("They exist.");
      await useWorld.getState().load(world.id);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const canonical = world.kind === "canonical";
  return (
    <div className="veil">
      <div className="genesis">
        <h1>{canonical ? "The world is waiting" : "Test world"}</h1>
        <p>
          {canonical
            ? "A valley, a river, a lake, mountains, forests. No one lives here yet. When you begin Genesis, independent minds will open their eyes for the first time, and everything after that is theirs."
            : "A disposable world for experiments. Nothing here is part of the real history."}
        </p>
        {!creatorKey ? (
          <>
            <p className="small">Only the creator can begin. Enter your creator key.</p>
            <KeyEntry dark />
          </>
        ) : !confirm ? (
          <>
            <div className="grid2" style={{ textAlign: "left", marginTop: 14 }}>
              <label className="small">
                Number of beings
                <input className="field" type="number" min={1} max={20} value={pop} onChange={(e) => setPop(Math.max(1, Math.min(20, Number(e.target.value))))} />
              </label>
              <label className="small">
                Name for the first being
                <input className="field" value={first} onChange={(e) => setFirst(e.target.value)} placeholder="(leave empty: no name)" />
              </label>
              <label className="small" style={{ gridColumn: "1 / -1" }}>
                Your first words to them (optional; every being hears them as they wake)
                <textarea className="field" rows={3} value={words} onChange={(e) => setWords(e.target.value)} placeholder="Say nothing, and they wake in silence." />
              </label>
              <label className="small" style={{ gridColumn: "1 / -1" }}>
                Time flows at {speed}× real time ({(24 / speed).toFixed(1)} real hours per day)
                <input type="range" min={1} max={12} step={1} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} style={{ width: "100%" }} />
              </label>
            </div>
            <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
              <button className="btn" onClick={() => setHidden(true)}>
                Look around first
              </button>
              <button className="btn primary" onClick={() => setConfirm(true)}>
                Begin Genesis…
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="small">
              {canonical ? "This is permanent. Their first moment will be recorded forever. Are you ready to witness it?" : "Begin the test world?"}
            </p>
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn" onClick={() => setConfirm(false)} disabled={busy}>
                Not yet
              </button>
              <button className="btn primary" onClick={begin} disabled={busy}>
                {busy ? "Bringing them into being…" : "Let there be life"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
