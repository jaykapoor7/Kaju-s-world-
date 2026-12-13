import { createTerrain, describeDirection, REGION_SIZE, type Terrain } from "../shared/terrain";

let cached: Terrain | null = null;
export function clientTerrain(seed: number): Terrain {
  if (!cached || cached.seed !== seed) cached = createTerrain(seed);
  return cached;
}

const BIOME_WORDS: Record<string, string> = {
  lake: "in the lake",
  river: "in the river",
  shore: "on the shore",
  meadow: "in a meadow",
  grassland: "on open grassland",
  forest: "in the forest",
  foothills: "in the foothills",
  rock: "on rocky ground",
  alpine: "high on the mountainside",
  snow: "among the snowfields",
};

/** A plain description of a place, as an observer would put it. */
export function describePlace(seed: number, x: number, z: number) {
  const t = clientTerrain(seed);
  const b = BIOME_WORDS[t.biomeAt(x, z)] ?? "";
  const ld = Math.hypot(x - t.lake.x, z - t.lake.z) - t.lake.r;
  const rd = t.riverDistance(x, z).d;
  let near = "";
  if (ld < 40) near = ld < 6 ? "at the lake's edge" : `${Math.round(ld)} m ${describeDirection(x - t.lake.x, z - t.lake.z)} of the lake`;
  else if (rd < 30) near = rd < 6 ? "by the river" : `${Math.round(rd)} m from the river`;
  else {
    const cx = x - REGION_SIZE / 2;
    const cz = z - REGION_SIZE / 2;
    near = Math.hypot(cx, cz) < 70 ? "in the heart of the valley" : `in the ${describeDirection(cx, cz)} of the valley`;
  }
  return [b, near].filter(Boolean).join(", ");
}
