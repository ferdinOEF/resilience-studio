/**
 * From a scenario's choices to the measures the engine runs: today's measures (which the scenario may switch off or
 * replace) plus the chosen solutions, with land counted once. Also the siting help behind the map: where a solution can
 * go, how much room there is, and which cells it covers.
 */
import { cellLonLat } from "../engine/grid";
import { isAllowed } from "../engine/model";
import type { Placement, SegmentDef, SolutionDef } from "../engine/types";
import { AREA, BASELINE_MEASURES, BUILT_SHARE, CATCHMENTS, cellAt, CELL_SEGMENT, CREEK_MOUTHS, DERIVED, ELEV_M, GATED_CREEKS, GRID, IN_SCOPE, RAIN, SOLUTION_BY_ID } from "./index";

export type MalaStation = "working" | "stopped" | "before_2023";
export type LostHabitat = "mangroves" | "khazans";
export interface MeasureOptions {
  mala?: MalaStation;
  /** today's mangroves or khazans taken away, to show what they are worth */
  without?: LostHabitat[];
  /** registry values for today's measures, by placement id then parameter */
  existing?: Record<string, Record<string, number>>;
  khazanCondition?: number;
}

const SEGS = AREA.segments as SegmentDef[];
const N = GRID.cols * GRID.rows;
const HA = GRID.data.cellAreaKm2 * 100;
const segIndex = (id: string) => SEGS.findIndex((s) => s.id === id);
const each = (test: (i: number) => boolean) => { const out: number[] = []; for (let i = 0; i < N; i++) if (test(i)) out.push(i); return out; };

/** Ground up to this height (m above MSL) and under this built share can become a wetland. */
export const WETLAND_MAX_GROUND_M = 3;
export const WETLAND_MAX_BUILT = 0.1;
export const KHAZAN_CELLS: number[] = each((i) => IN_SCOPE[i] === 1 && GRID.khazan[i] === 1 && CELL_SEGMENT[i] >= 0);
export const WETLAND_CELLS: number[] = each((i) => IN_SCOPE[i] === 1 && !DERIVED.isFlowPath[i] && CATCHMENTS.label[i] >= 0 && ELEV_M[i] <= WETLAND_MAX_GROUND_M && BUILT_SHARE[i] < WETLAND_MAX_BUILT && !GRID.khazan[i] && !GRID.fieldBund[i] && GRID.cls[i] !== "M" && GRID.cls[i] !== "W");
export const WETLAND_ROOM_HA: number[] = CATCHMENTS.cells.map((_, k) => Math.floor(WETLAND_CELLS.filter((i) => CATCHMENTS.label[i] === k).length * HA));
export const KHAZAN_HA: Record<string, number> = Object.fromEntries(BASELINE_MEASURES.filter((p) => p.solutionId === "tidal_wetland_polder").map((p) => [p.segmentId, p.params.areaHa]));

/** Shore length (m) of a frontage and the width of low, unbuilt land behind it that a mangrove belt could take. */
const MANGROVE_ROOM_BAND_KM = 0.5;
export const MANGROVE_ROOM_M: Record<string, number> = Object.fromEntries(DERIVED.segments.map((s, k) => {
  if (!isAllowed(SOLUTION_BY_ID.mangrove, SEGS[k])) return [s.id, 0];
  const near = nearShore(k, MANGROVE_ROOM_BAND_KM * 1000);
  const room = near.filter((i) => ELEV_M[i] <= 2 && BUILT_SHARE[i] < WETLAND_MAX_BUILT && !GRID.khazan[i] && !GRID.fieldBund[i]).length;
  return [s.id, Math.round((room * GRID.data.cellAreaKm2 * 1e6) / (s.shorelineKm * 1000) / 5) * 5];
}));

function km(i: number, j: number): number {
  return Math.hypot(((i % GRID.cols) - (j % GRID.cols)) * GRID.dxKm, (Math.floor(i / GRID.cols) - Math.floor(j / GRID.cols)) * GRID.dyKm);
}
/** in-scope land cells of a frontage within `m` metres of its shore */
function nearShore(k: number, m: number): number[] {
  const shore = DERIVED.segments[k].shoreCells;
  return each((i) => IN_SCOPE[i] === 1 && CELL_SEGMENT[i] === k && !DERIVED.isFlowPath[i]).filter((i) => shore.some((s) => km(i, s) * 1000 <= m));
}
function nearest(cells: Iterable<number>, from: number): { cell: number; km: number } | null {
  let best = -1, d = Infinity;
  for (const i of cells) { const x = km(i, from); if (x < d) { d = x; best = i; } }
  return best < 0 ? null : { cell: best, km: d };
}
const pointOf = (i: number): [number, number] => { const [lon, lat] = cellLonLat(GRID, i); return [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]; };
const cellOf = (p: Placement): number => {
  if (!p.geometry) return -1;
  const [lon, lat] = p.geometry.type === "Point" ? p.geometry.coordinates : p.geometry.coordinates[0];
  return cellAt(lon, lat);
};
const catchmentOfPlacement = (p: Placement, sol: SolutionDef) => { const c = cellOf(p); return c >= 0 && CATCHMENTS.label[c] >= 0 ? CATCHMENTS.label[c] : Math.round(p.params.catchment ?? sol.instanceParams.find((d) => d.key === "catchment")?.default ?? 1); };

/** The `ha` hectares of `pool` closest to a point (or to the pool's middle when no point was picked), leaving out land already `taken`. */
function patch(all: number[], from: number, ha: number, taken?: Set<number>): number[] {
  const pool = taken ? all.filter((i) => !taken.has(i)) : all;
  if (!pool.length || ha <= 0) return [];
  const start = from >= 0 ? from : pool[Math.floor(pool.length / 2)];
  return [...pool].sort((a, b) => km(a, start) - km(b, start) || a - b).slice(0, Math.max(1, Math.round(ha / HA)));
}

/**
 * One order for a set, whatever order it was built in: solutions that share land are served best first, so the same set
 * always gives the same answer.
 */
function inOrder(set: Placement[]): Placement[] {
  const v = (p: Placement, k: string) => p.params[k] ?? SOLUTION_BY_ID[p.solutionId]?.instanceParams.find((d) => d.key === k)?.default ?? 0;
  const strength = (p: Placement) => (p.solutionId === "wetland" ? v(p, "depthM") : p.solutionId === "tidal_wetland_polder" ? v(p, "condition") : v(p, "widthM") * v(p, "maturity"));
  const text = (p: Placement) => JSON.stringify([p.segmentId, Object.entries(p.params).sort(([a], [b]) => (a < b ? -1 : 1)), p.geometry?.coordinates ?? null]);
  return [...set].sort((a, b) => (a.solutionId < b.solutionId ? -1 : a.solutionId > b.solutionId ? 1 : strength(b) - strength(a) || v(b, "areaHa") - v(a, "areaHa") || (text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0)));
}

export interface ComposedMeasures {
  placements: Placement[];
  /** khazan cells with a repaired bund: they hold even when the scenario says bunds have failed */
  repairedBunds?: Uint8Array;
  /** plain sentences about anything that was limited or counted once */
  notes: string[];
}

export function composeMeasures(chosen: Placement[], o: MeasureOptions = {}): ComposedMeasures {
  const solutionSet = inOrder(chosen);
  const notes: string[] = [];
  const lost = new Set(o.without ?? []);
  let base: Placement[] = BASELINE_MEASURES.map((p) => ({ ...p, params: { ...p.params, ...(o.existing?.[p.id] ?? {}), ...(p.solutionId === "tidal_wetland_polder" && o.khazanCondition !== undefined ? { condition: o.khazanCondition } : {}) } }));
  if (o.mala === "stopped") base = base.filter((p) => p.id !== "existing-mala-pumps");
  if (o.mala === "before_2023") base = base.filter((p) => !p.id.startsWith("existing-mala-"));
  if (lost.has("mangroves")) base = base.filter((p) => p.solutionId !== "mangrove");
  if (lost.has("khazans")) base = base.filter((p) => p.solutionId !== "tidal_wetland_polder");

  const repaired = new Uint8Array(N);
  let anyRepaired = false;
  const takenKhazan = new Set<number>();
  const usedKhazan: Record<string, number> = {}, usedWetland: Record<number, number> = {};
  const added: Placement[] = [];
  // belts on the same shore share the same land: the strongest one counts, the others add nothing
  const belt = (p: Placement) => (p.params.widthM ?? 0) * (p.params.maturity ?? 1);
  const best = new Map<string, Placement>();
  for (const p of solutionSet) if (p.solutionId === "mangrove" || p.solutionId === "coastal_vegetation") {
    const key = `${p.solutionId}@${p.segmentId}`, had = best.get(key);
    if (had) notes.push(`Two belts of ${p.solutionId === "mangrove" ? "mangroves" : "coastal vegetation"} on the same shore share the same land, so only the stronger one counts.`);
    if (!had || belt(p) > belt(had)) best.set(key, p);
  }
  for (const p of solutionSet) {
    if (best.has(`${p.solutionId}@${p.segmentId}`) && best.get(`${p.solutionId}@${p.segmentId}`) !== p) continue;
    const sol = SOLUTION_BY_ID[p.solutionId];
    if (!sol) continue;
    const val = (k: string) => p.params[k] ?? sol.instanceParams.find((d) => d.key === k)?.default ?? 0;
    if (p.solutionId === "tidal_wetland_polder") {
      const room = Math.max(0, (KHAZAN_HA[p.segmentId] ?? 0) - (usedKhazan[p.segmentId] ?? 0));
      const ha = Math.min(room, val("areaHa"));
      if (ha < val("areaHa")) notes.push(`Khazan restoration was limited to the ${Math.round(ha)} ha of khazan land left on this bank.`);
      if (ha <= 0) continue;
      usedKhazan[p.segmentId] = (usedKhazan[p.segmentId] ?? 0) + ha;
      // the restored fields are part of today's khazans: take them out of today's area so their storage is counted once
      base = base.map((b) => (b.solutionId === "tidal_wetland_polder" && b.segmentId === p.segmentId ? { ...b, params: { ...b.params, areaHa: Math.max(0, b.params.areaHa - ha) } } : b));
      added.push({ ...p, params: { ...p.params, areaHa: ha } });
      const k = segIndex(p.segmentId);
      for (const i of patch(KHAZAN_CELLS.filter((c) => CELL_SEGMENT[c] === k), cellOf(p), ha, takenKhazan)) { repaired[i] = 1; takenKhazan.add(i); anyRepaired = true; }
      continue;
    }
    if (p.solutionId === "wetland") {
      const k = catchmentOfPlacement(p, sol);
      const room = Math.max(0, WETLAND_ROOM_HA[k] - (usedWetland[k] ?? 0));
      const ha = Math.min(room, val("areaHa"));
      if (ha < val("areaHa")) notes.push(`Wetland restoration was limited to the ${Math.round(ha)} ha of low, unbuilt land left in the ${CATCHMENTS.defs[k].name.replace(/ \(.*/, "")} catchment.`);
      if (ha <= 0) continue;
      usedWetland[k] = (usedWetland[k] ?? 0) + ha;
      added.push({ ...p, params: { ...p.params, areaHa: ha, catchment: k } });
      continue;
    }
    added.push(p);
  }
  return { placements: [...base, ...added], repairedBunds: anyRepaired ? repaired : undefined, notes: [...new Set(notes)] };
}

/* ---------------------------------------------------------------- siting */

export type SitingScale = "frontage" | "catchment" | "creek_mouth" | "khazan" | "wetland";
export function sitingScale(sol: SolutionDef): SitingScale {
  if (sol.id === "tidal_wetland_polder") return "khazan";
  if (sol.id === "wetland") return "wetland";
  if (sol.id === "creek_gate") return "creek_mouth";
  return sol.instanceParams.some((p) => p.key === "catchment") ? "catchment" : "frontage";
}

export interface SitingResult {
  ok: boolean;
  /** where it was placed, moved to the nearest place that works */
  point: [number, number] | null;
  segmentId: string | null;
  catchment: number | null;
  /** a plain sentence: where it landed, why it moved, or why it cannot go here */
  message: string;
  /** most of `key` that fits here */
  limits: { key: string; max: number; note: string }[];
}

const segName = (k: number) => SEGS[k].name;
const catName = (k: number) => RAIN.catchments[k].name.replace(/ \(.*/, "");
/** Farther than this (km) from any valid spot, a click is outside the study area for that solution. */
const SNAP_KM = 4;

export function siteSolution(solutionId: string, lon: number, lat: number): SitingResult {
  const none = (message: string): SitingResult => ({ ok: false, point: null, segmentId: null, catchment: null, message, limits: [] });
  const sol = SOLUTION_BY_ID[solutionId];
  if (!sol) return none("This solution is not in the catalogue.");
  const at = cellAt(lon, lat);
  if (at < 0) return none("That point is outside the Panjim study area. Click closer to the city.");
  const scale = sitingScale(sol);
  const segOfCell = (i: number) => (CELL_SEGMENT[i] >= 0 ? CELL_SEGMENT[i] : CELL_SEGMENT[nearest(DERIVED.segments.flatMap((s) => s.shoreCells), i)!.cell]);
  const far = (d: number) => d > SNAP_KM;

  if (scale === "khazan" || scale === "wetland") {
    const n = nearest(scale === "khazan" ? KHAZAN_CELLS : WETLAND_CELLS, at);
    if (!n || far(n.km)) return none(scale === "khazan" ? "There is no khazan land near that point. The largest fields lie between St Inez and Ribandar." : "There is no low, unbuilt land near that point. Most of it lies along Ourem creek and the St Inez fields.");
    const seg = segOfCell(n.cell), cat = CATCHMENTS.label[n.cell];
    const room = scale === "khazan" ? KHAZAN_HA[SEGS[seg].id] ?? 0 : WETLAND_ROOM_HA[cat];
    const place = scale === "khazan" ? segName(seg) : `the ${catName(cat)} catchment`;
    const moved = n.km > 0.1 ? "Moved to the nearest suitable land. " : "";
    return { ok: true, point: pointOf(n.cell), segmentId: SEGS[seg].id, catchment: cat >= 0 ? cat : null, message: `${moved}${scale === "khazan" ? `About ${room} ha of khazan land exists on this bank (${place}).` : `About ${room} ha of low, unbuilt land is suitable in ${place}.`}`, limits: [{ key: "areaHa", max: Math.max(1, room), note: "land that exists here" }] };
  }
  if (scale === "catchment" || scale === "creek_mouth") {
    const labelled = scale === "creek_mouth" ? GATED_CREEKS.flatMap((k) => CREEK_MOUTHS.get(k) ?? []) : null;
    if (labelled) {
      const n = nearest(labelled, at)!;
      if (far(n.km)) return none("Tidal gates work at the mouths of Ourem and St Inez creeks. Click near one of them.");
      const k = GATED_CREEKS.find((c) => CREEK_MOUTHS.get(c)!.includes(n.cell))!;
      return { ok: true, point: pointOf(n.cell), segmentId: SEGS[segOfCell(n.cell)].id, catchment: k, message: `At ${catName(k)}. It holds water out of the creek; pair it with walls along the frontage.`, limits: [] };
    }
    const inside = CATCHMENTS.label[at] >= 0;
    const n = inside ? { cell: at, km: 0 } : nearest(CATCHMENTS.cells.flat(), at)!;
    if (far(n.km)) return none("That point does not drain to any of the four creek catchments. Click inside one of them.");
    const k = CATCHMENTS.label[n.cell];
    return { ok: true, point: pointOf(n.cell), segmentId: SEGS[segOfCell(n.cell)].id, catchment: k, message: `${inside ? "Serves" : "Moved to the nearest drained land. Serves"} the ${catName(k)} catchment.`, limits: [] };
  }
  const allowed = SEGS.map((s, k) => (isAllowed(sol, s) ? k : -1)).filter((k) => k >= 0);
  const wanted = segOfCell(at);
  const target = allowed.includes(wanted) ? wanted : -1;
  const n = nearest((target >= 0 ? [target] : allowed).flatMap((k) => DERIVED.segments[k].shoreCells), at);
  if (!n || far(n.km)) return none(`${sol.name} cannot work here. It can work at: ${allowed.map(segName).join("; ")}.`);
  const k = target >= 0 ? target : allowed.find((a) => DERIVED.segments[a].shoreCells.includes(n.cell))!;
  const why = target >= 0 ? `Along ${segName(k)}.` : `${segName(wanted)} does not suit this solution, so it was moved to ${segName(k)}.`;
  const room = MANGROVE_ROOM_M[SEGS[k].id];
  const isM = sol.id === "mangrove";
  return { ok: true, point: pointOf(n.cell), segmentId: SEGS[k].id, catchment: CATCHMENTS.label[n.cell] >= 0 ? CATCHMENTS.label[n.cell] : null, message: isM ? `${why} The low, unbuilt land behind this shore has room for a belt about ${room} m wide; a wider belt would also need the mudflats in front of it.` : why, limits: isM ? [{ key: "widthM", max: room, note: "low, unbuilt land behind this shore" }] : [] };
}

/** Grid cells each solution of a set covers, keyed by placement id. Khazans and wetlands never share a cell, as in the model. */
export function footprintsOf(set: Placement[]): Map<string, number[]> {
  const taken: Record<string, Set<number>> = { tidal_wetland_polder: new Set(), wetland: new Set() };
  return new Map(inOrder(set).map((p) => {
    const cells = footprintCells(p, taken[p.solutionId]);
    for (const i of cells) taken[p.solutionId]?.add(i);
    return [p.id, cells];
  }));
}

/** Grid cells a placed solution covers, for drawing it at its real size. */
export function footprintCells(p: Placement, taken?: Set<number>): number[] {
  const sol = SOLUTION_BY_ID[p.solutionId];
  const k = segIndex(p.segmentId);
  if (!sol || k < 0) return [];
  const val = (key: string) => p.params[key] ?? sol.instanceParams.find((d) => d.key === key)?.default ?? 0;
  const at = cellOf(p);
  switch (p.solutionId) {
    case "tidal_wetland_polder": return patch(KHAZAN_CELLS.filter((i) => CELL_SEGMENT[i] === k), at, Math.min(val("areaHa"), KHAZAN_HA[p.segmentId] ?? 0), taken);
    case "wetland": { const c = catchmentOfPlacement(p, sol); return patch(WETLAND_CELLS.filter((i) => CATCHMENTS.label[i] === c), at, Math.min(val("areaHa"), WETLAND_ROOM_HA[c]), taken); }
    case "mangrove": return nearShore(k, val("widthM")).filter((i) => ELEV_M[i] <= 2 && BUILT_SHARE[i] < WETLAND_MAX_BUILT && !GRID.khazan[i] && !GRID.fieldBund[i]);
    case "creek_gate": return CREEK_MOUTHS.get(catchmentOfPlacement(p, sol)) ?? [];
    case "seawall": case "dune": case "coastal_vegetation": return [...DERIVED.segments[k].shoreCells];
    default: return at >= 0 ? [at] : [];
  }
}
