-- Kaju's World: persistent world state.
-- All tables are private (RLS on, no policies). Only the simulation engine's
-- own database role reads and writes them; browsers receive data through the
-- application's API and through Realtime broadcasts sent by the engine.

create table if not exists worlds (
  id text primary key,                       -- 'genesis' (canonical) or 'sandbox' (disposable test world)
  name text not null,
  kind text not null check (kind in ('canonical','test')),
  seed integer not null,
  status text not null default 'unborn' check (status in ('unborn','alive')),
  genesis_real timestamptz,
  -- World clock: sim seconds = anchor_sim + (now - anchor_real) * speed (unless paused).
  clock_anchor_real timestamptz not null default now(),
  clock_anchor_sim double precision not null default 21600, -- day 1, 06:00
  clock_speed double precision not null default 4,
  clock_paused boolean not null default true,
  pause_reason text,
  last_tick_sim double precision,
  last_tick_real timestamptz,
  tick_lease_until timestamptz,
  tick_count bigint not null default 0,
  weather jsonb not null default '{"kind":"clear","cloud":0.2,"rain":0,"wind":0.3,"temp":16}',
  config jsonb not null default '{}',
  region jsonb not null default '{"name":"The Valley","planet":{"lat":12.5,"lon":-31.0}}',
  created_at timestamptz not null default now()
);

create table if not exists agents (
  id uuid primary key default gen_random_uuid(),
  world_id text not null references worlds(id) on delete cascade,
  ordinal integer not null,
  name text,                                  -- chosen or creator-given name; null until they have one
  name_origin text,                           -- 'creator' | 'self' | 'others'
  appearance jsonb not null,
  born_sim double precision not null,
  born_real timestamptz not null default now(),
  x double precision not null,
  z double precision not null,
  heading double precision not null default 0,
  needs jsonb not null default '{"hunger":15,"thirst":20,"fatigue":5,"cold":0,"health":100}',
  status text not null default 'awake' check (status in ('awake','asleep','collapsed','departed')),
  action jsonb,                               -- current action: {type, startSim, endSim, path?, target?, ...}
  intention text,
  goals jsonb not null default '[]',
  latest_reflection text,
  inventory jsonb not null default '{}',      -- {itemKind: qty}
  explored jsonb not null default '[]',       -- explored 32 m cells
  next_decision_sim double precision not null default 0,
  pending jsonb not null default '[]',        -- stimuli awaiting the next decision (heard speech, results)
  decisions integer not null default 0,
  last_decision_real timestamptz,
  speech jsonb,                               -- latest utterance shown in the world {text, sim, to}
  created_at timestamptz not null default now(),
  unique (world_id, ordinal)
);
create index if not exists agents_world on agents(world_id);

create table if not exists memories (
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  agent_id uuid not null references agents(id) on delete cascade,
  sim double precision not null,
  kind text not null,                         -- observation | action | conversation | discovery | reflection | insight | creator | feeling
  content text not null,
  importance smallint not null default 3,
  keywords text[] not null default '{}',
  related uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists memories_agent_sim on memories(agent_id, sim desc);
create index if not exists memories_keywords on memories using gin(keywords);

create table if not exists thoughts (       -- self-authored reflections and intentions, explicitly produced for observation
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  agent_id uuid not null references agents(id) on delete cascade,
  sim double precision not null,
  kind text not null default 'decision',      -- decision | deep
  reflection text,
  intention text,
  action jsonb,
  outcome text,
  model text,
  created_at timestamptz not null default now()
);
create index if not exists thoughts_agent_sim on thoughts(agent_id, sim desc);

create table if not exists diary (
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  agent_id uuid not null references agents(id) on delete cascade,
  sim double precision not null,
  title text,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists diary_agent on diary(agent_id, sim desc);

create table if not exists relationships (
  world_id text not null references worlds(id) on delete cascade,
  agent_id uuid not null references agents(id) on delete cascade,
  other_id uuid not null references agents(id) on delete cascade,
  familiarity real not null default 0,        -- grows with shared time and conversation
  affinity real not null default 0,           -- -1..1, from their own expressed feelings and from gifts/help
  interactions integer not null default 0,
  feeling text,                               -- their own words about the other
  known_name text,                            -- what they call the other
  first_met_sim double precision,
  last_sim double precision,
  primary key (agent_id, other_id)
);

create table if not exists messages (
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  sim double precision not null,
  real_at timestamptz not null default now(),
  from_kind text not null check (from_kind in ('agent','creator')),
  from_id uuid,
  to_kind text not null check (to_kind in ('agent','creator','all','group')),
  to_ids uuid[] not null default '{}',
  channel text not null,                      -- speech | direct | letter | announcement | prayer | petition | question | request | offering | gift | feature_request
  body text not null,
  items jsonb,
  delivered boolean not null default false,
  read_by_creator boolean not null default false,
  reply_to bigint references messages(id)
);
create index if not exists messages_world on messages(world_id, sim desc);
create index if not exists messages_creator on messages(world_id, to_kind) where to_kind = 'creator';

create table if not exists events (
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  sim double precision not null,
  real_at timestamptz not null default now(),
  type text not null,
  actors uuid[] not null default '{}',
  x double precision,
  z double precision,
  summary text not null,
  data jsonb not null default '{}',
  significance smallint not null default 1    -- 1 routine .. 5 historic
);
create index if not exists events_world_sim on events(world_id, sim desc);
create index if not exists events_actors on events using gin(actors);

create table if not exists nodes (           -- natural resources and features
  id serial primary key,
  world_id text not null references worlds(id) on delete cascade,
  kind text not null,
  x double precision not null,
  z double precision not null,
  qty double precision not null,
  max_qty double precision not null,
  scale real not null default 1,
  rot real not null default 0,
  props jsonb not null default '{}'
);
create index if not exists nodes_world on nodes(world_id);

create table if not exists structures (
  id serial primary key,
  world_id text not null references worlds(id) on delete cascade,
  form text not null,
  name text,
  description text,
  x double precision not null,
  z double precision not null,
  rot real not null default 0,
  state text not null default 'building' check (state in ('building','complete','ruined')),
  progress real not null default 0,           -- labour minutes done
  materials jsonb not null default '{}',
  contents jsonb not null default '{}',       -- stored items
  builders uuid[] not null default '{}',
  owners uuid[] not null default '{}',
  shared boolean not null default false,
  props jsonb not null default '{}',          -- fire fuel, crop growth, creator flags...
  created_sim double precision not null,
  updated_sim double precision not null
);
create index if not exists structures_world on structures(world_id);

create table if not exists ground_wear (     -- footpaths emerge from repeated movement
  world_id text not null references worlds(id) on delete cascade,
  cell integer not null,
  wear real not null default 0,
  primary key (world_id, cell)
);

create table if not exists notes (           -- writing left in the world
  id serial primary key,
  world_id text not null references worlds(id) on delete cascade,
  author_id uuid references agents(id) on delete set null,
  sim double precision not null,
  x double precision not null,
  z double precision not null,
  structure_id integer references structures(id) on delete set null,
  body text not null
);

create table if not exists groups (          -- organisations and institutions, if they form
  id serial primary key,
  world_id text not null references worlds(id) on delete cascade,
  name text not null,
  purpose text,
  founded_sim double precision not null,
  founders uuid[] not null default '{}',
  members uuid[] not null default '{}',
  rules jsonb not null default '[]',
  history jsonb not null default '[]',
  resources jsonb not null default '{}'
);

create table if not exists agreements (
  id serial primary key,
  world_id text not null references worlds(id) on delete cascade,
  proposer uuid not null references agents(id) on delete cascade,
  parties uuid[] not null,
  accepted uuid[] not null default '{}',
  declined uuid[] not null default '{}',
  text text not null,
  status text not null default 'proposed' check (status in ('proposed','active','rejected','dissolved')),
  sim double precision not null,
  group_id integer references groups(id) on delete set null
);

create table if not exists llm_usage (
  world_id text not null references worlds(id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  failures integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric(12,6) not null default 0,
  primary key (world_id, day)
);

create table if not exists snapshots (
  id bigserial primary key,
  world_id text not null references worlds(id) on delete cascade,
  sim double precision not null,
  real_at timestamptz not null default now(),
  data jsonb not null
);
create index if not exists snapshots_world on snapshots(world_id, sim);

create table if not exists tick_log (
  id bigserial primary key,
  world_id text not null,
  real_at timestamptz not null default now(),
  sim double precision,
  ms integer,
  decisions integer,
  note text
);

-- Lock everything down: no anonymous or authenticated access.
do $$
declare t text;
begin
  foreach t in array array['worlds','agents','memories','thoughts','diary','relationships','messages','events','nodes','structures','ground_wear','notes','groups','agreements','llm_usage','snapshots','tick_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

insert into worlds (id, name, kind, seed, status) values
  ('genesis', 'Kaju''s World', 'canonical', 20261213, 'unborn'),
  ('sandbox', 'Test World (disposable)', 'test', 4242, 'unborn')
on conflict (id) do nothing;

-- Engine role (password set out of band, never committed):
--   create role kaju_engine login password '...';
--   grants on public tables/sequences, policy engine_all on every table, execute on realtime.send.
