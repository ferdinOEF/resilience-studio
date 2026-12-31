import { afterEach, describe, expect, it } from "vitest";
import { buildSeed, PANJIM, resolveAll } from "@resilience/registry";
import { createApp } from "../src/app";
import { baselineRuns } from "../src/pilot/baseline";
import { RunLimiter } from "../src/pilot/guards";
import { computeRun, libraryScenarios } from "../src/runs/service";

const app = createApp();
const HOST = { host: "studio.example.org" };
const get = (path: string) => app.request(`/api${path}`, { headers: HOST });
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => app.request(`/api${path}`, { method, headers: { ...HOST, origin: "https://studio.example.org", "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const view = async (scenario: unknown) => (await (await send("POST", "/runs/view", { scenario })).json()) as { run: { id: string; result: { people_in_flood: number; totals: { damage_inr: { central: number }; people_affected: { central: number } } } }; zones: { id: string; people_in_flood: number }[]; extent: { features: unknown[] }; centres: { shelters_total: number }; cost: { low: number } | null };

afterEach(async () => { delete process.env.PILOT_OPEN; await send("POST", "/workspace/reset", { confirm: "reset" }); });

describe("the open pilot", () => {
  it("lets anyone in as the shared pilot user, and keeps accounts and the database closed", async () => {
    const me = (await (await get("/auth/me")).json()) as { user: { email: string; role: string } };
    expect(me.user.role).toBe("admin");
    expect(me.user.email).not.toContain("@");
    expect((await get("/auth/users")).status).toBe(401);
    expect((await send("POST", "/auth/users", { email: "x@y.org", role: "admin" })).status).toBe(401);
    for (const c of ["migrate", "seed", "status"]) expect([401, 404]).toContain((await send("POST", `/admin/db/${c}`, {})).status);
  });
  it("asks for sign-in again when PILOT_OPEN is 0", async () => {
    process.env.PILOT_OPEN = "0";
    expect(((await (await get("/auth/me")).json()) as { user: unknown }).user).toBeNull();
    expect((await send("POST", "/runs/view", {})).status).toBe(401);
    expect((await send("POST", "/workspace/reset", { confirm: "reset" })).status).toBe(401);
  });
  it("refuses changes sent from another website", async () => {
    expect((await send("POST", "/workspace/comparisons", {}, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await send("POST", "/workspace/reset", { confirm: "reset" }, { origin: "https://elsewhere.example" })).status).toBe(403);
  });
  it("sends no e-mail address and none of the retired words", async () => {
    const run = baselineRuns()[0].id;
    for (const p of ["/registry", "/registry/resolve", "/signoff", "/runs", "/runs/library", `/runs/${run}`, `/runs/${run}/audit`, "/models", "/solutions", "/places", "/places/panjim", "/places/india", "/places/panjim/layers/policy_clause_map", "/places/panjim/layers/sites", "/health"]) {
      const r = await get(p);
      expect(r.status, p).toBe(200);
      const text = await r.text();
      expect(text.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i)?.[0], p).toBeUndefined();
      expect(text.match(/.{0,60}\b(dummy|test data|sample data|placeholder|unsigned|awaiting|uncalibrated|not yet modelled)\b.{0,40}/i)?.[0], p).toBeUndefined();
    }
  });
  it("limits new runs per visitor in plain words", () => {
    const l = new RunLimiter({ perVisitorMinute: 2, perVisitorHour: 3, overallMinute: 4 });
    expect([l.take("a", 0), l.take("a", 1)]).toEqual([null, null]);
    expect(l.take("a", 2)).toMatch(/wait a minute/);
    expect(l.take("a", 61_000)).toBeNull();
    expect(l.take("a", 130_000)).toMatch(/hour/);
    expect([l.take("b", 130_000), l.take("c", 130_000), l.take("d", 130_000), l.take("e", 130_000)]).toEqual([null, null, null, null]);
    expect(l.take("f", 130_001)).toMatch(/Many people/);
  });
});

describe("results", () => {
  it("opens on heavy rain at high tide in 2050 from the library, with map, neighbourhoods and centres", async () => {
    const v = await view({});
    expect(baselineRuns().some((r) => r.id === v.run.id)).toBe(true);
    expect(v.run.result.people_in_flood).toBeGreaterThan(4000);
    expect(v.zones).toHaveLength(9);
    expect(v.extent.features.length).toBeGreaterThan(5);
    expect(v.centres.shelters_total).toBeGreaterThan(5);
    expect(v.cost).toBeNull();
  });
  it("ships a library that matches the model and registry in this version (else: pnpm --filter @resilience/api baseline)", async () => {
    const resolved = resolveAll(buildSeed().entries, PANJIM, { allowUnapproved: true });
    const shipped = new Map(baselineRuns().map((r) => [r.id, r]));
    expect(shipped.size).toBe(28);
    for (const s of libraryScenarios()) {
      const fresh = await computeRun(s, "x", resolved);
      expect(shipped.get(fresh.id)?.result?.totals, fresh.id).toEqual(JSON.parse(JSON.stringify(fresh.result!.totals)));
    }
  });
  it("gives a different run for a different size and the same run for the same question", async () => {
    const set = (q: number) => ({ solution_set: { id: "mine", label: "Mine", placements: [{ id: "1", solutionId: "pumping_station", segmentId: "panjim_riverfront", params: { capacityM3s: q, catchment: 3 }, geometry: { type: "Point", coordinates: [73.8175, 15.4869] } }] } });
    const none = await view({}), small = await view(set(5)), big = await view(set(15)), again = await view(set(15));
    expect(small.run.id).not.toBe(big.run.id);
    expect(again.run.id).toBe(big.run.id);
    expect(big.run.result.people_in_flood).toBeLessThan(small.run.result.people_in_flood);
    expect(small.run.result.people_in_flood).toBeLessThan(none.run.result.people_in_flood);
    expect(big.cost!.low).toBeGreaterThan(small.cost!.low);
  });
  it("changes a result when a registry value is edited and approved, and returns to the original on reset", async () => {
    const before = await view({});
    const id = "hazards.rainDepthByRp.50";
    const cur = ((await (await get(`/registry/${encodeURIComponent(id)}/versions`)).json()) as { versions: Record<string, unknown>[] }).versions[0] as { value: { value: number; low?: number; high?: number } } & Record<string, unknown>;
    const { id: i, kind, label, unit, valid_range, level, geography, source, grounding, note, used_by } = cur;
    const half = { type: "scalar", value: cur.value.value * 0.7 };
    const made = await send("POST", "/registry", { id: i, kind, label, value: half, unit, valid_range, level, geography, source, grounding, note, used_by, change_reason: "Lower for discussion" });
    expect(made.status, await made.clone().text()).toBe(201);
    const vid = encodeURIComponent(((await made.json()) as { entry: { version_id: string } }).entry.version_id);
    const sub = await send("POST", `/registry/${vid}/submit`, {});
    expect(sub.status).toBe(200);
    expect((await send("POST", `/registry/${vid}/approve`, { note: "agreed" })).status).toBe(200);
    const after = await view({});
    expect(after.run.id).not.toBe(before.run.id);
    expect(after.run.result.totals.damage_inr.central).not.toBe(before.run.result.totals.damage_inr.central);
    expect((await send("POST", "/workspace/reset", { confirm: "reset" })).status).toBe(200);
    expect((await view({})).run.id).toBe(before.run.id);
  });
});

describe("shared workspace", () => {
  it("saves, renames, lists and deletes a comparison", async () => {
    const made = await send("POST", "/workspace/comparisons", { name: "Pumps or walls", a: {}, b: { hazard: "surge" } });
    expect(made.status).toBe(201);
    const { comparison } = (await made.json()) as { comparison: { id: string } };
    expect((await send("PATCH", `/workspace/comparisons/${comparison.id}`, { name: "Second name" })).status).toBe(200);
    expect(((await (await get("/workspace/comparisons")).json()) as { comparisons: { name: string }[] }).comparisons[0].name).toBe("Second name");
    expect((await send("DELETE", `/workspace/comparisons/${comparison.id}`)).status).toBe(200);
    expect((await get(`/workspace/comparisons/${comparison.id}`)).status).toBe(404);
  });
  it("shows a policy finding as accepted once it is approved in the queue", async () => {
    const q = (await (await get("/signoff?status=pending")).json()) as { items: { id: string; payload: { risk: string; instrument: string } }[] };
    const item = q.items.find((x) => x.payload.risk === "slr")!;
    expect((await send("POST", `/signoff/${item.id}/approve`, {})).status).toBe(200);
    const m = (await (await get("/places/panjim/layers/policy_clause_map")).json()) as { data: { cells: { risk: string; instrument: string; review: string }[] } };
    expect(m.data.cells.find((c) => c.risk === item.payload.risk && c.instrument === item.payload.instrument)!.review).toBe("accepted");
  });
  it("sites a click where a solution can work", async () => {
    const r = (await (await send("POST", "/solutions/site", { solution_id: "pumping_station", lon: 73.8175, lat: 15.4869 })).json()) as { ok: boolean; catchment: number; message: string };
    expect(r.ok).toBe(true);
    expect(r.catchment).toBe(3);
  });
});
