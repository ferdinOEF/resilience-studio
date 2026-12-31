/**
 * Registry store selection: Postgres when a database is connected (see db.ts), otherwise an in-memory store. Both start
 * from the entries that ship with the code. Without a database, changes last as long as the function instance: allowed in
 * local development and in the open pilot, refused elsewhere.
 */
import { buildSeed, MemoryStore, RegistryService, type RegistryStore } from "@resilience/registry";
import { pilotOpen } from "../auth";
import { hasDatabase } from "../db";
import { PostgresStore } from "./postgres-store";
import { SeededStore } from "./seeded-store";

const SEED = buildSeed().entries;
let memory: MemoryStore | null = null;

export function registryStore(): RegistryStore {
  if (hasDatabase()) return new SeededStore(SEED, new PostgresStore());
  if (!memory) memory = new MemoryStore(SEED);
  return memory;
}

export function registryService(): RegistryService {
  return new RegistryService(registryStore(), pilotOpen());
}

export async function resetRegistry(): Promise<void> {
  if (hasDatabase()) await new SeededStore(SEED, new PostgresStore()).reset();
  memory = null;
}

export function writesAllowed(): { ok: boolean; reason?: string } {
  if (hasDatabase() || pilotOpen() || !process.env.VERCEL) return { ok: true };
  return { ok: false, reason: "No database is connected to this deployment, so changes cannot be kept." };
}
