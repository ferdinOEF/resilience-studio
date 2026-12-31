/**
 * Postgres stores for runs, the sign-off queue and model status, plus the in-memory fallbacks used without a database.
 */
import type { ModelContract } from "@resilience/contracts";
import { MemoryRunStore, MemorySignOffStore, type RunRecord, type RunStore, type SignOffItem, type SignOffStore } from "@resilience/meta-mind";
import { hasDatabase, sql } from "../db";
import { baselineRuns } from "../pilot/baseline";
import { baselineFindings } from "../pilot/findings";

export class PostgresRunStore implements RunStore {
  async insert(run: RunRecord) {
    await sql()`insert into runs (id, created_at, requested_by, place, hazard, status, stale, chain_signed_off, duration_ms, record)
      values (${run.id}, ${run.created_at}, ${run.requested_by}, ${run.plan.scenario.place}, ${run.plan.scenario.hazard}, ${run.status}, ${run.stale}, ${run.chain_signed_off}, ${run.duration_ms}, ${JSON.stringify(run)}::jsonb) on conflict (id) do nothing`;
  }
  async trim(max: number) {
    await sql()`delete from runs where id in (select id from runs order by created_at desc offset ${max})`;
  }
  async clear() {
    await sql()`delete from runs`;
  }
  async update(run: RunRecord) {
    await sql()`update runs set status = ${run.status}, stale = ${run.stale}, chain_signed_off = ${run.chain_signed_off}, duration_ms = ${run.duration_ms}, record = ${JSON.stringify(run)}::jsonb where id = ${run.id}`;
  }
  async get(id: string) {
    const rows = await sql()`select record from runs where id = ${id}`;
    return rows.length ? ((rows[0] as { record: RunRecord }).record) : null;
  }
  /** Without the flood cells, which only a single run needs: they are most of a record. */
  async list(opts: { place?: string; limit?: number } = {}) {
    const limit = opts.limit ?? 200;
    const rows = opts.place
      ? await sql()`select record #- '{result,depth_cells}' as record from runs where place = ${opts.place} order by created_at desc limit ${limit}`
      : await sql()`select record #- '{result,depth_cells}' as record from runs order by created_at desc limit ${limit}`;
    return (rows as { record: RunRecord }[]).map((r) => r.record);
  }
}

export class PostgresSignOffStore implements SignOffStore {
  async insert(i: SignOffItem) {
    await sql()`insert into signoff_items (id, kind, title, reasoning, payload, proposed_by, status, created_at, decided_by, decided_at, decision_note)
      values (${i.id}, ${i.kind}, ${i.title}, ${i.reasoning}, ${JSON.stringify(i.payload)}::jsonb, ${i.proposed_by}, ${i.status}, ${i.created_at}, ${i.decided_by}, ${i.decided_at}, ${i.decision_note})`;
  }
  async update(i: SignOffItem) {
    await sql()`update signoff_items set status = ${i.status}, decided_by = ${i.decided_by}, decided_at = ${i.decided_at}, decision_note = ${i.decision_note} where id = ${i.id}`;
  }
  async clear() {
    await sql()`delete from signoff_items`;
  }
  async get(id: string) {
    const rows = await sql()`select * from signoff_items where id = ${id}`;
    return rows.length ? fromSignOffRow(rows[0] as Record<string, unknown>) : null;
  }
  async list(status?: SignOffItem["status"]) {
    const rows = status ? await sql()`select * from signoff_items where status = ${status} order by created_at desc` : await sql()`select * from signoff_items order by created_at desc`;
    return (rows as Record<string, unknown>[]).map(fromSignOffRow);
  }
}

function fromSignOffRow(r: Record<string, unknown>): SignOffItem {
  return {
    id: r.id as string, kind: r.kind as SignOffItem["kind"], title: r.title as string, reasoning: r.reasoning as string, payload: r.payload as Record<string, unknown>,
    proposed_by: r.proposed_by as string, status: r.status as SignOffItem["status"], created_at: new Date(r.created_at as string).toISOString(),
    decided_by: (r.decided_by as string) ?? null, decided_at: r.decided_at ? new Date(r.decided_at as string).toISOString() : null, decision_note: (r.decision_note as string) ?? null
  };
}

export interface ModelStatusRow {
  model_id: string;
  calibration_status: ModelContract["calibration"]["status"];
  events: ModelContract["calibration"]["events"];
  signed_off_by: string | null;
  signed_off_at: string | null;
  updated_by: string | null;
}

export interface ModelStatusStore {
  all(): Promise<ModelStatusRow[]>;
  set(row: ModelStatusRow): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryModelStatusStore implements ModelStatusStore {
  private rows = new Map<string, ModelStatusRow>();
  async all() {
    return [...this.rows.values()];
  }
  async set(row: ModelStatusRow) {
    this.rows.set(row.model_id, row);
  }
  async clear() {
    this.rows.clear();
  }
}

export class PostgresModelStatusStore implements ModelStatusStore {
  async all() {
    const rows = await sql()`select model_id, calibration_status, events, signed_off_by, signed_off_at, updated_by from model_status`;
    return (rows as Record<string, unknown>[]).map((r) => ({ model_id: r.model_id as string, calibration_status: r.calibration_status as ModelStatusRow["calibration_status"], events: (r.events as ModelStatusRow["events"]) ?? [], signed_off_by: (r.signed_off_by as string) ?? null, signed_off_at: r.signed_off_at ? new Date(r.signed_off_at as string).toISOString() : null, updated_by: (r.updated_by as string) ?? null }));
  }
  async set(row: ModelStatusRow) {
    await sql()`insert into model_status (model_id, calibration_status, events, signed_off_by, signed_off_at, updated_at, updated_by)
      values (${row.model_id}, ${row.calibration_status}, ${JSON.stringify(row.events)}::jsonb, ${row.signed_off_by}, ${row.signed_off_at}, now(), ${row.updated_by})
      on conflict (model_id) do update set calibration_status = excluded.calibration_status, events = excluded.events, signed_off_by = excluded.signed_off_by, signed_off_at = excluded.signed_off_at, updated_at = now(), updated_by = excluded.updated_by`;
  }
  async clear() {
    await sql()`delete from model_status`;
  }
}

/* ---------------------------------------------------------------- shared items (saved comparisons) */

export interface SavedItem { id: string; created_at: string; name: string; record: Record<string, unknown> }
export interface ItemStore {
  list(): Promise<SavedItem[]>;
  get(id: string): Promise<SavedItem | null>;
  save(i: SavedItem): Promise<void>;
  remove(id: string): Promise<boolean>;
  clear(): Promise<void>;
}
export class MemoryItemStore implements ItemStore {
  private items = new Map<string, SavedItem>();
  async list() { return [...this.items.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)); }
  async get(id: string) { return this.items.get(id) ?? null; }
  async save(i: SavedItem) { this.items.set(i.id, i); }
  async remove(id: string) { return this.items.delete(id); }
  async clear() { this.items.clear(); }
}
/** The table is created on first use (the same statement as migrations/0004), so the pilot needs no database command. */
export class PostgresItemStore implements ItemStore {
  private static ready: Promise<unknown> | null = null;
  private async db() {
    await (PostgresItemStore.ready ??= sql()`create table if not exists saved_comparisons (id text primary key, created_at timestamptz not null, name text not null, record jsonb not null)`);
    return sql();
  }
  private row = (r: Record<string, unknown>): SavedItem => ({ id: r.id as string, created_at: new Date(r.created_at as string).toISOString(), name: r.name as string, record: r.record as Record<string, unknown> });
  async list() { return ((await (await this.db())`select * from saved_comparisons order by created_at desc limit 200`) as Record<string, unknown>[]).map(this.row); }
  async get(id: string) { const r = (await (await this.db())`select * from saved_comparisons where id = ${id}`) as Record<string, unknown>[]; return r.length ? this.row(r[0]) : null; }
  async save(i: SavedItem) { await (await this.db())`insert into saved_comparisons (id, created_at, name, record) values (${i.id}, ${i.created_at}, ${i.name}, ${JSON.stringify(i.record)}::jsonb) on conflict (id) do update set name = excluded.name, record = excluded.record`; }
  async remove(id: string) { return ((await (await this.db())`delete from saved_comparisons where id = ${id} returning id`) as unknown[]).length > 0; }
  async clear() { await (await this.db())`delete from saved_comparisons`; }
}

/* ---------------------------------------------------------------- baselines that ship with the code */

/** Library runs worked out ahead (scripts/build-baseline.ts). Always present, never deleted; visitor runs are added beside them. */
const BASELINE = new Map(baselineRuns().map((r) => [r.id, r]));
/** Runs people start are kept up to this number; the oldest go first. */
export const MAX_VISITOR_RUNS = 150;

export class BaselineRunStore implements RunStore {
  constructor(private inner: RunStore & { trim(max: number): Promise<void>; clear(): Promise<void> }) {}
  async insert(run: RunRecord) {
    if (BASELINE.has(run.id)) return;
    await this.inner.insert(run);
    if (Math.random() < 0.1) await this.inner.trim(MAX_VISITOR_RUNS);
  }
  async update(run: RunRecord) { if (!BASELINE.has(run.id)) await this.inner.update(run); }
  async get(id: string) { return BASELINE.get(id) ?? this.inner.get(id); }
  async list(opts: { place?: string; limit?: number } = {}) {
    const mine = await this.inner.list(opts);
    const base = [...BASELINE.values()].filter((r) => !opts.place || r.plan.scenario.place === opts.place);
    return [...mine.filter((r) => !BASELINE.has(r.id)), ...base];
  }
  async clear() { await this.inner.clear(); }
}
class TrimmedMemoryRunStore extends MemoryRunStore {
  async trim(max: number) { for (const r of (await this.list()).slice(max)) this.runs.delete(r.id); }
  async clear() { this.runs.clear(); }
}

/** Findings proposed with the code (the policy board) come first; decisions people make are stored on top. */
export class BaselineSignOffStore implements SignOffStore {
  private base = new Map(baselineFindings().map((i) => [i.id, i]));
  constructor(private inner: SignOffStore & { clear(): Promise<void> }) {}
  async insert(i: SignOffItem) { await this.inner.insert(i); }
  async update(i: SignOffItem) {
    if (this.base.has(i.id) && !(await this.inner.get(i.id))) await this.inner.insert(i);
    else await this.inner.update(i);
  }
  async get(id: string) { return (await this.inner.get(id)) ?? this.base.get(id) ?? null; }
  async list(status?: SignOffItem["status"]) {
    const out = new Map(this.base);
    for (const i of await this.inner.list()) out.set(i.id, i);
    return [...out.values()].filter((i) => !status || i.status === status).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  }
  async clear() { await this.inner.clear(); }
}
class ClearableSignOffStore extends MemorySignOffStore { async clear() { this.items.clear(); } }

/* ---------------------------------------------------------------- selection */

const memory = { runs: new TrimmedMemoryRunStore(), signoff: new ClearableSignOffStore(), models: new MemoryModelStatusStore(), items: new MemoryItemStore() };

export function runStore(): BaselineRunStore {
  return new BaselineRunStore(hasDatabase() ? new PostgresRunStore() : memory.runs);
}
export function signOffStore(): BaselineSignOffStore {
  return new BaselineSignOffStore(hasDatabase() ? new PostgresSignOffStore() : memory.signoff);
}
export function modelStatusStore(): ModelStatusStore {
  return hasDatabase() ? new PostgresModelStatusStore() : memory.models;
}
export function itemStore(): ItemStore {
  return hasDatabase() ? new PostgresItemStore() : memory.items;
}

/** Back to what ships with the code: decisions, model records and saved comparisons go; the baseline runs stay. */
export async function resetWorkspace(): Promise<void> {
  await signOffStore().clear();
  await modelStatusStore().clear();
  await itemStore().clear();
  await runStore().clear();
}

/** Contracts as they stand: the code's defaults with the admin's calibration status applied. */
export async function currentContracts(contracts: ModelContract[]): Promise<ModelContract[]> {
  const rows = await modelStatusStore().all();
  const byId = new Map(rows.map((r) => [r.model_id, r]));
  return contracts.map((c) => {
    const s = byId.get(c.id);
    return s ? { ...c, calibration: { status: s.calibration_status, events: s.events, signed_off_by: s.signed_off_by, signed_off_at: s.signed_off_at } } : c;
  });
}
