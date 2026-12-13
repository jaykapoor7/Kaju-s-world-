"use client";
// Walking in the world: shared, per-frame state that lives outside React so
// movement stays smooth. The joystick and keyboard write input; the walk rig
// in the scene reads it, moves the walker and the camera.

export const walkInput = { fx: 0, fz: 0, run: false, lookX: 0, lookY: 0 };

export const walker = {
  x: 256,
  z: 256,
  y: 0,
  yaw: 0, // direction the camera looks, radians; 0 looks toward -z (north)
  pitch: 0.18,
  speed: 0, // current ground speed, for animation
  said: null as null | { text: string; until: number },
};

/** Place the walker a few metres from a point, facing it. */
export function placeWalkerNear(x: number, z: number, away = 6) {
  walker.x = x;
  walker.z = z + away;
  walker.yaw = 0;
}

/** Where the camera looks, shared with the minimap. */
export const cameraState = { x: 256, z: 256, yaw: 0, dist: 300 };

/** Where each inhabitant is drawn right now (smoothed), written by the renderer. */
export const livePos = new Map<string, { x: number; y: number; z: number; heading: number }>();
