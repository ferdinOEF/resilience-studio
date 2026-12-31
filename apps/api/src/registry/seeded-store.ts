/**
 * The registry as everyone sees it: the entries that ship with the code are the baseline, and the database holds what
 * people changed on top. New baseline entries appear with a deploy, without writing to the database, and "Reset to
 * baseline" only has to clear the changes.
 */
import { SEED_AUTHOR, type RegistryEntry, type RegistryStore } from "@resilience/registry";
import type { PostgresStore } from "./postgres-store";

export class SeededStore implements RegistryStore {
  private seed: Map<string, RegistryEntry>;
  constructor(seed: RegistryEntry[], private db: PostgresStore) {
    this.seed = new Map(seed.map((e) => [e.version_id, e]));
  }
  /** A stored baseline row keeps its review state and takes its content from the code. */
  private view(row: RegistryEntry): RegistryEntry {
    const s = row.author === SEED_AUTHOR ? this.seed.get(row.version_id) : undefined;
    return s ? { ...s, status: row.status, reviewer: row.reviewer, review_note: row.review_note, approved_at: row.approved_at } : row;
  }
  private merge(rows: RegistryEntry[], keep: (e: RegistryEntry) => boolean): RegistryEntry[] {
    const out = new Map([...this.seed].filter(([, e]) => keep(e)));
    for (const r of rows) if (r.author !== SEED_AUTHOR || this.seed.has(r.version_id)) out.set(r.version_id, this.view(r));
    return [...out.values()].sort((a, b) => a.id.localeCompare(b.id) || a.version - b.version);
  }
  async all() { return this.merge(await this.db.all(), () => true); }
  async versions(id: string) { return this.merge(await this.db.versions(id), (e) => e.id === id); }
  async get(vid: string) {
    const row = await this.db.get(vid);
    return row ? this.view(row) : this.seed.get(vid) ?? null;
  }
  async insert(row: RegistryEntry) { await this.db.insert(row); }
  async update(rows: RegistryEntry[]) {
    for (const r of rows) if (this.seed.has(r.version_id) && !(await this.db.get(r.version_id))) await this.db.insert(this.seed.get(r.version_id)!);
    await this.db.update(rows);
  }
  async reset() { await this.db.clear(); }
}
