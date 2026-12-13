import { PgStore } from "../engine/pg-store";
let store: PgStore | null = null;
export function getStore() {
  return (store ??= new PgStore());
}
export const WORLD_IDS = ["genesis", "sandbox"] as const;
export function worldParam(req: Request) {
  const w = new URL(req.url).searchParams.get("w") ?? "genesis";
  return (WORLD_IDS as readonly string[]).includes(w) ? w : "genesis";
}
