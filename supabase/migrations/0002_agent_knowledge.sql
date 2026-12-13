alter table agents add column if not exists knowledge jsonb not null default '{"places":[],"resources":{},"insights":[]}';
alter table agents add column if not exists self_description text;
alter table structures add column if not exists builder_names text;
