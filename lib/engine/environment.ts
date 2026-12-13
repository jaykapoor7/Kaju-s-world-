// Nature keeps moving whether or not anyone is watching: weather drifts,
// plants regrow, fires burn down, sown fields ripen.

import { createNoise2D } from "simplex-noise";
import { mulberry32 } from "../shared/rng";
import { NODES } from "../shared/rules";
import { isDark, simDayTime, SIM_DAY, type Weather } from "../shared/types";
import type { Ctx } from "./context";

const noiseCache = new Map<number, (x: number, y: number) => number>();
function weatherNoise(seed: number) {
  let n = noiseCache.get(seed);
  if (!n) {
    n = createNoise2D(mulberry32(seed ^ 0xa11ce));
    noiseCache.set(seed, n);
  }
  return n;
}

export function naturalWeather(seed: number, sim: number): Weather {
  const n = weatherNoise(seed);
  const h = sim / 3600;
  const cloud = Math.min(1, Math.max(0, 0.42 + 0.55 * n(h / 20, 1.3) + 0.15 * n(h / 5, 7.1)));
  const wetness = n(h / 14, 33.3);
  const rain = cloud > 0.72 && wetness > 0.05 ? Math.min(1, (cloud - 0.72) * 3.5 * (0.5 + wetness)) : 0;
  const wind = Math.min(1, Math.max(0, 0.3 + 0.45 * n(h / 9, 91.7)));
  const { frac } = simDayTime(sim);
  const daily = Math.sin((frac - 0.33) * Math.PI * 2); // warmest mid-afternoon
  const temp = 15 + 7 * daily - cloud * 3 - rain * 2 + 3 * n(h / 60, 5.5);
  const fog = cloud < 0.6 && frac > 0.18 && frac < 0.3 && n(h / 7, 2.2) > 0.45;
  let kind: Weather["kind"] = "clear";
  if (rain > 0.55 && wind > 0.6) kind = "storm";
  else if (rain > 0.05) kind = "rain";
  else if (fog) kind = "fog";
  else if (cloud > 0.75) kind = "overcast";
  else if (cloud > 0.45) kind = "cloudy";
  return { kind, cloud: +cloud.toFixed(2), rain: +rain.toFixed(2), wind: +wind.toFixed(2), temp: +temp.toFixed(1) };
}

export function updateEnvironment(ctx: Ctx, prevSim: number) {
  const now = ctx.now;
  const dt = Math.max(0, now - prevSim);
  const w = ctx.world;

  // Weather (creator overrides last until their set time).
  const natural = naturalWeather(w.seed, now);
  const ov = w.weather.override;
  if (ov && ov.untilSim > now) {
    const forced: Weather = { ...natural, kind: ov.kind, override: ov };
    if (ov.kind === "rain") forced.rain = Math.max(0.5, natural.rain);
    if (ov.kind === "storm") Object.assign(forced, { rain: 0.9, wind: 0.9, cloud: 1 });
    if (ov.kind === "clear") Object.assign(forced, { rain: 0, cloud: 0.1 });
    if (ov.kind === "fog") Object.assign(forced, { rain: 0, cloud: 0.5 });
    if (ov.kind === "snow") Object.assign(forced, { rain: 0.6, cloud: 1, temp: Math.min(natural.temp, -1) });
    w.weather = forced;
  } else {
    if (ov && w.kind === "canonical") ctx.event({ type: "weather", actors: [], summary: `The creator's weather passed; the sky returned to its own ways.`, significance: 1 });
    w.weather = natural;
  }
  w.weather.cloud = +w.weather.cloud.toFixed(2);
  ctx.state.worldDirty = true;
  if (dt <= 0) return;

  // Regrowth.
  const days = dt / SIM_DAY;
  for (const n of ctx.state.nodes) {
    const def = NODES[n.kind];
    if (!def || def.regenPerDay <= 0 || n.qty >= n.maxQty) continue;
    const before = n.qty;
    n.qty = Math.min(n.maxQty, n.qty + def.regenPerDay * days);
    if (Math.floor(before) !== Math.floor(n.qty)) ctx.touchNode(n);
  }

  // Fires burn fuel; rain hastens their end.
  for (const s of ctx.state.structures) {
    if (s.form === "fire" && s.state === "complete" && s.props.lit) {
      const fuel = Number(s.props.fuel ?? 0) - (dt / 60) * (1 + w.weather.rain * 2);
      s.props.fuel = Math.max(0, fuel);
      if (fuel <= 0) {
        s.props.lit = false;
        s.props.wentOutSim = now;
        ctx.event({ type: "fire_out", actors: s.builders, x: s.x, z: s.z, summary: `${s.name ?? "A fire"} burned down to cold ashes.`, significance: 1 });
      }
      ctx.touchStructure(s);
    }
    if (s.form === "field" && s.state === "complete") {
      const growth = Number(s.props.growth ?? 0);
      if (growth < 1) {
        // About four days to ripen; slower in cold, faster with rain.
        const rate = (1 / 4) * (w.weather.temp > 8 ? 1 : 0.4) * (1 + w.weather.rain * 0.3);
        s.props.growth = Math.min(1, growth + rate * days);
        if (s.props.growth === 1 && growth < 1) ctx.event({ type: "harvest_ready", actors: s.owners, x: s.x, z: s.z, summary: `The grain sown in ${s.name ?? "a field"} has ripened.`, significance: 2 });
        ctx.touchStructure(s);
      }
    }
  }
}

export function isNight(sim: number) {
  return isDark(sim);
}
