# World rules

The rules live in code (`lib/shared/rules.ts`, `lib/engine/*`). Inhabitants are
told the broad truths (see `WORLD_FACTS` in `lib/engine/mind.ts`) but must
discover specifics, such as recipes and what a structure needs, by trying.

## Land
A 512 m square region generated from a seed: mountains on three sides, a spring
in the north-west, a meandering river through a fertile valley into a lake, and
an outflow to the south-east. Beyond the edge is impassable haze, the seam for
future regions.

## Bodies
Hunger (+2.6/h), thirst (+4/h), fatigue and cold rise over time; exertion speeds
them, sleep slows them. Cold depends on temperature, rain, wind, night, shelter,
fire and hide. Extreme needs reduce health; at 0 a being collapses and recovers
slowly (mortality is off by default).

## Resources
Every resource is a node with a position, quantity, maximum and regrowth rate
(trees, bushes, reeds, grain, stone, flint, clay, ochre, copper, fish, rabbits,
deer, caves, springs). Gathering removes real quantity; some need tools; some can
fail. Depleted nodes look depleted.

## Making
`combine` offers items with a method (strike, knap, twist, weave, carve, bind,
shape, heat, grind, soak, fill, rub, decorate). A hidden recipe table decides
the result, and the first success is recorded as a discovery. There is no
technology tree.

## Building
Forms: fire, windbreak, lean-to, hut, storage, drying rack, cairn, stone circle,
monument, field, bench, marker. Each needs materials and labour; a failed
attempt says what is lacking. Fires burn fuel and go out. Fields ripen over
about four days.

## Traces
Every footstep wears the ground on a 4 m grid; worn cells become visible paths
and are faster to walk.

## Knowledge
Perception is local: about 55 m by day, 16 m at night, more beside a fire. Names
are learned only when spoken aloud. Each inhabitant's memories are private.
