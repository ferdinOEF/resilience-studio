/**
 * Model agents for the ported chain (spec section 1.3, tier 3): each sets up and executes one model's run from the
 * inputs the Liaison hands it, and returns outputs and anomalies. They never alter inputs or tune parameters; every
 * parameter comes from the registry through the bridge.
 */
import { DAMAGE, LOSS, PEOPLE, WATER_LEVEL, type ModelContract } from "@resilience/contracts";
import { ASSET_CLASSES, BUILT_SHARE, CELL_SEGMENT, DERIVED, defaultExposure, ECOLOGY, expectedAnnual, footprintsOf, GRID, GRIDS, IN_SCOPE, impactOf, landslideValues, maxDamageAt, runEcology, runEvent, SLOPE_DEG, slrAt, unstableCells, type Bound, type Exposure, type ExtentResult, type ReturnPeriod } from "@resilience/core";
import { damageFromRegistry, engineInputsFromRegistry, hazardParamsFromRegistry, landslideFromRegistry, measuresFor, slrForScenario, type ResolvedMap } from "./registry-bridge";
import type { ModelAgent, ModelInputs, ModelOutputs, RunResult, ScenarioSpec } from "./types";

export interface EventTable { rp: ReturnPeriod; value: number }

function extentFromPorts(upstream: Record<string, unknown>): ExtentResult {
  const depth = upstream.depth as Float32Array;
  const cls = upstream.extent_classes as Uint8Array;
  if (!(depth instanceof Float32Array) || !(cls instanceof Uint8Array) || depth.length !== cls.length) throw new Error("depth and extent_classes grids are required and must align");
  const floodedCells: number[] = [], bundedCells: number[] = [], wetTideCells: number[] = [];
  for (let i = 0; i < cls.length; i++) {
    if (cls[i] === 3) floodedCells.push(i);
    else if (cls[i] === 2) bundedCells.push(i);
    else if (cls[i] === 1) wetTideCells.push(i);
  }
  return { depth, floodedCells, bundedCells, wetTideCells, defendedCells: [] };
}

const segIds = DERIVED.segments.map((s) => s.id);
const segmentOf = (i: number) => (CELL_SEGMENT[i] >= 0 ? segIds[CELL_SEGMENT[i]] : "");

export class WaterLevelAgent implements ModelAgent {
  contract: ModelContract = WATER_LEVEL;
  constructor(private resolved: ResolvedMap) {}
  async run(inp: ModelInputs): Promise<ModelOutputs> {
    if (inp.scenario.hazard === "landslide") return landslideStep(this.resolved, inp);
    const { context, used: read } = engineInputsFromRegistry(this.resolved, inp.return_period, inp.scenario.horizon, inp.scenario.pathway);
    const usedSet = new Set(read);
    const slr = slrForScenario(this.resolved, inp.scenario, usedSet);
    const { placements, repairedBunds, notes } = measuresFor(this.resolved, inp.scenario, usedSet);
    const used = [...usedSet].sort();
    const exposures: Record<string, Exposure> = Object.fromEntries(context.area.segments.map((s) => [s.id, defaultExposure(s, context.grids, context.inScope)]));
    const hz = context.hazardAt?.[inp.bound] ?? context.hazard;
    const ev = runEvent(context, inp.scenario.hazard, placements, inp.bound, hz, slrAt(slr, inp.bound), exposures, !!inp.scenario.bunds_failed, repairedBunds);
    const n = ev.ext.depth.length;
    const cls = new Uint8Array(n);
    for (const i of ev.ext.wetTideCells) cls[i] = 1;
    for (const i of ev.ext.bundedCells) cls[i] = 2;
    for (const i of ev.ext.floodedCells) cls[i] = 3;
    const level = new Float32Array(n).fill(NaN);
    for (const i of ev.ext.floodedCells) level[i] = context.elevM[i] + ev.ext.depth[i];
    for (const i of ev.ext.bundedCells) level[i] = context.elevM[i] + ev.ext.depth[i];
    const anomalies = ev.segments.flatMap((s) => s.flags.map((f) => `${s.segmentId}: ${f.flag ?? f.label}`));
    return {
      ports: {
        water_level: level,
        depth: ev.ext.depth,
        extent_classes: cls,
        shoreline_water_level: ev.segments.map((s) => ({ segment: s.segmentId, wl_m: s.shorelineWlM })),
        /** the engine's per-segment summary, carried for the result digest (not a contract port) */
        _summary: { sum: ev.sum, segments: ev.segments.map((s) => ({ id: s.segmentId, shorelineWlM: s.shorelineWlM, extent: s.extent, flags: s.flags.map((f) => f.flag ?? f.label) })), slr_m: slrAt(slr, inp.bound), notes, rain: ev.rain?.map((c) => ({ id: c.id, stored_m3: c.storedM3, overflow_in_m3: c.overflowInM3, level_m: Number.isFinite(c.levelM) ? c.levelM : null })) }
      },
      anomalies,
      registry_ids_read: used
    };
  }
}

/** Heavy rain on steep ground: unstable cells take the place of the flooded cells, with the depth of soil that can slide. */
function landslideStep(resolved: ResolvedMap, inp: ModelInputs): ModelOutputs {
  const used = new Set<string>();
  const v = landslideValues(landslideFromRegistry(resolved, used), inp.bound);
  const rain = hazardParamsFromRegistry(resolved, inp.return_period, used).rainDepthMm;
  const mm = inp.bound === "central" ? rain.value : inp.bound === "low" ? rain.high ?? rain.value : rain.low ?? rain.value;
  const cells = unstableCells(SLOPE_DEG, (i) => IN_SCOPE[i] === 1 && !DERIVED.isFlowPath[i], mm, v);
  const n = GRID.cols * GRID.rows;
  const depth = new Float32Array(n), cls = new Uint8Array(n), level = new Float32Array(n).fill(NaN);
  for (const i of cells) { depth[i] = v.soilDepthM; cls[i] = 3; }
  const cellKm2 = GRID.data.cellAreaKm2;
  const segments = DERIVED.segments.map((s, k) => ({ id: s.id, shorelineWlM: 0, extent: { floodedKm2: cells.filter((i) => CELL_SEGMENT[i] === k).length * cellKm2 }, flags: [] as string[] }));
  return {
    ports: { water_level: level, depth, extent_classes: cls, shoreline_water_level: segments.map((s) => ({ segment: s.id, wl_m: 0 })), _summary: { sum: { floodedKm2: cells.length * cellKm2, bundedKm2: 0 }, segments, slr_m: 0, notes: [] } },
    anomalies: [],
    registry_ids_read: [...used].sort()
  };
}

/** Habitat gained and lost with a scenario's measures, beside the flood result. */
export function ecologyFor(resolved: ResolvedMap, s: ScenarioSpec, rp: ReturnPeriod): RunResult["ecology"] {
  if (s.hazard === "landslide") return undefined;
  const { context } = engineInputsFromRegistry(resolved, rp, s.horizon, s.pathway);
  const used = new Set<string>();
  const slr = slrForScenario(resolved, s, used);
  const { placements } = measuresFor(resolved, s, used);
  const exposures: Record<string, Exposure> = Object.fromEntries(context.area.segments.map((x) => [x.id, defaultExposure(x)]));
  const eco = runEcology(context, s.hazard, placements, exposures, { slr, bundsFailed: !!s.bunds_failed }, [{ label: "chosen year", slrM: slr.central }], { migrationM: ECOLOGY.mangroveMigrationM.value, builtBlockShare: ECOLOGY.builtBlockShare.value });
  const ha = GRID.data.cellAreaKm2 * 100;
  const covered = (id: string) => new Set([...footprintsOf(placements.filter((p) => !p.existing && p.solutionId === id)).values()].flat());
  const area = (id: string) => placements.filter((p) => !p.existing && p.solutionId === id).reduce((a, p) => a + p.params.areaHa, 0);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    // new belt only: cells that are mangrove already are not a gain
    mangrove_gained_ha: r1([...covered("mangrove")].filter((i) => GRID.cls[i] !== "M" && BUILT_SHARE[i] < 0.1).length * ha),
    wetland_gained_ha: r1(area("wetland")), khazan_restored_ha: r1(area("tidal_wetland_polder")), creek_habitat_ha: r1(eco.creekHabitatHa),
    mangrove_ha: s.without?.includes("mangroves") ? 0 : r1(eco.squeeze[0].mangroveHa), mangrove_squeezed_ha: s.without?.includes("mangroves") ? 0 : r1(eco.squeeze[0].squeezedHa),
    khazan_overtopped_ha: eco.khazanOvertoppedHa === null ? null : r1(eco.khazanOvertoppedHa)
  };
}

export class DamageAgent implements ModelAgent {
  contract: ModelContract = DAMAGE;
  constructor(private resolved: ResolvedMap) {}
  async run(inp: ModelInputs): Promise<ModelOutputs> {
    const used = new Set<string>();
    const ext = extentFromPorts(inp.upstream);
    const dm = damageFromRegistry(this.resolved, used);
    const params = hazardParamsFromRegistry(this.resolved, inp.return_period, used);
    const im = impactOf(ext, GRIDS, dm, inp.bound, params.peopleAffectedDepthM.value, segmentOf);
    if (this.resolved.has("datasets.exposureGrid")) used.add("datasets.exposureGrid");
    if (inp.scenario.hazard === "landslide") {
      // a slide reaches part of an unstable cell and costs a share of what stands there; the water-depth curves do not apply
      const v = landslideValues(landslideFromRegistry(this.resolved, used), inp.bound);
      const seg: Record<string, number> = {};
      const byClass = Object.fromEntries(ASSET_CLASSES.map((c) => [c, 0])) as Record<(typeof ASSET_CLASSES)[number], number>;
      let total = 0;
      for (const i of ext.floodedCells) for (const c of ASSET_CLASSES) {
        const d = (c === "agriculture" ? GRIDS.agriHa[i] : GRIDS.m2[c][i]) * maxDamageAt(dm.maxDamage[c], inp.bound) * v.slideShare * v.structureLoss;
        total += d; byClass[c] += d; seg[segmentOf(i)] = (seg[segmentOf(i)] ?? 0) + d;
      }
      return { ports: { damage_total: total, damage_by_segment: Object.entries(seg).map(([segment, damage_inr]) => ({ segment, damage_inr })), buildings_wet: im.buildingsWet, _by_class: byClass }, anomalies: [], registry_ids_read: [...used].sort() };
    }
    return {
      ports: {
        damage_total: im.damageInr,
        damage_by_segment: Object.entries(im.bySegment).map(([segment, g]) => ({ segment, damage_inr: g.damageInr })),
        buildings_wet: im.buildingsWet,
        _by_class: im.byClass
      },
      anomalies: [],
      registry_ids_read: [...used].sort()
    };
  }
}

export class PeopleAgent implements ModelAgent {
  contract: ModelContract = PEOPLE;
  constructor(private resolved: ResolvedMap) {}
  async run(inp: ModelInputs): Promise<ModelOutputs> {
    const used = new Set<string>();
    const ext = extentFromPorts(inp.upstream);
    const dm = damageFromRegistry(this.resolved, new Set());
    const params = hazardParamsFromRegistry(this.resolved, inp.return_period, used);
    const threshold = params.peopleAffectedDepthM.value;
    used.add("damage.peopleAffectedDepthM");
    const im = impactOf(ext, GRIDS, dm, inp.bound, threshold, segmentOf);
    for (const id of ["datasets.popGrid", "svi"]) if (this.resolved.has(id)) used.add(id);
    return {
      ports: {
        people_total: im.peopleAffected,
        people_by_segment: Object.entries(im.bySegment).map(([segment, g]) => ({ segment, people: g.peopleAffected })),
        people_by_svi: Object.entries(im.bySvi).map(([svi, g]) => ({ svi, people: g.peopleAffected })),
        _people_in_flood: im.peopleInFlood
      },
      anomalies: [],
      registry_ids_read: [...used].sort()
    };
  }
}

export class LossAgent implements ModelAgent {
  contract: ModelContract = LOSS;
  async run(inp: ModelInputs): Promise<ModelOutputs> {
    const d = inp.upstream.damage_by_return_period as EventTable[];
    const p = inp.upstream.people_by_return_period as EventTable[];
    if (!Array.isArray(d) || !Array.isArray(p) || d.length < 2 || p.length < 2) throw new Error("loss needs at least two return periods of damage and people");
    return {
      ports: { expected_annual_damage: expectedAnnual(d), people_per_year: expectedAnnual(p) },
      anomalies: d.length < 4 ? [`EAD integrated over ${d.length} return periods only: a lower bound`] : [],
      registry_ids_read: []
    };
  }
}

export function portedChainAgents(resolved: ResolvedMap): ModelAgent[] {
  return [new WaterLevelAgent(resolved), new DamageAgent(resolved), new PeopleAgent(resolved), new LossAgent()];
}

export const BOUNDS: Bound[] = ["low", "central", "high"];
