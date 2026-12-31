/** The pilot's model changes: walls and creek gates, wetlands, khazan repair, Mala's station, creek overflow, landslides. */
import * as core from "../src";
import { BASELINE_MEASURES, composeMeasures, CREEK_MOUTHS, DERIVED, footprintCells, GRIDS, IN_SCOPE, KHAZAN_HA, LANDSLIDE, modelContext, RAIN_DEPTH, SLOPE_DEG, siteSolution, slrValues, WETLAND_ROOM_HA, type MeasureOptions } from "../src";
import type { Placement, ScenarioId } from "../src/engine/types";

const ctx = modelContext({}, 50);
const slr = slrValues("2050", "ssp245").central;
const exp = Object.fromEntries(DERIVED.segments.map((s) => [s.id, core.defaultExposure(s, ctx.grids, ctx.inScope)]));
let n = 0;
const P = (solutionId: string, segmentId: string, params: Record<string, number> = {}): Placement => ({ id: `t${n++}`, solutionId, segmentId, params });
const run = (h: ScenarioId, pl: Placement[], o: MeasureOptions = {}, bunds = false) => {
  const m = composeMeasures(pl, o);
  const e = core.runEvent(ctx, h, m.placements, "central", ctx.hazard, slr, exp, bunds, m.repairedBunds);
  return { e, people: e.impact!.peopleInFlood, damage: e.impact!.damageInr, notes: m.notes, placements: m.placements };
};
const RF = "panjim_riverfront", SI = "st_inez_ribandar";
const walls = DERIVED.segments.map((s) => P("seawall", s.id, { crestM: 3.5, frontageShare: 1 }));
const gates = [1, 3].map((c) => P("creek_gate", RF, { crestM: 3.5, catchment: c }));

describe("walls and creek mouths", () => {
  it("a wall alone leaves the creek mouths open; walls and gates together close the line", () => {
    const base = run("surge", []), w = run("surge", walls), wg = run("surge", [...walls, ...gates]);
    expect(w.people).toBeGreaterThan(base.people * 0.9);
    expect(wg.people).toBeLessThan(base.people * 0.1);
    expect(CREEK_MOUTHS.get(1)!.length).toBeGreaterThan(10);
  });
  it("a gate lower than the water does not hold", () => {
    const low = [1, 3].map((c) => P("creek_gate", RF, { crestM: 1, catchment: c }));
    expect(run("surge", [...walls, ...low]).people).toBeCloseTo(run("surge", walls).people, 6);
  });
  it("gates do nothing for rain", () => expect(run("rain", gates).damage).toBeCloseTo(run("rain", []).damage, 3));
});

describe("khazans and wetlands", () => {
  it("restored khazan replaces the same land in today's khazans", () => {
    const r = run("flood", [P("tidal_wetland_polder", SI, { areaHa: 500, condition: 1 })]);
    const total = r.placements.filter((p) => p.solutionId === "tidal_wetland_polder" && p.segmentId === SI).reduce((a, p) => a + p.params.areaHa, 0);
    expect(total).toBe(KHAZAN_HA[SI]);
    expect(r.notes.length).toBe(1);
    expect(r.damage).toBeLessThan(run("flood", []).damage);
  });
  it("repaired bunds hold when the others fail", () => {
    const fields = [P("tidal_wetland_polder", SI, { areaHa: 100, condition: 1 }), P("tidal_wetland_polder", RF, { areaHa: 50, condition: 1 })];
    expect(run("surge", fields, {}, true).damage).toBeLessThan(run("surge", [], {}, true).damage);
  });
  it("a wetland stores rain like a basin of the same volume and is limited to the land that exists", () => {
    const wet = run("rain", [P("wetland", SI, { areaHa: 30, depthM: 0.5, catchment: 3 })]);
    const basin = run("rain", [P("retention_basin", SI, { volumeM3: 150000, catchment: 3 })]);
    expect(wet.damage).toBeCloseTo(basin.damage, 0);
    const big = run("rain", [P("wetland", SI, { areaHa: 200, catchment: 3 })]);
    expect(big.placements.at(-1)!.params.areaHa).toBe(WETLAND_ROOM_HA[3]);
  });
  it("losing today's mangroves or khazans makes the flood worse", () => {
    expect(run("surge", [], { without: ["mangroves"] }).damage).toBeGreaterThan(run("surge", []).damage);
    expect(run("flood", [], { without: ["khazans"] }).damage).toBeGreaterThan(run("flood", []).damage);
  });
});

describe("Mala", () => {
  const cells = (o: MeasureOptions) => run("rain", [], o).e.ext.floodedCells.filter((i) => core.CATCHMENTS.label[i] === 2).length;
  it("floods when the station stops, and more without it", () => {
    expect(cells({})).toBe(0);
    expect(cells({ mala: "stopped" })).toBeGreaterThan(15);
    expect(cells({ mala: "before_2023" })).toBeGreaterThan(cells({ mala: "stopped" }));
    expect(BASELINE_MEASURES.some((p) => p.id === "existing-mala-pumps")).toBe(true);
  });
  it("Ourem spills into Mala only when its water stands above the ground between them", () => {
    const at = (rainDepthMm: number) => core.runEvent(ctx, "rain", BASELINE_MEASURES, "central", { ...ctx.hazard, rainDepthMm }, slr, exp).rain!.find((c) => c.id === "mala")!.overflowInM3;
    expect(at(ctx.hazard.rainDepthMm)).toBe(0);
    expect(at(3000)).toBeGreaterThan(0);
  });
});

describe("landslide", () => {
  const land = (i: number) => IN_SCOPE[i] === 1 && !DERIVED.isFlowPath[i];
  const count = (mm: number, b: "low" | "central" | "high" = "central") => core.unstableCells(SLOPE_DEG, land, mm, core.landslideValues(LANDSLIDE, b)).length;
  it("more rain makes more slopes unstable, and flat ground never is", () => {
    expect(count(RAIN_DEPTH["100"].value)).toBeGreaterThan(count(RAIN_DEPTH["1"].value));
    expect(count(376, "low")).toBeGreaterThan(count(376, "central"));
    expect(core.safetyFactor(0.5, 500, core.landslideValues(LANDSLIDE, "low"))).toBe(Infinity);
    expect(GRIDS.pop.length).toBe(SLOPE_DEG.length);
  });
});

describe("siting", () => {
  it("takes the catchment under the click", () => {
    expect(siteSolution("pumping_station", 73.822, 15.487).catchment).toBe(3);
    expect(siteSolution("pumping_station", 73.834, 15.49).catchment).not.toBe(3);
  });
  it("moves a solution to a shore that suits it and says so", () => {
    const s = siteSolution("dune", 73.83, 15.5);
    expect(s).toMatchObject({ ok: true, segmentId: "miramar_caranzalem" });
    expect(s.message).toMatch(/moved/);
  });
  it("refuses a point outside the city", () => expect(siteSolution("mangrove", 74.5, 15.2).ok).toBe(false));
  it("draws footprints at their real size", () => {
    const ha = footprintCells(P("tidal_wetland_polder", SI, { areaHa: 50 })).length * 0.2965;
    expect(Math.abs(ha - 50)).toBeLessThan(1);
  });
});

describe("land is counted once", () => {
  it("gives two mangrove belts on one shore the effect of the stronger one", () => {
    const one = P("mangrove", RF, { widthM: 85, maturity: 1 }), other = P("mangrove", SI, { widthM: 85, maturity: 1 });
    const young = P("mangrove", RF, { widthM: 85, maturity: 0.1 });
    const single = run("surge", [one, other]), doubled = run("surge", [young, one, other]);
    expect(doubled.damage).toBe(single.damage);
    expect(doubled.notes.join(" ")).toMatch(/only the stronger one counts/);
  });

  it("gives the same answer whatever order the solutions were added in", () => {
    const a = P("wetland", SI, { areaHa: 31, depthM: 0.1, catchment: 1 }), b = P("wetland", SI, { areaHa: 31, depthM: 1, catchment: 1 });
    expect(run("rain", [a, b]).damage).toBe(run("rain", [b, a]).damage);
    expect(run("rain", [a, b]).damage).toBeLessThanOrEqual(run("rain", [b]).damage);
  });

  it("gives two khazan repairs at one point separate land, in the model and on the map", () => {
    const one = P("tidal_wetland_polder", SI, { areaHa: 40 }), two = P("tidal_wetland_polder", SI, { areaHa: 40 });
    const cells = (set: Placement[]) => composeMeasures(set).repairedBunds!.reduce((x, y) => x + y, 0);
    expect(cells([one, two])).toBe(2 * cells([one]));
    const f = core.footprintsOf([one, two]);
    expect(f.get(one.id)!.filter((i) => f.get(two.id)!.includes(i))).toEqual([]);
  });

  it("never lets water spilling in lower a creek's own flood", () => {
    const at = (weirCoefficient: number) => {
      const c = { ...ctx, overflow: { ...ctx.overflow!, weirCoefficient } };
      return core.runEvent(c, "rain", BASELINE_MEASURES, "central", { ...ctx.hazard, rainDepthMm: 2000 }, 0.3, exp).rain!.find((x) => x.id === "mala")!;
    };
    expect(at(1.7).overflowInM3).toBeGreaterThan(0);
    expect(at(1.7).levelM).toBeGreaterThanOrEqual(at(0).levelM);
  });
});
