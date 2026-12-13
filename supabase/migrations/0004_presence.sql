-- The creator's presence when walking in the world (position, and whether
-- the inhabitants can see them). Written by the presence endpoint only; the
-- engine reads it each tick and never overwrites it.
alter table worlds add column if not exists presence jsonb;

-- Where in-person (spoken) creator messages were said, so only those within
-- earshot hear them.
alter table messages add column if not exists x real;
alter table messages add column if not exists z real;
