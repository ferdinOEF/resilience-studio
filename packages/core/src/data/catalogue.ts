/** What a planner needs beside the flood effect: cost, time, side effects, and ready-made packages. */
import { cellLonLat } from "../engine/grid";
import type { Grounding, Placement, SegmentDef } from "../engine/types";
import costsJson from "./costs.json";
import { AREA, BUILT_SHARE, CATCHMENTS, CREEK_MOUTHS, CELL_SEGMENT, DERIVED, ELEV_M, GRID, IN_SCOPE, SOLUTION_BY_ID } from "./index";
import { KHAZAN_CELLS, WETLAND_CELLS } from "./scenario";

export interface CostEntry {
  per: "belt_ha" | "strip_ha" | "areaHa" | "creek_km" | "frontage_km" | "wall_km" | "each" | "capacityM3s" | "volumeM3" | "addedCapacityM3s";
  unit: string; low: number; high: number;
  /** years until it works, from and to */
  years: [number, number];
  basis: string; url: string | null; grounding: Grounding;
  /** which figure the linked source gives; null when none does */
  published: string | null;
  benefits: string; side_effects: string;
}
export const COSTS = costsJson.solutions as unknown as Record<string, CostEntry>;

const SEG_KM: Record<string, number> = Object.fromEntries(DERIVED.segments.map((s) => [s.id, s.shorelineKm]));
/** The wall costs are for a wall of about this height above sea level; a lower or higher crest scales the cost in proportion. */
const WALL_REFERENCE_CREST_M = 3.5;
/** A mangrove-lined creek of this capacity (m³/s) is about one kilometre of creek. */
const CREEK_M3S_PER_KM = 0.5;

/** How many cost units a placed solution is, at its chosen size. */
export function costQuantity(p: Placement): number {
  const c = COSTS[p.solutionId], sol = SOLUTION_BY_ID[p.solutionId];
  if (!c || !sol) return 0;
  const v = (k: string) => p.params[k] ?? sol.instanceParams.find((d) => d.key === k)?.default ?? 0;
  const km = SEG_KM[p.segmentId] ?? 0;
  switch (c.per) {
    case "belt_ha": case "strip_ha": return (km * v("widthM")) / 10;
    case "creek_km": return v("addedCapacityM3s") / CREEK_M3S_PER_KM;
    case "frontage_km": return km * (p.params.frontageShare ?? 1);
    case "wall_km": return km * v("frontageShare") * (v("crestM") / WALL_REFERENCE_CREST_M);
    case "each": return 1;
    default: return v(c.per);
  }
}
export interface CostRange { low: number; high: number; years: [number, number] }
export function costOf(p: Placement): CostRange | null {
  const c = COSTS[p.solutionId];
  if (!c) return null;
  const q = costQuantity(p);
  return { low: c.low * q, high: c.high * q, years: c.years };
}
export function costOfSet(placements: Placement[]): CostRange | null {
  const all = placements.map(costOf).filter((c): c is CostRange => !!c);
  if (!all.length) return null;
  return { low: all.reduce((a, c) => a + c.low, 0), high: all.reduce((a, c) => a + c.high, 0), years: [Math.min(...all.map((c) => c.years[0])), Math.max(...all.map((c) => c.years[1]))] };
}

/** A sensible spot for a solution that was added by name: low open ground in its catchment, or the middle of its frontage. */
export function defaultPoint(solutionId: string, segmentId: string, catchment?: number): [number, number] {
  const seg = (AREA.segments as SegmentDef[]).findIndex((s) => s.id === segmentId);
  const lonLat = (i: number): [number, number] => { const [a, b] = cellLonLat(GRID, i); return [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]; };
  const middle = (cells: number[]) => {
    const pts = cells.map((i) => cellLonLat(GRID, i));
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    return cells.reduce((best, i, k) => (Math.hypot(pts[k][0] - cx, pts[k][1] - cy) < Math.hypot(cellLonLat(GRID, best)[0] - cx, cellLonLat(GRID, best)[1] - cy) ? i : best), cells[0]);
  };
  if (solutionId === "creek_gate" && catchment !== undefined && CREEK_MOUTHS.get(catchment)?.length) return lonLat(middle(CREEK_MOUTHS.get(catchment)!));
  if (solutionId === "tidal_wetland_polder") { const c = KHAZAN_CELLS.filter((i) => CELL_SEGMENT[i] === seg); if (c.length) return lonLat(middle(c)); }
  if (catchment !== undefined) {
    const pool = solutionId === "wetland" ? WETLAND_CELLS.filter((i) => CATCHMENTS.label[i] === catchment) : [];
    const low = pool.length ? pool : CATCHMENTS.cells[catchment].filter((i) => IN_SCOPE[i] && ELEV_M[i] < 4 && BUILT_SHARE[i] < 0.3);
    return lonLat(middle(low.length ? low : CATCHMENTS.cells[catchment]));
  }
  return lonLat(middle(DERIVED.segments[Math.max(0, seg)].shoreCells));
}

export interface Package { id: string; name: string; summary: string; helps: string[]; placements: Placement[] }
const RF = "panjim_riverfront", SI = "st_inez_ribandar", MI = "miramar_caranzalem", DP = "dona_paula";
const C0 = 0, OUREM = 1, ST_INEZ = 3;
function build(items: [string, string, Record<string, number>][], prefix: string): Placement[] {
  return items.map(([solutionId, segmentId, params], k) => ({ id: `${prefix}-${k + 1}`, solutionId, segmentId, params, geometry: { type: "Point", coordinates: defaultPoint(solutionId, segmentId, params.catchment) } }));
}
const DRAINAGE: [string, string, Record<string, number>][] = [
  ["pumping_station", RF, { capacityM3s: 10, catchment: C0 }], ["pumping_station", RF, { capacityM3s: 12, catchment: ST_INEZ }], ["pumping_station", SI, { capacityM3s: 12, catchment: OUREM }],
  ["retention_basin", RF, { volumeM3: 60000, catchment: ST_INEZ }], ["retention_basin", SI, { volumeM3: 60000, catchment: OUREM }],
  ...[C0, ST_INEZ, OUREM].flatMap((c): [string, string, Record<string, number>][] => [["flap_gate", c === OUREM ? SI : RF, { catchment: c }], ["creek_desilting", c === OUREM ? SI : RF, { addedCapacityM3s: 5, catchment: c }]])
];
const LIVING: [string, string, Record<string, number>][] = [
  ["mangrove", RF, { widthM: 200, maturity: 1 }], ["mangrove", SI, { widthM: 300, maturity: 1 }],
  ["tidal_wetland_polder", RF, { areaHa: 50, condition: 1 }], ["tidal_wetland_polder", SI, { areaHa: 100, condition: 1 }],
  ["wetland", RF, { areaHa: 30, depthM: 0.5, catchment: ST_INEZ }], ["wetland", SI, { areaHa: 60, depthM: 0.5, catchment: OUREM }],
  ["dune", MI, { crossSectionM2: 80, crestM: 4, frontageShare: 1 }], ["coastal_vegetation", MI, { widthM: 100, maturity: 1 }]
];
const WALLS: [string, string, Record<string, number>][] = [
  ...[RF, SI, MI, DP].map((s): [string, string, Record<string, number>] => ["seawall", s, { crestM: 3.5, frontageShare: 1 }]),
  ["creek_gate", RF, { crestM: 3.5, catchment: OUREM }], ["creek_gate", RF, { crestM: 3.5, catchment: ST_INEZ }]
];
export const PACKAGES: Package[] = [
  { id: "city_drainage", name: "City drainage", summary: "Pumps, storage, outfall gates and cleared creeks in three catchments.", helps: ["rain"], placements: build(DRAINAGE, "pk-drain") },
  { id: "living_shoreline", name: "Living shoreline", summary: "Mangroves on both banks, repaired khazans, new wetlands, and a planted dune at Miramar.", helps: ["surge", "flood", "compound", "rain"], placements: build(LIVING, "pk-living") },
  { id: "walls_gates", name: "Walls and gates", summary: "3.5 m walls on all four frontages with tidal gates at the two creek mouths.", helps: ["surge", "flood", "compound"], placements: build(WALLS, "pk-walls") },
  { id: "combined", name: "Combined", summary: "All three packages together.", helps: ["surge", "flood", "compound", "rain"], placements: build([...DRAINAGE, ...LIVING, ...WALLS], "pk-all") }
];

/** The hazards a solution acts on, from its mechanisms. */
export function helpsWith(solutionId: string): string[] {
  const out = new Set<string>();
  for (const e of SOLUTION_BY_ID[solutionId]?.effects ?? []) {
    if (["rain_retention", "rain_pumping", "drain_capacity", "backflow_gate"].includes(e.kind)) out.add("rain");
    else if (["flood_storage", "flood_storage_with_breach"].includes(e.kind)) { out.add("flood"); out.add("compound"); }
    else if (["crest_barrier", "creek_mouth_barrier"].includes(e.kind)) { out.add("surge"); out.add("flood"); out.add("compound"); }
    else { out.add("surge"); out.add("compound"); }
  }
  return ["rain", "surge", "flood", "compound"].filter((h) => out.has(h));
}
