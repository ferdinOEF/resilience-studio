/**
 * Runs: the answer to a scenario for the studio (/view), the run log and audit export for the admin side, and the
 * library of do-nothing cells. In the pilot, results show without sign-off; a registry edit makes the next request run
 * again with the new value.
 */
import { Hono, type Context } from "hono";
import { costOf, costOfSet, footprintsOf } from "@resilience/core";
import { exportAudit, libraryCoverage, markStale, PANJIM_LIBRARY, type RunRecord, type ScenarioSpec } from "@resilience/meta-mind";
import { getLayer } from "@resilience/places";
import { requireUser, pilotOpen, sessionUser } from "../auth";
import { RunLimiter, visitorOf } from "../pilot/guards";
import { registryStore, writesAllowed } from "../registry";
import { answer, DO_NOTHING, readRun, ScenarioSchema } from "../runs/service";
import { runStore } from "../runs/stores";
import { centresFor } from "../studio/centres";
import { cellsGeoJSON, extentGeoJSON, newlyFloodedGeoJSON, zoneStats } from "../studio/geometry";

export const runs = new Hono();
const limiter = new RunLimiter();

function parseScenario(raw: unknown): { scenario: ScenarioSpec } | { error: string } {
  const parsed = ScenarioSchema.safeParse(raw ?? {});
  if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  return { scenario: parsed.data as ScenarioSpec };
}

async function solve(c: Context, raw: unknown, question?: string): Promise<{ run: RunRecord; reused: boolean } | Response> {
  const p = parseScenario(raw);
  if ("error" in p) return c.json({ error: p.error, code: "invalid" }, 400);
  const r = await answer(p.scenario, sessionUser(c)?.email ?? "Visitor", () => limiter.take(visitorOf(c)), question);
  if ("wait" in r) return c.json({ error: r.wait, code: "limit" }, 429);
  if (r.run.status !== "ok") return c.json({ error: "The model could not finish this scenario. Try a different size or place.", code: "run_failed" }, 500);
  return r;
}

const zonesOf = (run: RunRecord) => zoneStats(run, getLayer("panjim", "neighbourhoods")!.data as Parameters<typeof zoneStats>[1]);

/** Everything the studio shows for a scenario: numbers, flood map, neighbourhoods, relief centres, cost and footprints. */
runs.post("/view", async (c) => {
  if (!sessionUser(c)) return c.json({ error: "Sign in required", code: "unauthenticated" }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { scenario?: unknown };
  const r = await solve(c, body.scenario);
  if (r instanceof Response) return r;
  const { run } = r, placements = run.plan.scenario.solution_set.placements, footprints = footprintsOf(placements);
  return c.json({
    run: summarize(run),
    extent: extentGeoJSON(run),
    ...zonesOf(run),
    centres: centresFor(run),
    cost: costOfSet(placements),
    placements: placements.map((p) => ({ id: p.id, cost: costOf(p), footprint: cellsGeoJSON(footprints.get(p.id) ?? [], { id: p.id, solution: p.solutionId }) }))
  });
});

/** Land under water in the chosen year that the same event would leave dry today. */
runs.post("/sea-level-difference", async (c) => {
  if (!sessionUser(c)) return c.json({ error: "Sign in required", code: "unauthenticated" }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { scenario?: Record<string, unknown> };
  const later = await solve(c, body.scenario);
  if (later instanceof Response) return later;
  const now = await solve(c, { ...body.scenario, year: 2025 });
  if (now instanceof Response) return now;
  return c.json({ ...newlyFloodedGeoJSON(now.run, later.run), run_id: later.run.id });
});

/** Run a scenario from the admin side: any hazard and solution set; the answer is reused when nothing changed. */
runs.post("/", requireUser("run"), async (c) => {
  const w = writesAllowed();
  if (!w.ok) return c.json({ error: w.reason, code: "read_only" }, 503);
  const body = (await c.req.json().catch(() => ({}))) as { question?: string; scenario?: unknown };
  const r = await solve(c, body.scenario, typeof body.question === "string" ? body.question.slice(0, 300) : undefined);
  if (r instanceof Response) return r;
  return c.json({ run: summarize(r.run), outlay: readRun(r.run), reused: r.reused }, r.reused ? 200 : 201);
});

runs.get("/", async (c) => {
  const all = await registryStore().all();
  const limit = Math.min(500, Math.max(1, Number(c.req.query("limit") ?? 100) || 100));
  const list = (await runStore().list({ place: c.req.query("place") ?? undefined, limit })).map((r) => markStale(r, all));
  // the registry versions a run read are on its own page; in a list they would be most of the response
  return c.json({ runs: list.map((r) => ({ ...summarize(r), registry_versions: undefined })) });
});

runs.get("/library", async (c) => {
  const all = await registryStore().all();
  const list = (await runStore().list({ place: "panjim", limit: 1000 })).map((r) => markStale(r, all));
  return c.json({ place: "panjim", dimensions: PANJIM_LIBRARY, ...libraryCoverage("panjim", PANJIM_LIBRARY, list) });
});

/** The latest do-nothing result per hazard for a place. */
runs.get("/studio/:place", async (c) => {
  const place = c.req.param("place");
  if (place !== "panjim") return c.json({ place, modelled: false, reason: "The model covers Panjim." });
  const all = await registryStore().all();
  const byHazard: Record<string, ReturnType<typeof summarize>> = {};
  for (const r of (await runStore().list({ place, limit: 1000 })).map((x) => markStale(x, all))) {
    const s = r.plan.scenario;
    if (r.status !== "ok" || s.solution_set.id !== DO_NOTHING.id || byHazard[s.hazard] || (!pilotOpen() && (!r.chain_signed_off || r.stale))) continue;
    byHazard[s.hazard] = summarize(r);
  }
  return c.json({ place, modelled: Object.keys(byHazard).length > 0, reason: null, runs: byHazard });
});

async function open(c: Context): Promise<RunRecord | Response> {
  const run = await runStore().get(c.req.param("id")!);
  if (!run) return c.json({ error: "This run is no longer kept. Open the scenario again to work it out." }, 404);
  const fresh = markStale(run, await registryStore().all());
  if (!sessionUser(c) && (!fresh.chain_signed_off || fresh.stale)) return c.json({ error: "Sign in required", code: "unauthenticated" }, 401);
  return fresh;
}

runs.get("/:id", async (c) => {
  const run = await open(c);
  if (run instanceof Response) return run;
  const { result, ...rest } = run;
  const cells = c.req.query("cells") === "1";
  return c.json({ run: { ...rest, result: result ? { ...result, depth_cells: cells ? result.depth_cells : undefined, depth_cell_count: result.depth_cells?.length ?? 0 } : null }, outlay: readRun(run) });
});

runs.get("/:id/audit", async (c) => {
  const run = await open(c);
  if (run instanceof Response) return run;
  c.header("content-disposition", `attachment; filename="${run.id}-audit.json"`);
  return c.json(exportAudit(run, await registryStore().all()));
});

/** Flood extent polygons of the run's headline event (central bound), by depth band and behind-bund flag. */
runs.get("/:id/extent", async (c) => {
  const run = await open(c);
  if (run instanceof Response) return run;
  return c.json({ run_id: run.id, return_period: run.result?.headline_return_period ?? null, bound: "central", depth_band_m: 0.5, data: extentGeoJSON(run) });
});

runs.get("/:id/zones", async (c) => {
  const run = await open(c);
  if (run instanceof Response) return run;
  return c.json({ run_id: run.id, layer: getLayer("panjim", "neighbourhoods")!.layer, ...zonesOf(run) });
});

export function summarize(run: RunRecord) {
  const { result, log, steps, handoffs, ...rest } = run;
  return { ...rest, steps: steps.length, handoffs: { total: handoffs.filter((h) => h.step > 0).length, failed: handoffs.filter((h) => !h.ok).length }, log_entries: log.length, result: result ? { totals: result.totals, headline_return_period: result.headline_return_period, per_segment: result.per_segment, annual: result.annual, by_return_period: result.by_return_period, people_in_flood: result.people_in_flood, ecology: result.ecology, notes: result.notes } : null };
}
