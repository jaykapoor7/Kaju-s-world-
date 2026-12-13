"use client";
import { useEffect } from "react";
import { useWorld } from "@/lib/client/world-store";
import { simDayTime } from "@/lib/shared/types";

/** Synthesised ambience (wind, water, rain, night insects); no audio files needed. */
export function Ambience() {
  useEffect(() => {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ac = new Ctx();
    const noiseBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b = (b + 0.02 * w) / 1.02; // brown-ish
      d[i] = b * 3.5;
    }
    const src = () => {
      const s = ac.createBufferSource();
      s.buffer = noiseBuf;
      s.loop = true;
      s.start();
      return s;
    };
    // Wind
    const wind = src();
    const wf = ac.createBiquadFilter();
    wf.type = "lowpass";
    wf.frequency.value = 500;
    const wg = ac.createGain();
    wg.gain.value = 0.15;
    wind.connect(wf).connect(wg).connect(ac.destination);
    // Rain (white-ish, high-passed)
    const rainBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const rd = rainBuf.getChannelData(0);
    for (let i = 0; i < rd.length; i++) rd[i] = Math.random() * 2 - 1;
    const rain = ac.createBufferSource();
    rain.buffer = rainBuf;
    rain.loop = true;
    rain.start();
    const rf = ac.createBiquadFilter();
    rf.type = "highpass";
    rf.frequency.value = 1200;
    const rg = ac.createGain();
    rg.gain.value = 0;
    rain.connect(rf).connect(rg).connect(ac.destination);
    // Crickets at night
    const cg = ac.createGain();
    cg.gain.value = 0;
    cg.connect(ac.destination);
    const osc = ac.createOscillator();
    osc.frequency.value = 4400;
    const am = ac.createOscillator();
    am.frequency.value = 18;
    const amg = ac.createGain();
    amg.gain.value = 0.5;
    am.connect(amg.gain);
    osc.connect(amg).connect(cg);
    osc.start();
    am.start();
    const t = setInterval(() => {
      const s = useWorld.getState();
      const w = s.world?.weather;
      const { hour } = simDayTime(s.simNow());
      const night = hour < 5 || hour >= 20 ? 1 : 0;
      const now = ac.currentTime;
      wg.gain.setTargetAtTime(0.06 + (w?.wind ?? 0.3) * 0.25, now, 2);
      wf.frequency.setTargetAtTime(300 + (w?.wind ?? 0.3) * 900 + Math.random() * 200, now, 1.5);
      rg.gain.setTargetAtTime((w?.rain ?? 0) * 0.08, now, 2);
      cg.gain.setTargetAtTime(night * (1 - (w?.rain ?? 0)) * 0.006, now, 3);
    }, 1000);
    return () => {
      clearInterval(t);
      void ac.close();
    };
  }, []);
  return null;
}
