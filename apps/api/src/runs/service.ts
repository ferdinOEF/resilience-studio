/**
 * Runs as answers to questions. A scenario has one key (packages/meta-mind scenarioKey) and the registry one
 * fingerprint; together they name the run. The same question with the same values finds the existing run, a changed size
 * or an approved registry edit gives a new name and therefore a new run.
 */
import { createHash } from "node:crypto";
import { PORTED_CHAIN_CONTRACTS } from "@resilience/contracts";
import { AREA, RETURN_PERIODS, SOLUTION_BY_ID, type Placement, type ReturnPeriod } from "@resilience/core";
import { DeterministicLiaison, ecologyFor, libraryCoverage, PANJIM_LIBRARY, portedChainAgents, scenarioKey, StubMetaMind, type Outlay, type RunRecord, type ScenarioSpec } from "@resilience/meta-mind";
import { PANJIM, resolveAll, type Resolved } from "@resilience/registry";
import { z } from "zod";
import { registryStore } from "../registry";
import { currentContracts, runStore } from "./stores";

const lonlat = z.tuple([z.number().min(73).max(75), z.number().min(14.5).max(16)]);
export const PlacementSchema = z.object({
  id: z.string().max(80),
  solutionId: z.string().refine((s) => s in SOLUTION_BY_ID, "unknown solution"),
  segmentId: z.string().refine((s) => AREA.segments.some((x) => x.id === s), "unknown frontage"),
  params: z.record(z.string(), z.number().finite()),
  geometry: z.object({ type: z.literal("Point"), coordinates: lonlat }).optional()
}).transform((p): Placement => {
  // sizes stay inside the catalogue's limits, and only known parameters reach the model
  const params: Record<string, number> = {};
  for (const d of SOLUTION_BY_ID[p.solutionId].instanceParams) if (p.params[d.key] !== undefined) params[d.key] = Math.min(d.max, Math.max(d.min, p.params[d.key]));
  return { ...p, params };
});

export const DO_NOTHING = { id: "do-nothing", label: "Do nothing (today's measures)", placements: [] as Placement[] };
export const ScenarioSchema = z.object({
  place: z.literal("panjim").default("panjim"),
  hazard: z.enum(["rain", "surge", "flood", "compound", "slr", "landslide"]).default("rain"),
  return_periods: z.array(z.union([z.literal(1), z.literal(10), z.literal(50), z.literal(100)])).min(1).default([...RETURN_PERIODS] as ReturnPeriod[]),
  horizon: z.enum(["today", "2050", "2100"]).default("2050"),
  year: z.number().int().min(2025).max(2100).optional(),
  pathway: z.enum(["ssp126", "ssp245", "ssp585"]).default("ssp245"),
  headline_rp: z.union([z.literal(1), z.literal(10), z.literal(50), z.literal(100)]).default(50),
  solution_set: z.object({ id: z.string().min(1).max(200), label: z.string().min(1).max(200), placements: z.array(PlacementSchema).max(60) }).default(DO_NOTHING),
  bunds_failed: z.boolean().optional(),
  mala: z.enum(["working", "stopped", "before_2023"]).optional(),
  without: z.array(z.enum(["mangroves", "khazans"])).max(2).optional()
});

/** One spelling per scenario: named horizons for 2025, 2050 and 2100, one event for sea-level rise, no empty options. */
export function normalise(s: ScenarioSpec): ScenarioSpec {
  const { year, bunds_failed, mala, without, ...rest } = s;
  const horizon = year === undefined ? s.horizon : year === 2025 ? "today" : year === 2050 ? "2050" : year === 2100 ? "2100" : year < 2050 ? "today" : year < 2100 ? "2050" : "2100";
  const between = year !== undefined && ![2025, 2050, 2100].includes(year);
  const rps = s.hazard === "slr" ? [s.headline_rp ?? 50] : [...new Set([...s.return_periods, s.headline_rp ?? 50])].sort((a, b) => a - b);
  return { ...rest, horizon, headline_rp: s.headline_rp ?? 50, return_periods: rps as ReturnPeriod[], ...(between ? { year } : {}), ...(bunds_failed ? { bunds_failed } : {}), ...(mala && mala !== "working" ? { mala } : {}), ...(without?.length ? { without: [...new Set(without)].sort() } : {}) };
}

/** The do-nothing cells that are worked out ahead. */
export const libraryScenarios = (): ScenarioSpec[] => libraryCoverage("panjim", PANJIM_LIBRARY, []).cells.map((k) => normalise(ScenarioSchema.parse({ hazard: k.hazard, horizon: k.horizon, pathway: k.pathway }) as ScenarioSpec));

export function fingerprint(resolved: Map<string, Resolved>): string {
  const h = createHash("sha256");
  for (const id of [...resolved.keys()].sort()) { const e = resolved.get(id)!.entry; h.update(`${e.version_id}=${JSON.stringify(e.value)};`); }
  return h.digest("hex").slice(0, 16);
}
export const runIdFor = (s: ScenarioSpec, registry: string): string => `run_${createHash("sha256").update(`${scenarioKey(s)}#${registry}`).digest("hex").slice(0, 20)}`;

const metaMind = new StubMetaMind();
export const readRun = (run: RunRecord): Outlay => metaMind.read(run);

export async function resolvedNow() {
  return resolveAll(await registryStore().all(), PANJIM, { allowUnapproved: true });
}

const HAZARD_TEXT: Record<string, string> = { rain: "Heavy rain at high tide", surge: "Cyclone surge", flood: "River flood", compound: "Surge and river flood", slr: "Sea-level rise", landslide: "Landslide" };
/** Work a scenario out now. Pure apart from the clock: nothing is stored here. */
export async function computeRun(scenario: ScenarioSpec, by: string, resolved: Map<string, Resolved>, question?: string): Promise<RunRecord> {
  const contracts = await currentContracts(PORTED_CHAIN_CONTRACTS);
  const plan = metaMind.plan(question ?? `${HAZARD_TEXT[scenario.hazard]}, 1-in-${scenario.headline_rp}, ${scenario.year ?? scenario.horizon}, ${scenario.solution_set.label}`, scenario);
  const liaison = new DeterministicLiaison({ agents: portedChainAgents(resolved), contracts, resolved, keepCells: true, ecology: (s, rp) => ecologyFor(resolved, s, rp) });
  const run = await liaison.execute(plan, by);
  run.log.unshift(...metaMind.log.filter((l) => l.data?.plan_id === plan.id));
  metaMind.read(run);
  run.log.push(...metaMind.log.filter((l) => l.data?.run_id === run.id));
  // the shared instance keeps nothing between requests
  metaMind.log.length = 0; metaMind.plans.length = 0;
  run.id = runIdFor(scenario, fingerprint(resolved));
  return run;
}

const inFlight = new Map<string, Promise<RunRecord>>();
/** The run that answers a scenario with today's registry: an existing one, or a new one if `allow` lets it. */
export async function answer(raw: ScenarioSpec, by: string, allow: () => string | null, question?: string): Promise<{ run: RunRecord; reused: boolean } | { wait: string }> {
  const scenario = normalise(raw);
  const resolved = await resolvedNow();
  const id = runIdFor(scenario, fingerprint(resolved));
  const existing = await runStore().get(id);
  if (existing && existing.status === "ok") return { run: existing, reused: true };
  const pending = inFlight.get(id);
  if (pending) return { run: await pending, reused: true };
  const wait = allow();
  if (wait) return { wait };
  const job = computeRun(scenario, by, resolved, question).then(async (run) => { if (run.status === "ok") await runStore().insert(run); return run; }).finally(() => inFlight.delete(id));
  inFlight.set(id, job);
  return { run: await job, reused: false };
}
