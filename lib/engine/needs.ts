// Bodies: hunger, thirst, fatigue, cold and health change over time with
// activity, weather, shelter and fire. These are real constraints, not stats
// for show.

import { isDark, simDayTime, type Agent } from "../shared/types";
import type { Ctx } from "./context";

const clamp = (v: number, a = 0, b = 100) => Math.min(b, Math.max(a, v));

export function updateNeeds(ctx: Ctx, a: Agent, dtSim: number) {
  if (dtSim <= 0 || a.status === "departed") return;
  const h = dtSim / 3600;
  const n = a.needs;
  const asleep = a.status === "asleep";
  const exertion = a.action?.type === "move_to" || a.action?.type === "explore" || a.action?.type === "gather" || a.action?.type === "build" ? 1.35 : 1;

  n.hunger = clamp(n.hunger + h * 2.6 * (asleep ? 0.55 : exertion));
  n.thirst = clamp(n.thirst + h * 4.0 * (asleep ? 0.5 : exertion));

  // Cold: drift towards what the conditions say.
  const w = ctx.world.weather;
  const dark = isDark(ctx.now);
  const shelter = ctx.shelterAt(a);
  const fire = ctx.litFireNear(a, 7);
  let target = clamp((14 - w.temp) * 4 + w.rain * 30 + w.wind * 10 + (dark ? 12 : 0));
  if (shelter) target *= 1 - shelter.shelter * 0.7;
  if (fire) target *= 0.25;
  if (ctx.count(a.inventory, "hide") > 0) target *= 0.8;
  n.cold = clamp(n.cold + (target - n.cold) * Math.min(1, h * 1.5));

  if (asleep) {
    const quality = shelter ? 1.25 : 1;
    n.fatigue = clamp(n.fatigue - h * 13 * quality * (n.cold > 60 ? 0.6 : 1));
  } else {
    n.fatigue = clamp(n.fatigue + h * 5.2 * exertion);
  }

  // Health suffers under extreme need and slowly mends when needs are met.
  let dh = 0;
  if (n.hunger > 92) dh -= 2.5 * h;
  if (n.thirst > 92) dh -= 4 * h;
  if (n.cold > 85) dh -= 2 * h;
  if (n.fatigue > 97) dh -= 1 * h;
  if (dh === 0 && n.hunger < 60 && n.thirst < 60 && n.cold < 60) dh = (asleep ? 2 : 1) * h;
  n.health = clamp(n.health + dh);

  for (const k of ["hunger", "thirst", "fatigue", "cold", "health"] as const) n[k] = Math.round(n[k] * 10) / 10;

  if (n.health <= 0 && a.status !== "collapsed") {
    a.status = "collapsed";
    a.action = null;
    ctx.event({ type: "collapse", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} collapsed from exhaustion and deprivation.`, significance: 4 });
    ctx.memory(a, "experience", "My body gave out. Everything went dark.", 9);
  } else if (a.status === "collapsed" && n.health > 15) {
    a.status = "awake";
    a.nextDecisionSim = ctx.now;
    ctx.event({ type: "recover", actors: [a.id], x: a.x, z: a.z, summary: `${ctx.publicName(a)} came back to awareness.`, significance: 3 });
    ctx.memory(a, "experience", "I woke after collapsing. I am weak, but alive.", 8);
  }
  if (a.status === "collapsed") {
    // A collapsed body slowly recovers enough to wake (mortality is off by default).
    n.health = clamp(n.health + h * 1.5);
    n.thirst = clamp(n.thirst - h * 1); // dew, rest
  }
  ctx.touchAgent(a);
}

export function describeNeeds(a: Agent): string {
  const n = a.needs;
  const word = (v: number, low: string, mid: string, high: string, extreme: string) => (v < 30 ? low : v < 60 ? mid : v < 85 ? high : extreme);
  return [
    `hunger ${Math.round(n.hunger)}/100 (${word(n.hunger, "satisfied", "peckish", "hungry", "starving")})`,
    `thirst ${Math.round(n.thirst)}/100 (${word(n.thirst, "fine", "thirsty", "parched", "desperate for water")})`,
    `fatigue ${Math.round(n.fatigue)}/100 (${word(n.fatigue, "fresh", "a little tired", "tired", "exhausted")})`,
    `cold ${Math.round(n.cold)}/100 (${word(n.cold, "comfortable", "cool", "cold", "freezing")})`,
    `health ${Math.round(n.health)}/100`,
  ].join("; ");
}

export function wakeTime(ctx: Ctx, a: Agent): boolean {
  const { hour } = simDayTime(ctx.now);
  if (a.needs.thirst > 80 || a.needs.hunger > 85 || a.needs.cold > 85) return true;
  if (a.needs.fatigue < 8 && hour >= 5 && hour < 20) return true;
  if (a.needs.fatigue < 3) return true;
  return false;
}
