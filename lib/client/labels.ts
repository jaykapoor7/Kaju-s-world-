// How the observer refers to things. Inhabitants without a chosen name are
// shown by their order of arrival, never by an invented name.

import { NODES, FORMS, ITEMS, type NodeKind, type ItemKind } from "../shared/rules";
import { formatSimTime } from "../shared/types";

export const agentLabel = (a: { name: string | null; ordinal: number }) => a.name ?? `Inhabitant #${a.ordinal}`;

export const nodeLabel = (kind: string) => NODES[kind as NodeKind]?.label ?? kind.replace(/_/g, " ");
export const nodeDescription = (kind: string) => NODES[kind as NodeKind]?.description ?? "";

export const formLabel = (form: string) => (form === "mystery" ? "mysterious object" : (FORMS as Record<string, { label?: string }>)[form]?.label ?? form.replace(/_/g, " "));

export const itemLabel = (k: string) => (ITEMS as Record<string, { label?: string }>)[k as ItemKind]?.label ?? k.replace(/_/g, " ");

export function simDate(sim: number) {
  return formatSimTime(sim);
}

export function ago(realIso: string | null | undefined) {
  if (!realIso) return "";
  const d = (Date.now() - new Date(realIso).getTime()) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  return `${Math.round(d / 86400)} d ago`;
}

export const ACTION_WORDS: Record<string, string> = {
  move_to: "walking",
  explore: "exploring",
  follow: "following someone",
  gather: "gathering",
  drink: "drinking",
  eat: "eating",
  rest: "resting",
  sleep: "sleeping",
  wait: "waiting",
  inspect: "examining something",
  speak: "speaking",
  give: "giving something",
  combine: "making something",
  build: "building",
  work_on: "building",
  add_fuel: "tending a fire",
  deposit: "storing things",
  take: "taking things",
  harvest: "harvesting",
  decorate: "decorating",
  write_diary: "writing",
  leave_note: "leaving a mark",
  message_creator: "addressing the creator",
};
