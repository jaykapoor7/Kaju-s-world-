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
