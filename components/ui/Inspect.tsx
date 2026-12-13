"use client";
import { useWorld } from "@/lib/client/world-store";
import { nodeLabel, nodeDescription, formLabel, itemLabel, agentLabel } from "@/lib/client/labels";
import { describePlace, clientTerrain } from "@/lib/client/terrain-cache";
import { formatSimTime } from "@/lib/shared/types";
import { usePlacing } from "./Creator";

export function InspectCard() {
  const inspect = useWorld((s) => s.inspect);
  const nodes = useWorld((s) => s.nodes);
  useWorld((s) => s.nodesVersion);
  const structures = useWorld((s) => s.structures);
  const agents = useWorld((s) => s.agents);
  const seed = useWorld((s) => s.world?.seed ?? 0);
  const placing = usePlacing((s) => s.mode);
  if (!inspect || placing) return null;
  const close = () => useWorld.getState().set({ inspect: null });
  const nameOf = (id: string) => {
    const a = agents.find((x) => x.id === id);
    return a ? agentLabel(a) : "someone";
  };
  let body: React.ReactNode = null;
  if (inspect.kind === "node" && inspect.id !== undefined) {
    const n = nodes.get(inspect.id);
    if (!n) return null;
    const [, kind, , , qty, max] = n;
    const f = max > 0 ? qty / max : 1;
    const amount = max === 0 ? null : f > 0.75 ? "plentiful" : f > 0.4 ? "partly used" : f > 0.1 ? "nearly exhausted" : "exhausted for now";
    body = (
      <>
        <h3>{nodeLabel(kind)}</h3>
        <div>{nodeDescription(kind)}</div>
        <div className="muted" style={{ marginTop: 4 }}>
          {amount && <>{amount} · </>}
          {describePlace(seed, n[2], n[3])}
        </div>
      </>
    );
  } else if (inspect.kind === "structure") {
    const s = structures.find((x) => x.id === inspect.id);
    if (!s) return null;
    const work = Number(s.props.work ?? 0);
    const decos = (s.props.decorations as { by: string; text: string }[] | undefined) ?? [];
    body = (
      <>
        <h3>{s.name ?? formLabel(s.form)}</h3>
        {s.description && <div className="serif">{s.description}</div>}
        <div>
          {s.form === "fire" ? (s.props.lit ? "Burning" : "Cold ashes") : s.state === "building" ? `Unfinished (${Math.round((s.progress / Math.max(1, work)) * 100)}%)` : s.state === "ruined" ? "Ruined" : "Complete"}
          {s.form === "field" && ` · ${Math.round(Number(s.props.growth ?? 0) * 100)}% ripe`}
        </div>
        {s.builders.length > 0 && <div className="muted">Built by {s.builders.map(nameOf).join(", ")}</div>}
        {s.owners.length > 0 && <div className="muted">{s.shared ? "Shared by" : "Belongs to"} {s.owners.map(nameOf).join(", ")}</div>}
        {Object.keys(s.contents ?? {}).length > 0 && <div className="muted">Holds {Object.entries(s.contents).map(([k, n]) => `${n} ${itemLabel(k)}`).join(", ")}</div>}
        {decos.map((d, i) => (
          <div key={i} className="serif" style={{ marginTop: 4 }}>
            “{d.text}” <span className="muted">— {nameOf(d.by)}</span>
          </div>
        ))}
        <div className="muted" style={{ marginTop: 4 }}>Since {formatSimTime(s.createdSim)}</div>
      </>
    );
  } else {
    const t = clientTerrain(seed);
    body = (
      <>
        <h3>{describePlace(seed, inspect.x, inspect.z) || "Open land"}</h3>
        <div className="muted">
          Elevation {Math.round(t.heightAt(inspect.x, inspect.z))} m · ground at ({Math.round(inspect.x)}, {Math.round(inspect.z)})
        </div>
      </>
    );
  }
  return (
    <div className="inspect glass">
      <button className="close" style={{ position: "absolute", top: 6, right: 6 }} onClick={close}>
        ×
      </button>
      {body}
    </div>
  );
}
