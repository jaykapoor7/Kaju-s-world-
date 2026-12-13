// Postgres (Supabase) implementation of the engine's Store.

import type { Agent, Message, Relationship, ResourceNode, Structure, World, WorldEvent } from "../shared/types";
import { db } from "./db";
import { emptyChanges, relKey, type Agreement, type CreatorInbound, type Group, type MemoryRow, type Store, type ThoughtRow, type UsageDay, type WorldState } from "./state";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function rowToWorld(r: Row): World {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    seed: r.seed,
    status: r.status,
    genesisReal: r.genesis_real ? new Date(r.genesis_real).toISOString() : null,
    clock: { anchorReal: new Date(r.clock_anchor_real).getTime(), anchorSim: r.clock_anchor_sim, speed: r.clock_speed, paused: r.clock_paused },
    pauseReason: r.pause_reason,
    lastTickSim: r.last_tick_sim,
    lastTickReal: r.last_tick_real ? new Date(r.last_tick_real).toISOString() : null,
    tickCount: Number(r.tick_count),
    weather: r.weather,
    config: r.config ?? {},
    region: r.region,
    presence: r.presence ?? null,
  };
}

export function rowToAgent(r: Row): Agent {
  return {
    id: r.id,
    worldId: r.world_id,
    ordinal: r.ordinal,
    name: r.name,
    nameOrigin: r.name_origin,
    appearance: r.appearance,
    bornSim: r.born_sim,
    bornReal: new Date(r.born_real).toISOString(),
    x: r.x,
    z: r.z,
    heading: r.heading,
    needs: r.needs,
    status: r.status,
    action: r.action,
    intention: r.intention,
    goals: r.goals ?? [],
    latestReflection: r.latest_reflection,
    selfDescription: r.self_description,
    inventory: r.inventory ?? {},
    explored: r.explored ?? [],
    knowledge: r.knowledge ?? { places: [], resources: {}, insights: [] },
    nextDecisionSim: r.next_decision_sim,
    pending: r.pending ?? [],
    decisions: r.decisions,
    speech: r.speech,
  };
}

export function rowToStructure(r: Row): Structure {
  return {
    id: r.id,
    form: r.form,
    name: r.name,
    description: r.description,
    x: r.x,
    z: r.z,
    rot: r.rot,
    state: r.state,
    progress: r.progress,
    materials: r.materials ?? {},
    contents: r.contents ?? {},
    builders: r.builders ?? [],
    owners: r.owners ?? [],
    shared: r.shared,
    props: r.props ?? {},
    createdSim: r.created_sim,
    updatedSim: r.updated_sim,
  };
}

const toMem = (r: Row): MemoryRow => ({ agentId: r.agent_id, sim: r.sim, kind: r.kind, content: r.content, importance: r.importance, keywords: r.keywords ?? [] });

export class PgStore implements Store {
  async acquireLease(worldId: string, seconds: number) {
    const sql = await db();
    const r = await sql`update worlds set tick_lease_until = now() + make_interval(secs => ${seconds}) where id = ${worldId} and (tick_lease_until is null or tick_lease_until < now()) returning id`;
    return r.length > 0;
  }
  async releaseLease(worldId: string) {
    const sql = await db();
    await sql`update worlds set tick_lease_until = null where id = ${worldId}`;
  }
  async loadWorld(worldId: string) {
    const sql = await db();
    const [r] = await sql`select * from worlds where id = ${worldId}`;
    return r ? rowToWorld(r) : null;
  }
  async loadState(worldId: string): Promise<WorldState | null> {
    const sql = await db();
    const [w] = await sql`select * from worlds where id = ${worldId}`;
    if (!w) return null;
    const [agents, nodes, structures, wear, rels, agreements, groups, notes] = await Promise.all([
      sql`select * from agents where world_id = ${worldId} order by ordinal`,
      sql`select id, kind, x, z, qty, max_qty, scale, rot, props from nodes where world_id = ${worldId}`,
      sql`select * from structures where world_id = ${worldId}`,
      sql`select cell, wear from ground_wear where world_id = ${worldId}`,
      sql`select * from relationships where world_id = ${worldId}`,
      sql`select * from agreements where world_id = ${worldId} and status in ('proposed','active')`,
      sql`select * from groups where world_id = ${worldId}`,
      sql`select id, author_id, sim, x, z, body from notes where world_id = ${worldId} order by sim desc limit 300`,
    ]);
    const relationships = new Map<string, Relationship>();
    for (const r of rels)
      relationships.set(relKey(r.agent_id, r.other_id), { agentId: r.agent_id, otherId: r.other_id, familiarity: r.familiarity, affinity: r.affinity, interactions: r.interactions, feeling: r.feeling, knownName: r.known_name, firstMetSim: r.first_met_sim, lastSim: r.last_sim });
    return {
      world: rowToWorld(w),
      agents: agents.map(rowToAgent),
      nodes: nodes.map((n) => ({ id: n.id, kind: n.kind, x: n.x, z: n.z, qty: n.qty, maxQty: n.max_qty, scale: n.scale, rot: n.rot, props: n.props ?? {} })),
      structures: structures.map(rowToStructure),
      wear: new Map(wear.map((r) => [r.cell as number, r.wear as number])),
      relationships,
      agreements: agreements.map((g) => ({ id: g.id, proposer: g.proposer, parties: g.parties, accepted: g.accepted, declined: g.declined, text: g.text, status: g.status, sim: g.sim, groupId: g.group_id })),
      groups: groups.map((g) => ({ id: g.id, name: g.name, purpose: g.purpose, foundedSim: g.founded_sim, founders: g.founders, members: g.members, rules: g.rules, history: g.history, resources: g.resources })),
      notesNearby: notes.map((n) => ({ id: n.id, authorId: n.author_id, sim: n.sim, x: n.x, z: n.z, body: n.body })),
      ...emptyChanges(),
    };
  }
  async recentMemories(agentId: string, limit: number) {
    const sql = await db();
    const r = await sql`select * from memories where agent_id = ${agentId} order by sim desc, id desc limit ${limit}`;
    return r.map(toMem).reverse();
  }
  async recallMemories(agentId: string, keywords: string[], limit: number) {
    const sql = await db();
    const r = await sql`select * from memories where agent_id = ${agentId} and keywords && ${keywords}::text[] order by importance desc, sim desc limit ${limit}`;
    return r.map(toMem);
  }
  async coreMemories(agentId: string, limit: number) {
    const sql = await db();
    const r = await sql`select * from memories where agent_id = ${agentId} and importance >= 7 order by importance desc, sim desc limit ${limit}`;
    return r.map(toMem);
  }
  async recentThoughts(agentId: string, limit: number): Promise<ThoughtRow[]> {
    const sql = await db();
    const r = await sql`select * from thoughts where agent_id = ${agentId} and kind = 'decision' order by sim desc, id desc limit ${limit}`;
    return r.map((t) => ({ agentId: t.agent_id, sim: t.sim, kind: t.kind, reflection: t.reflection, intention: t.intention, action: t.action, outcome: t.outcome, model: t.model }));
  }
  async undeliveredCreatorMessages(worldId: string): Promise<CreatorInbound[]> {
    const sql = await db();
    const r = await sql`select * from messages where world_id = ${worldId} and from_kind = 'creator' and delivered = false order by id limit 50`;
    return r.map((m) => ({ id: Number(m.id), sim: m.sim, toKind: m.to_kind, toIds: m.to_ids, channel: m.channel, body: m.body, items: m.items, x: m.x, z: m.z }));
  }

  async commit(s: WorldState) {
    const sql = await db();
    const wid = s.world.id;
    const w = s.world;
    const json = (v: unknown) => sql.json(v as any); // eslint-disable-line @typescript-eslint/no-explicit-any
    await sql.begin(async (tx: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      await tx`update worlds set status = ${w.status}, clock_anchor_real = ${new Date(w.clock.anchorReal)}, clock_anchor_sim = ${w.clock.anchorSim}, clock_speed = ${w.clock.speed}, clock_paused = ${w.clock.paused}, pause_reason = ${w.pauseReason}, last_tick_sim = ${w.lastTickSim}, last_tick_real = ${w.lastTickReal ? new Date(w.lastTickReal) : null}, tick_count = ${w.tickCount}, weather = ${json(w.weather)}, config = ${json(w.config)} where id = ${wid}`;

      for (const a of s.agents) {
        if (!s.dirtyAgents.has(a.id)) continue;
        await tx`update agents set name = ${a.name}, name_origin = ${a.nameOrigin}, appearance = ${json(a.appearance)}, x = ${a.x}, z = ${a.z}, heading = ${a.heading}, needs = ${json(a.needs)}, status = ${a.status}, action = ${a.action ? json(a.action) : null}, intention = ${a.intention}, goals = ${json(a.goals)}, latest_reflection = ${a.latestReflection}, self_description = ${a.selfDescription}, inventory = ${json(a.inventory)}, explored = ${json(a.explored)}, knowledge = ${json(a.knowledge)}, next_decision_sim = ${a.nextDecisionSim}, pending = ${json(a.pending)}, decisions = ${a.decisions}, speech = ${a.speech ? json(a.speech) : null} where id = ${a.id}`;
      }

      const dn = s.nodes.filter((n) => s.dirtyNodes.has(n.id));
      if (dn.length)
        await tx`update nodes set qty = v.qty from (select unnest(${dn.map((n) => n.id)}::int[]) as id, unnest(${dn.map((n) => n.qty)}::float8[]) as qty) v where nodes.id = v.id and nodes.world_id = ${wid}`;

      for (const st of s.newStructures) {
        await tx`insert into structures (id, world_id, form, name, description, x, z, rot, state, progress, materials, contents, builders, owners, shared, props, created_sim, updated_sim)
          values (${st.id}, ${wid}, ${st.form}, ${st.name}, ${st.description}, ${st.x}, ${st.z}, ${st.rot}, ${st.state}, ${st.progress}, ${json(st.materials)}, ${json(st.contents)}, ${st.builders}::uuid[], ${st.owners}::uuid[], ${st.shared}, ${json(st.props)}, ${st.createdSim}, ${st.updatedSim})`;
      }
      if (s.newStructures.length) await tx`select setval(pg_get_serial_sequence('structures','id'), greatest((select max(id) from structures), 1))`;
      for (const st of s.structures) {
        if (!s.dirtyStructures.has(st.id) || s.newStructures.includes(st)) continue;
        await tx`update structures set name = ${st.name}, description = ${st.description}, state = ${st.state}, progress = ${st.progress}, materials = ${json(st.materials)}, contents = ${json(st.contents)}, builders = ${st.builders}::uuid[], owners = ${st.owners}::uuid[], shared = ${st.shared}, props = ${json(st.props)}, updated_sim = ${st.updatedSim} where id = ${st.id}`;
      }

      if (s.dirtyWear.size) {
        const cells = [...s.dirtyWear];
        await tx`insert into ground_wear (world_id, cell, wear) select ${wid}, c, w from unnest(${cells}::int[], ${cells.map((c) => s.wear.get(c) ?? 0)}::real[]) as t(c, w)
          on conflict (world_id, cell) do update set wear = excluded.wear`;
      }

      const rels = [...s.dirtyRelationships].map((k) => s.relationships.get(k)).filter(Boolean) as Relationship[];
      if (rels.length) {
        await tx`insert into relationships (world_id, agent_id, other_id, familiarity, affinity, interactions, feeling, known_name, first_met_sim, last_sim)
          select ${wid}, r.agent_id, r.other_id, r.familiarity, r.affinity, r.interactions, r.feeling, r.known_name, r.first_met_sim, r.last_sim
          from jsonb_to_recordset(${json(rels.map((r) => ({ agent_id: r.agentId, other_id: r.otherId, familiarity: r.familiarity, affinity: r.affinity, interactions: r.interactions, feeling: r.feeling, known_name: r.knownName, first_met_sim: r.firstMetSim, last_sim: r.lastSim })))})
            as r(agent_id uuid, other_id uuid, familiarity real, affinity real, interactions int, feeling text, known_name text, first_met_sim float8, last_sim float8)
          on conflict (agent_id, other_id) do update set familiarity = excluded.familiarity, affinity = excluded.affinity, interactions = excluded.interactions, feeling = excluded.feeling, known_name = excluded.known_name, last_sim = excluded.last_sim`;
      }

      for (const g of s.agreements) {
        if (!g.isNew && !s.dirtyAgreements.has(g.id)) continue;
        await tx`insert into agreements (id, world_id, proposer, parties, accepted, declined, text, status, sim, group_id)
          values (${g.id}, ${wid}, ${g.proposer}, ${g.parties}::uuid[], ${g.accepted}::uuid[], ${g.declined}::uuid[], ${g.text}, ${g.status}, ${g.sim}, ${g.groupId})
          on conflict (id) do update set accepted = excluded.accepted, declined = excluded.declined, status = excluded.status`;
      }
      if (s.agreements.some((g) => g.isNew)) await tx`select setval(pg_get_serial_sequence('agreements','id'), greatest((select max(id) from agreements), 1))`;
      for (const g of s.groups) {
        if (!g.isNew && !s.dirtyGroups.has(g.id)) continue;
        await tx`insert into groups (id, world_id, name, purpose, founded_sim, founders, members, rules, history, resources)
          values (${g.id}, ${wid}, ${g.name}, ${g.purpose}, ${g.foundedSim}, ${g.founders}::uuid[], ${g.members}::uuid[], ${json(g.rules)}, ${json(g.history)}, ${json(g.resources)})
          on conflict (id) do update set members = excluded.members, rules = excluded.rules, history = excluded.history, resources = excluded.resources`;
      }
      if (s.groups.some((g) => g.isNew)) await tx`select setval(pg_get_serial_sequence('groups','id'), greatest((select max(id) from groups), 1))`;

      if (s.newMemories.length)
        await tx`insert into memories (world_id, agent_id, sim, kind, content, importance, keywords, related)
          select ${wid}, m.agent_id, m.sim, m.kind, m.content, m.importance, coalesce(m.keywords, '{}'), coalesce(m.related, '{}')
          from jsonb_to_recordset(${json(s.newMemories.map((m) => ({ agent_id: m.agentId, sim: m.sim, kind: m.kind, content: m.content, importance: m.importance, keywords: m.keywords, related: m.related ?? [] })))})
            as m(agent_id uuid, sim float8, kind text, content text, importance smallint, keywords text[], related uuid[])`;
      if (s.newThoughts.length)
        await tx`insert into thoughts (world_id, agent_id, sim, kind, reflection, intention, action, outcome, model)
          select ${wid}, t.agent_id, t.sim, t.kind, t.reflection, t.intention, t.action, t.outcome, t.model
          from jsonb_to_recordset(${json(s.newThoughts.map((t) => ({ agent_id: t.agentId, sim: t.sim, kind: t.kind, reflection: t.reflection, intention: t.intention, action: t.action, outcome: t.outcome, model: t.model })))})
            as t(agent_id uuid, sim float8, kind text, reflection text, intention text, action jsonb, outcome text, model text)`;
      if (s.newDiary.length)
        await tx`insert into diary (world_id, agent_id, sim, title, body)
          select ${wid}, d.agent_id, d.sim, d.title, d.body from jsonb_to_recordset(${json(s.newDiary.map((d) => ({ agent_id: d.agentId, sim: d.sim, title: d.title, body: d.body })))}) as d(agent_id uuid, sim float8, title text, body text)`;
      if (s.newEvents.length)
        await tx`insert into events (world_id, sim, type, actors, x, z, summary, data, significance)
          select ${wid}, e.sim, e.type, coalesce(e.actors, '{}'), e.x, e.z, e.summary, coalesce(e.data, '{}'), e.significance
          from jsonb_to_recordset(${json(s.newEvents.map((e) => ({ sim: e.sim, type: e.type, actors: e.actors, x: e.x ?? null, z: e.z ?? null, summary: e.summary, data: e.data ?? {}, significance: e.significance })))})
            as e(sim float8, type text, actors uuid[], x float8, z float8, summary text, data jsonb, significance smallint)`;
      if (s.newMessages.length)
        await tx`insert into messages (world_id, sim, from_kind, from_id, to_kind, to_ids, channel, body, items, delivered)
          select ${wid}, m.sim, m.from_kind, m.from_id, m.to_kind, coalesce(m.to_ids, '{}'), m.channel, m.body, m.items, coalesce(m.delivered, false)
          from jsonb_to_recordset(${json(s.newMessages.map((m) => ({ sim: m.sim, from_kind: m.fromKind, from_id: m.fromId, to_kind: m.toKind, to_ids: m.toIds, channel: m.channel, body: m.body, items: m.items ?? null, delivered: m.delivered ?? false })))})
            as m(sim float8, from_kind text, from_id uuid, to_kind text, to_ids uuid[], channel text, body text, items jsonb, delivered boolean)`;
      if (s.deliveredMessageIds.length) await tx`update messages set delivered = true where id = any(${s.deliveredMessageIds}::bigint[])`;
      if (s.newNotes.length)
        await tx`insert into notes (world_id, author_id, sim, x, z, structure_id, body)
          select ${wid}, n.author_id, n.sim, n.x, n.z, n.structure_id, n.body from jsonb_to_recordset(${json(s.newNotes.map((n) => ({ author_id: n.authorId, sim: n.sim, x: n.x, z: n.z, structure_id: n.structureId, body: n.body })))})
            as n(author_id uuid, sim float8, x float8, z float8, structure_id int, body text)`;
    });
  }

  async usageToday(): Promise<UsageDay> {
    const sql = await db();
    const [r] = await sql`select coalesce(sum(calls),0)::int as calls, coalesce(sum(failures),0)::int as failures, coalesce(sum(input_tokens),0)::bigint as i, coalesce(sum(output_tokens),0)::bigint as o, coalesce(sum(cost_usd),0)::float8 as c from llm_usage where day = (now() at time zone 'utc')::date`;
    return { calls: r.calls, failures: r.failures, inputTokens: Number(r.i), outputTokens: Number(r.o), costUsd: r.c };
  }
  async addUsage(worldId: string, u: Partial<UsageDay>) {
    const sql = await db();
    await sql`insert into llm_usage (world_id, day, calls, failures, input_tokens, output_tokens, cost_usd)
      values (${worldId}, (now() at time zone 'utc')::date, ${u.calls ?? 0}, ${u.failures ?? 0}, ${u.inputTokens ?? 0}, ${u.outputTokens ?? 0}, ${u.costUsd ?? 0})
      on conflict (world_id, day) do update set calls = llm_usage.calls + excluded.calls, failures = llm_usage.failures + excluded.failures,
        input_tokens = llm_usage.input_tokens + excluded.input_tokens, output_tokens = llm_usage.output_tokens + excluded.output_tokens, cost_usd = llm_usage.cost_usd + excluded.cost_usd`;
  }
  async broadcast(worldId: string, event: string, payload: unknown) {
    const sql = await db();
    try {
      await sql`select realtime.send(${sql.json(payload as any)}::jsonb, ${event}, ${`world:${worldId}`}, false)`; // eslint-disable-line @typescript-eslint/no-explicit-any
    } catch (e) {
      console.error("broadcast failed", (e as Error).message);
    }
  }
  async saveWorld(w: World) {
    const sql = await db();
    await sql`update worlds set name = ${w.name}, status = ${w.status}, genesis_real = ${w.genesisReal ? new Date(w.genesisReal) : null}, clock_anchor_real = ${new Date(w.clock.anchorReal)}, clock_anchor_sim = ${w.clock.anchorSim}, clock_speed = ${w.clock.speed}, clock_paused = ${w.clock.paused}, pause_reason = ${w.pauseReason}, last_tick_sim = ${w.lastTickSim}, last_tick_real = ${w.lastTickReal ? new Date(w.lastTickReal) : null}, weather = ${sql.json(w.weather as any)}, config = ${sql.json(w.config as any)} where id = ${w.id}`; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  async createWorldContents(worldId: string, data: { nodes: Omit<ResourceNode, "id">[]; agents: Agent[] }) {
    const sql = await db();
    await sql.begin(async (tx: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      await tx`insert into nodes (world_id, kind, x, z, qty, max_qty, scale, rot, props)
        select ${worldId}, n.kind, n.x, n.z, n.qty, n.max_qty, n.scale, n.rot, '{}'::jsonb from jsonb_to_recordset(${tx.json(data.nodes.map((n) => ({ kind: n.kind, x: n.x, z: n.z, qty: n.qty, max_qty: n.maxQty, scale: n.scale, rot: n.rot })))})
          as n(kind text, x float8, z float8, qty float8, max_qty float8, scale real, rot real)`;
      for (const a of data.agents) {
        await tx`insert into agents (id, world_id, ordinal, name, name_origin, appearance, born_sim, x, z, heading, needs, status, inventory, explored, knowledge, next_decision_sim, pending, decisions, goals)
          values (${a.id}, ${worldId}, ${a.ordinal}, ${a.name}, ${a.nameOrigin}, ${tx.json(a.appearance)}, ${a.bornSim}, ${a.x}, ${a.z}, ${a.heading}, ${tx.json(a.needs)}, ${a.status}, '{}'::jsonb, '[]'::jsonb, ${tx.json(a.knowledge)}, ${a.nextDecisionSim}, '[]'::jsonb, 0, '[]'::jsonb)`;
        await tx`insert into events (world_id, sim, type, actors, x, z, summary, significance) values (${worldId}, ${a.bornSim}, 'birth', ${[a.id]}::uuid[], ${a.x}, ${a.z}, ${`${a.name ?? `Inhabitant #${a.ordinal}`} came into existence.`}, 5)`;
      }
      await tx`insert into events (world_id, sim, type, actors, summary, significance) values (${worldId}, ${data.agents[0]?.bornSim ?? 0}, 'genesis', '{}', ${`Genesis. The valley exists, and ${data.agents.length} beings open their eyes for the first time.`}, 5)`;
    });
  }
  async logTick(worldId: string, sim: number, ms: number, decisions: number, note: string) {
    const sql = await db();
    await sql`insert into tick_log (world_id, sim, ms, decisions, note) values (${worldId}, ${sim}, ${ms}, ${decisions}, ${note})`;
    // Keep the log short.
    if (Math.random() < 0.02) await sql`delete from tick_log where real_at < now() - interval '3 days'`;
  }
  async snapshot(worldId: string, sim: number, data: unknown) {
    const sql = await db();
    await sql`insert into snapshots (world_id, sim, data) values (${worldId}, ${sim}, ${sql.json(data as any)})`; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  async lastSnapshotSim(worldId: string) {
    const sql = await db();
    const [r] = await sql`select max(sim) as s from snapshots where world_id = ${worldId}`;
    return r?.s ?? null;
  }
}

export type { Message, WorldEvent, Agreement, Group };
