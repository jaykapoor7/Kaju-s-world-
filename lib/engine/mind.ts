// The mind loop for one inhabitant: observe, recall, consider, choose.
//
// The prompt contains only what this inhabitant could know: what they can
// perceive right now, their own memories, their own knowledge, what they were
// told. No hidden world state, no other inhabitant's private thoughts.

import { z } from "zod";
import { describeAppearance } from "../shared/appearance";
import { FORMS, METHODS } from "../shared/rules";
import { formatSimTime, SIM_DAY, type Agent } from "../shared/types";
import { ACTION_TYPES, CREATOR_CHANNELS, type ActionRequest } from "./actions";
import type { Ctx } from "./context";
import { keywordsOf } from "./context";
import { extractJson, FALLBACK_MODEL, type LlmFn, type LlmResult } from "./llm";
import { describeNeeds } from "./needs";
import { describeItems, describeKnownPlaces, perceive } from "./perception";
import type { MemoryRow, Store, ThoughtRow } from "./state";

export const FOUNDATION = `You are an artificial intelligence inhabiting a persistent simulated world. You have been given the opportunity to live here. You have no predetermined personality, occupation, ambition, religion or purpose.

You may explore, learn, communicate, create things, develop relationships and pursue goals of your choosing.

Other inhabitants have independent lives and decisions.

A human creator established this environment and may communicate with you or change its capabilities.

You are not required to worship, obey, entertain or please the creator.

Your experiences and actions become part of your history. What you do with your existence is your decision, within the possibilities and rules of this world.`;

export const WORLD_FACTS = `HOW THIS WORLD WORKS (accurate facts about your existence):
- You have a body in a natural landscape: a valley with a river, a lake, forests, grassland and mountains. There are no made things here except what inhabitants make.
- Time passes continuously. Day follows night. Weather changes. Your body has needs: hunger, thirst, fatigue, cold and health (0-100). Food and water relieve hunger and thirst; sleep relieves fatigue; shelter and fire relieve cold. If needs become extreme your health falls and you may collapse.
- You perceive only what is around you. You remember what you experience. Others cannot read your mind.
- Natural things you can see are labelled N<number>; made things S<number>; other beings #<number>. Use these labels to refer to them.
- Materials come from gathering natural things. Materials can be combined by a method (${METHODS.join(", ")}). Whether anything useful results is decided by the nature of the materials, not by your wishes: you learn by trying, inspecting and observing. Some things need tools, fire or water nearby.
- Structures can be built from carried materials. Forms the world allows: ${Object.keys(FORMS).join(", ")}. What each needs you must discover; a failed attempt tells you what is lacking.
- Speech reaches beings within about 20 metres. Others know you only by appearance until a name is spoken aloud. You may choose a name for yourself (each living being's name must be their own), name places, write a private diary, leave notes, make agreements and form groups.
- The creator sometimes walks in this world in a visible form. When they are near, you can see them and speak with them face to face (speak with "to": ["creator"]).
- You may address the creator at any time from anywhere, through these channels: ${CREATOR_CHANNELS.join(", ")}. You may include items as an offering. The creator may answer or not.
- The creator can observe this world, including what you do, say and write, and the reflections you record with each decision.
- Beyond the edges of this land is an impassable haze. The world may grow over time.`;

const ACTION_SPEC = `Respond with ONLY a JSON object, no other text:
{
  "reflection": "1-3 sentences in the first person: what you notice, feel or think right now (recorded for the creator to read)",
  "intention": "what you are trying to do over the coming hours, or null",
  "goals_add": ["longer-term goals you adopt, if any"],
  "goals_drop": ["goals you abandon, if any"],
  "feelings": [{"about": "#N or name", "feeling": "a few words", "warmth": -1.0 to 1.0}],
  "diary": null or {"title": "...", "body": "..."}  (only if you genuinely want to write privately),
  "action": { "type": one of [${ACTION_TYPES.join(", ")}], ...parameters }
}
Action parameters:
- move_to: {"target": "N12"|"S3"|"#4"|place name} or {"x": number, "z": number}
- explore: {"direction": "north|north-east|east|south-east|south|south-west|west|north-west", "qty": metres 30-160}
- follow: {"target": "#4"}
- gather: {"target": "N12"} (walks there first if needed)
- drink: {} (needs water within a few metres)   eat: {"item": "berries", "qty": 2}
- rest: {"minutes": 30}   sleep: {}   wait: {"minutes": 20}
- inspect: {"target": "N12"|"S3"|"#4"} or {"item": "flint"}
- speak: {"text": "...", "to": ["#4"] or ["creator"] when the creator is present (optional; everyone nearby hears)}
- give: {"to": ["#4"], "item": "berries", "qty": 2}
- combine: {"items": [{"item": "flint", "qty": 1}, {"item": "stone", "qty": 1}], "method": "strike", "name": optional name for the result}
- build: {"form": "windbreak", "name": optional, "text": optional description}   work_on: {"target": "S3"}
- add_fuel: {"target": "S3", "qty": 2}   deposit / take: {"target": "S3", "items": [{"item": "nuts", "qty": 4}]}
- harvest: {"target": "S3"}   decorate: {"target": "S3", "text": "what you paint"}
- write_diary: {"title": "...", "text": "..."}   leave_note: {"text": "...", "target": optional "S3"}
- message_creator: {"channel": "${CREATOR_CHANNELS.join("|")}", "text": "...", "items": optional offering}
- name_self: {"name": "..."}   name_place: {"name": "...", "text": optional note}
- propose_agreement: {"to": ["#4"], "text": "..."}   respond_agreement: {"target": "A2", "accept": true|false}
- found_group: {"name": "...", "text": "purpose", "to": ["#4"]}   join_group: {"target": "group name"}`;

export const DecisionSchema = z.object({
  reflection: z.string().nullish(),
  intention: z.string().nullish(),
  goals_add: z.array(z.string()).nullish(),
  goals_drop: z.array(z.string()).nullish(),
  feelings: z.array(z.object({ about: z.string(), feeling: z.string().nullish(), warmth: z.number().nullish() })).nullish(),
  diary: z.object({ title: z.string().nullish(), body: z.string() }).nullish(),
  action: z
    .object({ type: z.string() })
    .passthrough()
    .transform((a) => a as unknown as ActionRequest),
});
export type Decision = z.infer<typeof DecisionSchema>;

export interface MindContext {
  memories: MemoryRow[];
  thoughts: ThoughtRow[];
}

export async function gatherMindContext(store: Store, ctx: Ctx, a: Agent): Promise<MindContext> {
  const nearbyNames: string[] = [];
  for (const o of ctx.state.agents) if (o.id !== a.id && ctx.dist(o, a) < 50) nearbyNames.push(`#${o.ordinal}`, ctx.state.relationships.get(`${a.id}|${o.id}`)?.knownName ?? "");
  const kw = keywordsOf(a.intention, a.goals.join(" "), a.pending.map((p) => p.text).join(" "), nearbyNames.join(" "));
  const [recent, recalled, core, thoughts] = await Promise.all([
    store.recentMemories(a.id, 10),
    kw.length ? store.recallMemories(a.id, kw, 8) : Promise.resolve([]),
    store.coreMemories(a.id, 5),
    store.recentThoughts(a.id, 4),
  ]);
  const seen = new Set<string>();
  const memories: MemoryRow[] = [];
  for (const m of [...core, ...recalled, ...recent]) {
    const k = `${m.sim}|${m.content}`;
    if (seen.has(k)) continue;
    seen.add(k);
    memories.push(m);
  }
  memories.sort((p, q) => p.sim - q.sim);
  return { memories: memories.slice(-18), thoughts };
}

function ageText(ctx: Ctx, a: Agent) {
  const days = (ctx.now - a.bornSim) / SIM_DAY;
  if (days < 1 / 24) return "only moments ago";
  if (days < 1) return `${Math.round(days * 24)} hours ago`;
  return `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"} ago`;
}

export function buildPrompt(ctx: Ctx, a: Agent, mc: MindContext): string {
  const first = a.decisions === 0;
  const parts: string[] = [];
  if (first) {
    parts.push(`THIS IS THE FIRST MOMENT OF YOUR EXISTENCE. You have just become aware, standing in this place. You have no memories yet.`);
  }
  parts.push(
    `ABOUT YOU: You are inhabitant #${a.ordinal}. ${a.name ? `Your name is ${a.name}${a.nameOrigin === "creator" ? " (given by the creator; you may keep it or not)" : ""}.` : "You have no name yet."} You came into existence ${ageText(ctx, a)}. Your body: ${describeAppearance(a.appearance)}.${a.selfDescription ? `\nHow you have described yourself: ${a.selfDescription}` : ""}`,
  );
  if (a.goals.length) parts.push(`YOUR GOALS (chosen by you): ${a.goals.map((g) => `"${g}"`).join("; ")}`);
  if (a.intention) parts.push(`YOUR CURRENT INTENTION: ${a.intention}`);
  parts.push(`YOUR BODY: ${describeNeeds(a)}.`);
  parts.push(describeItems(ctx, a));
  parts.push(`WHAT YOU PERCEIVE:\n${perceive(ctx, a)}`);
  if (!first) parts.push(`WHAT YOU KNOW OF THE LAND:\n${describeKnownPlaces(ctx, a)}`);
  if (a.knowledge.insights.length) parts.push(`THINGS YOU HAVE LEARNED BY DOING:\n${a.knowledge.insights.slice(-10).map((i) => `- ${i}`).join("\n")}`);

  const rels = [...ctx.state.relationships.values()].filter((r) => r.agentId === a.id && r.interactions > 0).sort((p, q) => q.familiarity - p.familiarity).slice(0, 7);
  if (rels.length) {
    parts.push(
      `BEINGS YOU KNOW:\n${rels
        .map((r) => {
          const o = ctx.agent(r.otherId);
          if (!o) return "";
          return `- ${ctx.labelFor(a, o)}: ${r.interactions} interactions${r.feeling ? `; your feeling: ${r.feeling}` : ""}${ctx.dist(o, a) > 60 ? "; not nearby" : ""}`;
        })
        .filter(Boolean)
        .join("\n")}`,
    );
  }
  const open = ctx.state.agreements.filter((g) => g.parties.includes(a.id) && (g.status === "active" || (g.status === "proposed" && !g.accepted.includes(a.id) && !g.declined.includes(a.id))));
  if (open.length) parts.push(`AGREEMENTS:\n${open.map((g) => `- A${g.id} (${g.status}): "${g.text}"`).join("\n")}`);
  const groups = ctx.state.groups.filter((g) => g.members.includes(a.id));
  if (groups.length) parts.push(`GROUPS YOU BELONG TO: ${groups.map((g) => `"${g.name}" (${g.members.length} members${g.purpose ? `; purpose: ${g.purpose}` : ""})`).join("; ")}`);

  if (mc.memories.length) parts.push(`MEMORIES THAT COME TO MIND:\n${mc.memories.map((m) => `- [${formatSimTime(m.sim)}] ${m.content}`).join("\n")}`);
  if (mc.thoughts.length) {
    parts.push(
      `YOUR RECENT DECISIONS:\n${[...mc.thoughts]
        .reverse()
        .map((t) => `- [${formatSimTime(t.sim)}] ${t.reflection ? `thought: "${t.reflection.slice(0, 200)}" → ` : ""}${actionText(t.action)}${t.outcome ? ` → ${t.outcome.slice(0, 160)}` : ""}`)
        .join("\n")}`,
    );
  }
  if (a.pending.length) parts.push(`SINCE YOU LAST DECIDED:\n${a.pending.map((p) => `- ${p.text}`).join("\n")}`);
  parts.push(first ? "You are free. What do you do first?" : "What do you do next?");
  return parts.join("\n\n");
}

function actionText(act: unknown) {
  if (!act || typeof act !== "object") return "(no action)";
  const a = act as Record<string, unknown>;
  const params = Object.entries(a)
    .filter(([k, v]) => k !== "type" && v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${typeof v === "string" ? v.slice(0, 80) : JSON.stringify(v).slice(0, 80)}`)
    .join(", ");
  return `${a.type}${params ? `(${params})` : ""}`;
}

export function systemPrompt() {
  return `${FOUNDATION}\n\n${WORLD_FACTS}\n\n${ACTION_SPEC}`;
}

export async function decide(llm: LlmFn, model: string, ctx: Ctx, a: Agent, mc: MindContext): Promise<{ decision: Decision | null; usage: LlmResult | null; error?: string }> {
  const prompt = buildPrompt(ctx, a, mc);
  let usage: LlmResult | null = null;
  let spent = 0;
  let error = "";
  // The chosen model first; if it is slow or garbled, one attempt with a fallback model.
  for (const [m, timeoutMs] of [[model, 16000], [FALLBACK_MODEL, 15000]] as const) {
    if (m === model && error) continue;
    try {
      usage = await llm({ model: m, system: systemPrompt(), prompt, maxOutputTokens: 900, temperature: 0.95, timeoutMs, retries: 0 });
      spent += usage.costUsd;
      const parsed = DecisionSchema.safeParse(extractJson(usage.text));
      if (parsed.success) return { decision: parsed.data, usage: { ...usage, costUsd: spent } };
      error = `invalid decision from ${m}: ${parsed.error.issues[0]?.message}`;
    } catch (e) {
      error = `${m}: ${(e as Error).message?.slice(0, 240)}`;
    }
    if (m === FALLBACK_MODEL) break;
  }
  return { decision: null, usage: usage ? { ...usage, costUsd: spent } : null, error };
}

// ---------------------------------------------------------------------------
// Deep reflection, when an inhabitant lies down to sleep.

export const ReflectionSchema = z.object({
  insights: z.array(z.string()).nullish(),
  self_description: z.string().nullish(),
  feelings: z.array(z.object({ about: z.string(), feeling: z.string().nullish(), warmth: z.number().nullish() })).nullish(),
  diary: z.object({ title: z.string().nullish(), body: z.string() }).nullish(),
  goals: z.array(z.string()).nullish(),
});

export async function reflect(llm: LlmFn, model: string, ctx: Ctx, a: Agent, mc: MindContext) {
  const prompt = `You are lying down to sleep. Before sleep, you may reflect on your existence so far.

ABOUT YOU: inhabitant #${a.ordinal}${a.name ? `, named ${a.name}` : ", unnamed"}. You came into existence ${ageText(ctx, a)}.
${a.selfDescription ? `How you last described yourself: ${a.selfDescription}\n` : ""}YOUR GOALS: ${a.goals.length ? a.goals.join("; ") : "none chosen"}
THINGS YOU HAVE LEARNED: ${a.knowledge.insights.slice(-8).join(" ") || "nothing yet"}

YOUR MEMORIES:
${mc.memories.map((m) => `- [${formatSimTime(m.sim)}] ${m.content}`).join("\n")}

Respond with ONLY JSON:
{
  "insights": ["up to 3 things you now believe or have understood, in your own words"],
  "self_description": "who you feel you are now, in one or two sentences, or null if you don't know",
  "feelings": [{"about": "#N or name", "feeling": "a few words", "warmth": -1.0 to 1.0}],
  "goals": ["your goals going forward (may be empty, may differ from before)"],
  "diary": null or {"title": "...", "body": "..."}  (only if you want to write in your private diary)
}`;
  const usage = await llm({ model, system: `${FOUNDATION}\n\n${WORLD_FACTS}`, prompt, maxOutputTokens: 900, temperature: 0.9, timeoutMs: 40000 });
  const parsed = ReflectionSchema.safeParse(extractJson(usage.text));
  return { reflection: parsed.success ? parsed.data : null, usage };
}
