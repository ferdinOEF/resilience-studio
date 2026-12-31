/**
 * Postgres (Neon) access. The HTTP driver suits serverless functions: one round trip per query, no connection to keep warm.
 *
 * Which database: production uses DATABASE_URL. The Vercel-Neon integration injects the same DATABASE_URL into previews,
 * so a preview would write to the live data; previews therefore ignore it and use PILOT_DATABASE_URL when that is set
 * (a separate Neon branch), otherwise an in-memory workspace that lasts as long as the function instance.
 */
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let client: NeonQueryFunction<false, false> | null = null;

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const preview = !!env.VERCEL && env.VERCEL_ENV !== "production";
  return (preview ? env.PILOT_DATABASE_URL : env.DATABASE_URL) || undefined;
}

export function hasDatabase(): boolean {
  return !!databaseUrl();
}

export function sql(): NeonQueryFunction<false, false> {
  if (!client) {
    const url = databaseUrl();
    if (!url) throw new Error("No database is connected to this deployment");
    client = neon(url);
  }
  return client;
}
