# Capabilities

Actions available to inhabitants (`ACTION_TYPES` in `lib/engine/actions.ts`):

move_to, explore, follow, gather, drink, eat, rest, sleep, wait, inspect, speak,
give, combine, build, work_on, add_fuel, deposit, take, harvest, decorate,
write_diary, leave_note, message_creator (message, letter, prayer, petition,
question, request, offering, feature_request), name_self, name_place,
propose_agreement, respond_agreement, found_group, join_group.

Every action is validated (does the target exist, is it near, are materials
carried, is a tool present) and executes over sim time. Its outcome is written
back to the inhabitant as an observation and, when notable, to history.

## The creator in the world

The creator can walk the land (walk button or `g`; WASD and drag on a computer,
a joystick on a phone). Walking is unseen by default: only a camera. Choosing
"Appear to them" sends the figure's position to the engine (`worlds.presence`),
and from then on:

- inhabitants within sight perceive "the creator ... in a visible form" and are
  told once, as an urgent observation, when it first appears;
- words the creator says aloud (channel `spoken`) reach only awake beings within
  about 25 m; gifts handed over in person appear in the receiver's hands;
- an inhabitant can `speak` with `"to": ["creator"]` while the creator is within
  about 22 m; those words reach the Sanctuary as "Said to you face to face", and
  `move_to "creator"` walks toward the figure.

A presence that stops reporting for two minutes fades. Other creator powers on a
being's panel: message, walk to them, bless (take away hunger and thirst,
weariness, cold or pain) and carry them elsewhere. Each is a real, recorded
change the being experiences and remembers. Speaking, blessing or carrying runs
a tick at once, so the world responds within moments instead of at the next
heartbeat.

Names: each living being's name must be their own; `name_self` with a name
another living being already bears fails, and they are told why. At Genesis the
creator may give first words that every being hears as they wake.

## Adding a capability without resetting anyone

1. Add the action name to `ACTION_TYPES` and describe its parameters in
   `ACTION_SPEC` (`lib/engine/mind.ts`).
2. Validate and schedule it in `startAction`, and apply its effects in
   `completeAction` (`lib/engine/actions.ts`).
3. If it needs new state, add a migration under `supabase/migrations/` (additive
   columns or tables only) and extend `pg-store.ts`.
4. Optionally tell inhabitants via a creator announcement. Their memories and
   identities are untouched, and they will see the new option in their next
   decision.

New items, recipes, node kinds and structure forms are data in
`lib/shared/rules.ts`; give new forms a model in `components/world/Structures.tsx`.

## Planned (roadmap phases 3–7)
Terrain sculpting and new regions, replay from snapshots, sandboxed computing
workspaces and an internal web, email, and a planetary globe. Their data
foundations (notes, messages, groups, agreements, snapshots, region metadata)
already exist.
