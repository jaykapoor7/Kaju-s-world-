// Physical appearance only: how a body looks, never who someone is.
// Generated once at birth from a seed; inhabitants may later change what
// they wear and how they style themselves.

import { mulberry32, pick, range } from "./rng";
import type { Appearance } from "./types";

const SKIN = ["#f1c9a5", "#e0ac83", "#c68e63", "#a86f4c", "#8a5638", "#6b3f29", "#f5d6bd", "#d29a6f"];
const HAIR = ["#1d1612", "#3b2518", "#5b3a22", "#8a5a2b", "#b07a3c", "#d6b06a", "#2c2c34", "#7a3a22", "#c9c4bd"];
const CLOTH = ["#b7a57f", "#8f9b6b", "#a9825c", "#c7b892", "#7d8a74", "#9c7b6a", "#b59b74", "#8b8f80"];
const ACCENT = ["#c2603a", "#d4a43a", "#5f8a8b", "#8c5a7a", "#6d8f4e", "#b5523b", "#4f6d8f", "#c98a3e"];
const STYLES: Appearance["hairStyle"][] = ["short", "long", "tied", "curly", "shaved"];

export function generateAppearance(seed: number): Appearance {
  const r = mulberry32(seed);
  return {
    skin: pick(r, SKIN),
    hair: pick(r, HAIR),
    hairStyle: pick(r, STYLES),
    cloth: pick(r, CLOTH),
    accent: pick(r, ACCENT),
    height: +range(r, 1.55, 1.9).toFixed(2),
    build: +range(r, 0.88, 1.12).toFixed(2),
  };
}

const HAIR_WORDS: Record<string, string> = {
  "#1d1612": "black",
  "#3b2518": "dark brown",
  "#5b3a22": "brown",
  "#8a5a2b": "chestnut",
  "#b07a3c": "copper",
  "#d6b06a": "golden",
  "#2c2c34": "blue-black",
  "#7a3a22": "auburn",
  "#c9c4bd": "silver",
};
const ACCENT_WORDS: Record<string, string> = {
  "#c2603a": "rust-red",
  "#d4a43a": "ochre-yellow",
  "#5f8a8b": "teal",
  "#8c5a7a": "plum",
  "#6d8f4e": "moss-green",
  "#b5523b": "brick-red",
  "#4f6d8f": "slate-blue",
  "#c98a3e": "amber",
};

// How others perceive someone they cannot yet name.
export function describeAppearance(a: Appearance): string {
  const tall = a.height > 1.8 ? "tall" : a.height < 1.65 ? "short" : "medium-height";
  const hair = a.hairStyle === "shaved" ? "a shaved head" : `${a.hairStyle === "curly" ? "curly " : a.hairStyle === "long" ? "long " : a.hairStyle === "tied" ? "tied-back " : "short "}${HAIR_WORDS[a.hair] ?? "dark"} hair`;
  return `a ${tall} being with ${hair} and a ${ACCENT_WORDS[a.accent] ?? "coloured"} sash`;
}
