// World rules: the physics of materials, food, crafting and construction.
//
// These are laws of nature, not a technology tree. Inhabitants are never shown
// these tables. They learn what materials do by inspecting, trying, failing and
// telling each other. Outcomes are always decided here, never by a model.

export type ItemKind =
  | "berries"
  | "mushrooms"
  | "nuts"
  | "wild_grain"
  | "grain_seeds"
  | "herbs"
  | "raw_fish"
  | "cooked_fish"
  | "raw_meat"
  | "cooked_meat"
  | "roasted_grain"
  | "branch"
  | "log"
  | "bark"
  | "dry_grass"
  | "fiber"
  | "reeds"
  | "stone"
  | "flint"
  | "clay"
  | "ochre"
  | "copper_ore"
  | "hide"
  | "bone"
  | "feathers"
  | "sharp_flake"
  | "hammerstone"
  | "hand_axe"
  | "cordage"
  | "digging_stick"
  | "sharpened_stick"
  | "hafted_axe"
  | "spear"
  | "basket"
  | "reed_mat"
  | "raw_pot"
  | "fired_pot"
  | "water_pot"
  | "pigment"
  | "poultice"
  | "torch"
  | "ember"
  | "fishing_line"
  | "carving";

export interface ItemDef {
  label: string;
  food?: number; // hunger relief when eaten
  water?: number; // thirst relief
  spoilsDays?: number;
  raw?: boolean;
  props: string[]; // observable physical properties, revealed on inspection
  tool?: "cutting" | "chopping" | "digging" | "piercing" | "pounding" | "carrying" | "fire" | "fishing";
  weight: number; // kg, for carrying capacity
}

export const ITEMS: Record<ItemKind, ItemDef> = {
  berries: { label: "berries", food: 7, water: 2, spoilsDays: 3, props: ["sweet", "soft", "edible"], weight: 0.1 },
  mushrooms: { label: "mushrooms", food: 6, spoilsDays: 2, props: ["earthy", "soft"], weight: 0.1 },
  nuts: { label: "nuts", food: 9, spoilsDays: 30, props: ["hard shell", "oily", "edible"], weight: 0.1 },
  wild_grain: { label: "wild grain heads", food: 3, spoilsDays: 60, raw: true, props: ["dry", "seed-bearing", "hard to chew raw"], weight: 0.1 },
  grain_seeds: { label: "grain seeds", food: 1, spoilsDays: 200, props: ["small", "dry", "could sprout in soil"], weight: 0.05 },
  herbs: { label: "herbs", food: 1, spoilsDays: 4, props: ["aromatic", "bitter", "leafy"], weight: 0.05 },
  raw_fish: { label: "raw fish", food: 6, spoilsDays: 1, raw: true, props: ["slippery", "fleshy"], weight: 0.6 },
  cooked_fish: { label: "cooked fish", food: 16, spoilsDays: 2, props: ["warm", "flaky", "nourishing"], weight: 0.5 },
  raw_meat: { label: "raw meat", food: 7, spoilsDays: 1, raw: true, props: ["fleshy", "bloody"], weight: 1 },
  cooked_meat: { label: "cooked meat", food: 22, spoilsDays: 3, props: ["warm", "rich", "nourishing"], weight: 0.9 },
  roasted_grain: { label: "roasted grain", food: 11, spoilsDays: 20, props: ["crunchy", "nutty", "nourishing"], weight: 0.1 },
  branch: { label: "branch", props: ["wooden", "light", "flammable", "long"], weight: 1 },
  log: { label: "log", props: ["wooden", "heavy", "sturdy", "flammable"], weight: 12 },
  bark: { label: "bark", props: ["fibrous", "flexible", "flammable"], weight: 0.3 },
  dry_grass: { label: "dry grass", props: ["dry", "very flammable", "light"], weight: 0.1 },
  fiber: { label: "plant fiber", props: ["stringy", "strong when twisted", "flexible"], weight: 0.05 },
  reeds: { label: "reeds", props: ["hollow", "flexible", "long", "water-loving"], weight: 0.2 },
  stone: { label: "stone", props: ["hard", "heavy", "blunt"], weight: 2, tool: "pounding" },
  flint: { label: "flint", props: ["very hard", "glassy", "fractures with sharp edges"], weight: 1 },
  clay: { label: "clay", props: ["wet", "malleable", "holds shape", "hardens when dried or heated"], weight: 2 },
  ochre: { label: "ochre", props: ["earthy", "red-brown", "stains skin and stone"], weight: 0.5 },
  copper_ore: { label: "green-streaked rock", props: ["heavy", "green and blue streaks", "unusual sheen"], weight: 3 },
  hide: { label: "animal hide", props: ["soft", "warm", "pliable"], weight: 2 },
  bone: { label: "bone", props: ["hard", "light", "can be shaped"], weight: 0.3 },
  feathers: { label: "feathers", props: ["light", "soft", "colourful"], weight: 0.02 },
  sharp_flake: { label: "sharp flake", props: ["very sharp edge", "small"], tool: "cutting", weight: 0.2 },
  hammerstone: { label: "hammerstone", props: ["rounded", "hard", "fits the hand"], tool: "pounding", weight: 1 },
  hand_axe: { label: "hand axe", props: ["sharp", "heavy edge", "fits the hand"], tool: "chopping", weight: 1 },
  cordage: { label: "cordage", props: ["strong", "flexible", "binds things"], weight: 0.1 },
  digging_stick: { label: "digging stick", props: ["pointed", "sturdy"], tool: "digging", weight: 0.8 },
  sharpened_stick: { label: "sharpened stick", props: ["pointed", "light"], tool: "piercing", weight: 0.6 },
  hafted_axe: { label: "hafted axe", props: ["sharp", "long handle", "powerful swing"], tool: "chopping", weight: 2 },
  spear: { label: "spear", props: ["long", "sharp point", "throwable"], tool: "piercing", weight: 1.5 },
  basket: { label: "basket", props: ["woven", "holds many small things"], tool: "carrying", weight: 0.5 },
  reed_mat: { label: "reed mat", props: ["woven", "flat", "insulating"], weight: 1 },
  raw_pot: { label: "unfired clay pot", props: ["fragile", "hollow", "dries hard"], weight: 1.5 },
  fired_pot: { label: "fired pot", props: ["hard", "hollow", "holds water"], weight: 1.2 },
  water_pot: { label: "pot of water", water: 30, props: ["heavy", "full of water"], weight: 3 },
  pigment: { label: "pigment paste", props: ["red", "sticky", "marks surfaces"], weight: 0.2 },
  poultice: { label: "herbal poultice", props: ["soothing", "green", "medicinal"], weight: 0.1 },
  torch: { label: "torch", props: ["burning", "gives light"], tool: "fire", weight: 0.8 },
  ember: { label: "glowing ember", props: ["hot", "fragile", "can start a fire"], tool: "fire", weight: 0.1 },
  fishing_line: { label: "fishing line", props: ["thin", "strong", "has a bone hook"], tool: "fishing", weight: 0.1 },
  carving: { label: "carving", props: ["shaped", "decorative"], weight: 0.3 },
};

export const ITEM_KINDS = Object.keys(ITEMS) as ItemKind[];

export const METHODS = ["strike", "knap", "twist", "weave", "carve", "bind", "shape", "heat", "grind", "soak", "fill", "rub", "decorate"] as const;
export type Method = (typeof METHODS)[number];

export interface Recipe {
  method: Method;
  inputs: Partial<Record<ItemKind, number>>;
  outputs: Partial<Record<ItemKind, number>>;
  needsFire?: boolean; // must be beside a burning fire
  needsWater?: boolean; // must be beside water
  minutes: number;
  successChance: number; // attempts can fail; failure consumes nothing except time unless noted
  failureNote: string;
  insight: string; // what the inhabitant observes when it works
}

// Order matters: the first recipe whose inputs are a subset of the attempt wins.
export const RECIPES: Recipe[] = [
  { method: "strike", inputs: { flint: 1, stone: 1 }, outputs: { sharp_flake: 2, stone: 1 }, minutes: 10, successChance: 0.8, failureNote: "the flint chips badly and nothing usable comes off", insight: "Striking flint with a stone breaks off flakes with razor-sharp edges." },
  { method: "strike", inputs: { flint: 2 }, outputs: { sharp_flake: 3 }, minutes: 10, successChance: 0.6, failureNote: "the pieces shatter into useless crumbs", insight: "Flint struck against flint splinters into sharp flakes." },
  { method: "knap", inputs: { flint: 1, hammerstone: 1 }, outputs: { hand_axe: 1, hammerstone: 1 }, minutes: 40, successChance: 0.6, failureNote: "the flint cracks the wrong way", insight: "Patiently knapping flint with a hammerstone shapes a heavy cutting edge, a hand axe." },
  { method: "knap", inputs: { flint: 1, stone: 1 }, outputs: { sharp_flake: 1, stone: 1 }, minutes: 30, successChance: 0.5, failureNote: "the stone is too clumsy to control the break", insight: "A plain stone can knap flint, but the result is only a flake." },
  { method: "strike", inputs: { stone: 2 }, outputs: { hammerstone: 1, stone: 1 }, minutes: 15, successChance: 0.7, failureNote: "the stones just clack together", insight: "Knocking stones together leaves one rounded and well-balanced: a good hammer." },
  { method: "twist", inputs: { fiber: 3 }, outputs: { cordage: 1 }, minutes: 20, successChance: 0.85, failureNote: "the strands slip apart", insight: "Twisting plant fibers together makes a strong cord." },
  { method: "twist", inputs: { bark: 2 }, outputs: { cordage: 1 }, minutes: 25, successChance: 0.6, failureNote: "the bark tears", insight: "Inner bark twisted tightly becomes usable cord." },
  { method: "weave", inputs: { reeds: 6 }, outputs: { basket: 1 }, minutes: 60, successChance: 0.7, failureNote: "the weave keeps unravelling", insight: "Reeds woven over and under each other form a basket that carries many things." },
  { method: "weave", inputs: { reeds: 4 }, outputs: { reed_mat: 1 }, minutes: 40, successChance: 0.85, failureNote: "the reeds won't stay flat", insight: "Reeds woven flat make a mat that keeps the cold ground away." },
  { method: "weave", inputs: { fiber: 6 }, outputs: { basket: 1 }, minutes: 70, successChance: 0.5, failureNote: "the fibers are too thin to hold a shape", insight: "Fibers can be woven into a container." },
  { method: "carve", inputs: { branch: 1, sharp_flake: 1 }, outputs: { sharpened_stick: 1, sharp_flake: 1 }, minutes: 20, successChance: 0.9, failureNote: "the flake slips", insight: "A sharp flake can whittle a branch to a point." },
  { method: "carve", inputs: { branch: 1, hand_axe: 1 }, outputs: { digging_stick: 1, hand_axe: 1 }, minutes: 20, successChance: 0.9, failureNote: "the wood splits", insight: "A branch shaped with an axe makes a sturdy digging stick." },
  { method: "carve", inputs: { bone: 1, sharp_flake: 1, cordage: 1 }, outputs: { fishing_line: 1, sharp_flake: 1 }, minutes: 45, successChance: 0.6, failureNote: "the bone snaps", insight: "A tiny bone hook tied to cord could catch fish." },
  { method: "carve", inputs: { log: 1, sharp_flake: 1 }, outputs: { carving: 1, sharp_flake: 1 }, minutes: 90, successChance: 0.7, failureNote: "the grain fights the blade", insight: "Wood can be carved into shapes that mean something." },
  { method: "carve", inputs: { bone: 1, sharp_flake: 1 }, outputs: { carving: 1, sharp_flake: 1 }, minutes: 60, successChance: 0.7, failureNote: "the bone cracks", insight: "Bone can be carved into small figures." },
  { method: "bind", inputs: { branch: 1, hand_axe: 1, cordage: 1 }, outputs: { hafted_axe: 1 }, minutes: 45, successChance: 0.7, failureNote: "the head keeps slipping off the handle", insight: "Binding an axe head to a handle gives a far stronger swing." },
  { method: "bind", inputs: { sharpened_stick: 1, sharp_flake: 1, cordage: 1 }, outputs: { spear: 1 }, minutes: 40, successChance: 0.7, failureNote: "the point won't stay on", insight: "A flake bound to a pointed shaft makes a spear." },
  { method: "shape", inputs: { clay: 2 }, outputs: { raw_pot: 1 }, minutes: 40, successChance: 0.75, failureNote: "the walls slump", insight: "Wet clay can be shaped into a hollow vessel." },
  { method: "heat", inputs: { raw_pot: 1 }, outputs: { fired_pot: 1 }, needsFire: true, minutes: 120, successChance: 0.65, failureNote: "the pot cracks in the heat", insight: "Clay left in fire turns hard as stone." },
  { method: "heat", inputs: { raw_fish: 1 }, outputs: { cooked_fish: 1 }, needsFire: true, minutes: 15, successChance: 0.95, failureNote: "it falls into the coals", insight: "Fish cooked over fire is warm and far more filling." },
  { method: "heat", inputs: { raw_meat: 1 }, outputs: { cooked_meat: 1 }, needsFire: true, minutes: 25, successChance: 0.95, failureNote: "it burns black", insight: "Meat cooked over fire is rich and nourishing." },
  { method: "heat", inputs: { wild_grain: 2 }, outputs: { roasted_grain: 1, grain_seeds: 1 }, needsFire: true, minutes: 15, successChance: 0.9, failureNote: "the grain scorches", insight: "Roasting grain heads makes them good to eat, and loosens seeds." },
  { method: "heat", inputs: { branch: 1, dry_grass: 1 }, outputs: { torch: 1 }, needsFire: true, minutes: 5, successChance: 0.95, failureNote: "it smoulders out", insight: "A branch with grass catches fire and can carry light." },
  { method: "rub", inputs: { branch: 2, dry_grass: 1 }, outputs: { ember: 1, branch: 1 }, minutes: 45, successChance: 0.35, failureNote: "the wood grows hot and smokes, but no ember forms", insight: "Spinning one stick hard against another, over dry grass, can make a glowing ember." },
  { method: "rub", inputs: { branch: 1, bark: 1, dry_grass: 1 }, outputs: { ember: 1 }, minutes: 45, successChance: 0.3, failureNote: "smoke, but no ember", insight: "Friction between wood and bark, over grass, can birth an ember." },
  { method: "strike", inputs: { flint: 1, copper_ore: 1 }, outputs: { sharp_flake: 1, copper_ore: 1 }, minutes: 10, successChance: 0.5, failureNote: "sparks fly but nothing catches", insight: "The green-streaked rock throws sparks when struck with flint." },
  { method: "grind", inputs: { ochre: 1, stone: 1 }, outputs: { pigment: 1, stone: 1 }, needsWater: true, minutes: 20, successChance: 0.9, failureNote: "it stays gritty", insight: "Ochre ground with water becomes a red paste that marks anything." },
  { method: "grind", inputs: { herbs: 2, stone: 1 }, outputs: { poultice: 1, stone: 1 }, minutes: 15, successChance: 0.85, failureNote: "the leaves are too dry", insight: "Crushed herbs make a soothing paste." },
  { method: "grind", inputs: { wild_grain: 2, stone: 1 }, outputs: { grain_seeds: 2, stone: 1 }, minutes: 15, successChance: 0.85, failureNote: "the husks won't separate", insight: "Pounding grain heads frees the seeds inside." },
  { method: "fill", inputs: { fired_pot: 1 }, outputs: { water_pot: 1 }, needsWater: true, minutes: 2, successChance: 1, failureNote: "", insight: "A fired pot holds water and can carry it far from the river." },
];

export function findRecipe(method: Method, items: Partial<Record<ItemKind, number>>): Recipe | null {
  for (const r of RECIPES) {
    if (r.method !== method) continue;
    let ok = true;
    for (const [k, n] of Object.entries(r.inputs)) {
      if ((items[k as ItemKind] ?? 0) < (n ?? 0)) ok = false;
    }
    if (!ok) continue;
    // Every offered material must be used by the recipe (no free extras).
    for (const k of Object.keys(items)) if (!(k in r.inputs)) ok = false;
    if (ok) return r;
  }
  return null;
}

// ----------------------------------------------------------------------------
// Construction forms. Requirements are hidden; a failed attempt names what is
// lacking in physical terms ("it needs more long branches").

export type StructureForm =
  | "fire"
  | "windbreak"
  | "lean_to"
  | "hut"
  | "storage"
  | "drying_rack"
  | "cairn"
  | "stone_circle"
  | "monument"
  | "field"
  | "bench"
  | "marker";

export interface FormDef {
  label: string;
  needs: Partial<Record<ItemKind, number>>;
  anyOf?: Partial<Record<ItemKind, number>>[]; // alternative material sets (first satisfied wins)
  workMinutes: number; // total labour, shared between builders
  shelter: number; // 0..1 protection from weather
  warmth: number; // warmth given to those beside it
  capacity?: number; // storage slots / sleepers
  lacksHint: Partial<Record<ItemKind, string>>;
}

export const FORMS: Record<StructureForm, FormDef> = {
  fire: { label: "fire", needs: { branch: 3, dry_grass: 1 }, anyOf: [{ ember: 1 }, { torch: 1 }], workMinutes: 15, shelter: 0, warmth: 0.9, lacksHint: { branch: "fuel wood", dry_grass: "dry tinder", ember: "something already burning, or a way to make an ember" } },
  windbreak: { label: "windbreak", needs: { branch: 6 }, workMinutes: 60, shelter: 0.3, warmth: 0.2, lacksHint: { branch: "more branches to stack against the wind" } },
  lean_to: { label: "lean-to", needs: { branch: 8, cordage: 1 }, anyOf: [{ reeds: 6 }, { bark: 4 }, { dry_grass: 8 }], workMinutes: 150, shelter: 0.7, warmth: 0.4, capacity: 2, lacksHint: { branch: "long branches for the frame", cordage: "something to tie the frame together", reeds: "material to cover the roof" } },
  hut: { label: "hut", needs: { log: 4, branch: 12, cordage: 3 }, anyOf: [{ reeds: 16 }, { bark: 10 }, { hide: 4 }], workMinutes: 600, shelter: 0.95, warmth: 0.6, capacity: 4, lacksHint: { log: "heavy logs for the frame", branch: "many branches for the walls", cordage: "lots of binding cord", reeds: "a great deal of roofing material" } },
  storage: { label: "storage", needs: { branch: 4 }, anyOf: [{ reeds: 6 }, { stone: 6 }, { basket: 2 }], workMinutes: 90, shelter: 0, warmth: 0, capacity: 40, lacksHint: { branch: "branches for a frame", reeds: "material to enclose it", stone: "stones to line it" } },
  drying_rack: { label: "drying rack", needs: { branch: 6, cordage: 2 }, workMinutes: 60, shelter: 0, warmth: 0, lacksHint: { branch: "upright poles", cordage: "cord to tie the cross-pieces" } },
  cairn: { label: "cairn", needs: { stone: 5 }, workMinutes: 30, shelter: 0, warmth: 0, lacksHint: { stone: "more stones to pile up" } },
  stone_circle: { label: "stone circle", needs: { stone: 12 }, workMinutes: 180, shelter: 0, warmth: 0, lacksHint: { stone: "many more stones" } },
  monument: { label: "monument", needs: {}, anyOf: [{ stone: 10 }, { log: 3 }, { carving: 1, stone: 4 }], workMinutes: 240, shelter: 0, warmth: 0, lacksHint: { stone: "a great deal of stone", log: "large timbers" } },
  field: { label: "planted field", needs: { grain_seeds: 4 }, workMinutes: 90, shelter: 0, warmth: 0, lacksHint: { grain_seeds: "seeds to sow" } },
  bench: { label: "bench", needs: { log: 1, stone: 2 }, workMinutes: 40, shelter: 0, warmth: 0, lacksHint: { log: "a log to sit on", stone: "stones to prop it" } },
  marker: { label: "marker", needs: { branch: 1 }, workMinutes: 5, shelter: 0, warmth: 0, lacksHint: { branch: "a stick to plant in the ground" } },
};

export const FORM_KINDS = Object.keys(FORMS) as StructureForm[];

// Returns the material set used, or a description of what is missing.
export function resolveMaterials(form: StructureForm, have: Partial<Record<ItemKind, number>>): { ok: true; use: Partial<Record<ItemKind, number>> } | { ok: false; lacking: string[] } {
  const def = FORMS[form];
  const use: Partial<Record<ItemKind, number>> = {};
  const lacking: string[] = [];
  for (const [k, n] of Object.entries(def.needs)) {
    const kk = k as ItemKind;
    if ((have[kk] ?? 0) < (n ?? 0)) lacking.push(def.lacksHint[kk] ?? `more ${ITEMS[kk].label}`);
    else use[kk] = n;
  }
  if (def.anyOf) {
    const alt = def.anyOf.find((set) => Object.entries(set).every(([k, n]) => (have[k as ItemKind] ?? 0) - (use[k as ItemKind] ?? 0) >= (n ?? 0)));
    if (!alt) {
      const first = Object.keys(def.anyOf[0])[0] as ItemKind;
      lacking.push(def.lacksHint[first] ?? "some other material");
    } else for (const [k, n] of Object.entries(alt)) use[k as ItemKind] = (use[k as ItemKind] ?? 0) + (n ?? 0);
  }
  return lacking.length ? { ok: false, lacking } : { ok: true, use };
}

// ----------------------------------------------------------------------------
// Natural resource nodes.

export type NodeKind =
  | "pine"
  | "broadleaf"
  | "fruit_tree"
  | "nut_tree"
  | "berry_bush"
  | "mushroom_patch"
  | "herb_patch"
  | "reed_bed"
  | "fiber_plants"
  | "wild_grain"
  | "deadfall"
  | "loose_stones"
  | "flint_nodules"
  | "clay_bank"
  | "ochre_vein"
  | "copper_outcrop"
  | "fish_shoal"
  | "rabbit_warren"
  | "deer_herd"
  | "cave"
  | "spring";

export interface NodeDef {
  label: string;
  yields: Partial<Record<ItemKind, number>>; // per successful gather
  maxQty: number;
  regenPerDay: number;
  gatherMinutes: number;
  requiresTool?: ItemDef["tool"][]; // any of these tools is needed
  bareHandsYields?: Partial<Record<ItemKind, number>>; // what can be had without the tool
  successChance?: number;
  blocking?: boolean;
  description: string;
}

export const NODES: Record<NodeKind, NodeDef> = {
  pine: { label: "pine tree", yields: { log: 1, branch: 2, bark: 1 }, maxQty: 6, regenPerDay: 0.05, gatherMinutes: 60, requiresTool: ["chopping"], bareHandsYields: { branch: 1, dry_grass: 0 }, blocking: true, description: "a tall resinous pine" },
  broadleaf: { label: "broadleaf tree", yields: { log: 1, branch: 3, bark: 1 }, maxQty: 6, regenPerDay: 0.05, gatherMinutes: 60, requiresTool: ["chopping"], bareHandsYields: { branch: 1 }, blocking: true, description: "a spreading leafy tree" },
  fruit_tree: { label: "fruit tree", yields: { berries: 4 }, maxQty: 30, regenPerDay: 3, gatherMinutes: 15, blocking: true, description: "a small tree hung with soft fruit" },
  nut_tree: { label: "nut tree", yields: { nuts: 4 }, maxQty: 40, regenPerDay: 2, gatherMinutes: 20, blocking: true, description: "a broad tree dropping hard-shelled nuts" },
  berry_bush: { label: "berry bush", yields: { berries: 5 }, maxQty: 30, regenPerDay: 4, gatherMinutes: 12, description: "a bush heavy with dark berries" },
  mushroom_patch: { label: "mushroom patch", yields: { mushrooms: 3 }, maxQty: 12, regenPerDay: 2, gatherMinutes: 10, description: "pale mushrooms in the damp leaf litter" },
  herb_patch: { label: "herb patch", yields: { herbs: 3 }, maxQty: 15, regenPerDay: 2, gatherMinutes: 10, description: "low aromatic plants" },
  reed_bed: { label: "reed bed", yields: { reeds: 4 }, maxQty: 60, regenPerDay: 6, gatherMinutes: 15, description: "tall reeds standing in the shallows" },
  fiber_plants: { label: "fibrous plants", yields: { fiber: 3, dry_grass: 1 }, maxQty: 40, regenPerDay: 4, gatherMinutes: 15, description: "tall stringy-stemmed plants" },
  wild_grain: { label: "wild grasses", yields: { wild_grain: 4, dry_grass: 2 }, maxQty: 40, regenPerDay: 3, gatherMinutes: 20, description: "tall grasses heavy with seed heads" },
  deadfall: { label: "deadfall", yields: { branch: 3, dry_grass: 1, bark: 1 }, maxQty: 30, regenPerDay: 1.5, gatherMinutes: 15, description: "fallen branches and dry wood" },
  loose_stones: { label: "loose stones", yields: { stone: 2 }, maxQty: 60, regenPerDay: 0.2, gatherMinutes: 10, description: "rounded stones of many sizes" },
  flint_nodules: { label: "flint nodules", yields: { flint: 1 }, maxQty: 20, regenPerDay: 0.1, gatherMinutes: 20, description: "dark glassy lumps in chalky gravel" },
  clay_bank: { label: "clay bank", yields: { clay: 2 }, maxQty: 80, regenPerDay: 1, gatherMinutes: 20, bareHandsYields: { clay: 1 }, requiresTool: ["digging"], description: "a slick grey bank of fine mud" },
  ochre_vein: { label: "ochre seam", yields: { ochre: 1 }, maxQty: 30, regenPerDay: 0.1, gatherMinutes: 25, description: "red-brown earth staining the rock" },
  copper_outcrop: { label: "streaked outcrop", yields: { copper_ore: 1 }, maxQty: 15, regenPerDay: 0, gatherMinutes: 45, requiresTool: ["pounding"], description: "rock streaked green and blue" },
  fish_shoal: { label: "fish", yields: { raw_fish: 1 }, maxQty: 25, regenPerDay: 4, gatherMinutes: 40, requiresTool: ["piercing", "fishing"], bareHandsYields: { raw_fish: 1 }, successChance: 0.5, description: "silver fish moving in the water" },
  rabbit_warren: { label: "rabbit warren", yields: { raw_meat: 1, hide: 1, bone: 1 }, maxQty: 10, regenPerDay: 1, gatherMinutes: 60, requiresTool: ["piercing"], successChance: 0.35, description: "burrows in the turf, with rabbits darting about" },
  deer_herd: { label: "deer", yields: { raw_meat: 4, hide: 2, bone: 3 }, maxQty: 8, regenPerDay: 0.3, gatherMinutes: 120, requiresTool: ["piercing"], successChance: 0.25, description: "a few wary deer grazing" },
  cave: { label: "cave", yields: {}, maxQty: 0, regenPerDay: 0, gatherMinutes: 0, description: "a dark opening in the rock, dry and sheltered inside" },
  spring: { label: "spring", yields: {}, maxQty: 0, regenPerDay: 0, gatherMinutes: 0, description: "clear water welling from the ground" },
};
