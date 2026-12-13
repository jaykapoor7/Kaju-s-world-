// Time-of-day and weather palette shared by sky, lights, fog and water.

import * as THREE from "three";
import { simDayTime, type Weather } from "@/lib/shared/types";

export interface Atmos {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  ambient: THREE.Color;
  ambientIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  night: number; // 0 day .. 1 deep night
  stars: number;
}

const C = (h: string) => new THREE.Color(h);
const lerpC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));

const DAY_TOP = C("#5d9ad6");
const DAY_HOR = C("#cfe3ee");
const DUSK_TOP = C("#3a4f8a");
const DUSK_HOR = C("#f2a66b");
const NIGHT_TOP = C("#070b1c");
const NIGHT_HOR = C("#1b2440");
const OVERCAST_TOP = C("#8a96a3");
const OVERCAST_HOR = C("#c3cad0");

export function atmosphere(sim: number, w: Weather | null | undefined): Atmos {
  const { frac } = simDayTime(sim);
  const ang = (frac - 0.25) * Math.PI * 2; // sun rises ~06:00, sets ~18:00
  const elev = Math.sin(ang);
  const az = Math.cos(ang);
  const sunDir = new THREE.Vector3(az * 0.85, elev, -0.35 + az * 0.1).normalize();
  const moonDir = new THREE.Vector3(-az * 0.8, -elev * 0.9 + 0.25, 0.3).normalize();
  const day = Math.min(1, Math.max(0, (elev + 0.05) / 0.35));
  const dusk = Math.max(0, 1 - Math.abs(elev - 0.02) / 0.22);
  const night = 1 - Math.min(1, Math.max(0, (elev + 0.18) / 0.25));
  const cloud = w?.cloud ?? 0.2;
  const rain = w?.rain ?? 0;
  const gloom = Math.min(1, Math.max(0, (cloud - 0.45) * 1.6 + rain * 0.6));

  let top = lerpC(NIGHT_TOP, DAY_TOP, day);
  let hor = lerpC(NIGHT_HOR, DAY_HOR, day);
  top = lerpC(top, DUSK_TOP, dusk * 0.6);
  hor = lerpC(hor, DUSK_HOR, dusk * 0.85);
  top = lerpC(top, lerpC(NIGHT_TOP, OVERCAST_TOP, day), gloom);
  hor = lerpC(hor, lerpC(NIGHT_HOR, OVERCAST_HOR, day), gloom);

  const sunColor = lerpC(C("#ffd2a0"), C("#fff4e0"), Math.min(1, elev * 3));
  const sunIntensity = Math.max(0, day) * (2.6 - gloom * 1.9);
  const ambient = lerpC(C("#3a4c7a"), lerpC(C("#bcd3e6"), C("#b8bcc0"), gloom), day);
  const ambientIntensity = 0.45 + day * 0.45;
  const fog = hor.clone().lerp(top, 0.15);
  let fogDensity = 0.0016 + gloom * 0.0018 + night * 0.0008;
  if (w?.kind === "fog") fogDensity = 0.012;
  if (w?.kind === "storm") fogDensity += 0.002;
  return { sunDir, moonDir, sunColor, sunIntensity, ambient, ambientIntensity, skyTop: top, skyHorizon: hor, fog, fogDensity, night, stars: night * (1 - gloom * 0.85) };
}
