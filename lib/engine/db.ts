// Postgres connection for the simulation engine (server only).
// Uses the Supabase connection pooler in transaction mode.

import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
let cached: Sql | null = null;
let cachedHost: string | null = null;

function candidates(): string[] {
  if (process.env.DATABASE_URL) return [process.env.DATABASE_URL];
  const ref = process.env.SUPABASE_PROJECT_REF ?? "krywouqohvjrqtpkjrqf";
  const pw = encodeURIComponent(process.env.KAJU_DB_PASSWORD ?? "");
  const user = `kaju_engine.${ref}`;
  const hosts = (process.env.KAJU_DB_HOSTS ?? "aws-1-us-east-1.pooler.supabase.com,aws-0-us-east-1.pooler.supabase.com,aws-2-us-east-1.pooler.supabase.com").split(",");
  return hosts.map((h) => `postgres://${user}:${pw}@${h.trim()}:6543/postgres`);
}

export async function db(): Promise<Sql> {
  if (cached) return cached;
  const errs: string[] = [];
  for (const url of candidates()) {
    const sql = postgres(url, { prepare: false, max: 4, idle_timeout: 20, connect_timeout: 10, ssl: "require" });
    try {
      await sql`select 1`;
      cached = sql;
      cachedHost = new URL(url).hostname;
      return sql;
    } catch (e) {
      errs.push(`${new URL(url).hostname}: ${(e as Error)?.message ?? e}`);
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  }
  throw new Error(`database unreachable: ${errs.join(" | ")}`);
}

export function dbHost() {
  return cachedHost;
}
