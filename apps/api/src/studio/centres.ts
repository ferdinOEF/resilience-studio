/**
 * Relief centres, hospitals and emergency services against a run's flood map: which stay dry, and the nearest dry
 * relief centre for each neighbourhood.
 */
import type { FeatureCollection, Point, Position } from "geojson";
import { GRID, GRID_DATA } from "@resilience/core";
import { getLayer } from "@resilience/places";
import type { RunRecord } from "@resilience/meta-mind";

export interface SiteState { id: string; name: string; kind: "shelter" | "hospital" | "emergency"; lon: number; lat: number; places: number | null; dry: boolean; depth_m: number; on_map: boolean }
export interface CentresView { sites: SiteState[]; shelters_dry: number; shelters_total: number; places_dry: number; nearest: Record<string, { id: string; name: string; km: number } | null> }

const bb = GRID_DATA.bbox;
function cellAt(lon: number, lat: number): number {
  const c = Math.floor((lon - bb.lon_min) / GRID_DATA.cellDeg), r = Math.floor((bb.lat_max - lat) / GRID_DATA.cellDeg);
  return c >= 0 && r >= 0 && c < GRID.cols && r < GRID.rows ? r * GRID.cols + c : -1;
}
const km = (a: Position, b: Position) => Math.hypot((a[0] - b[0]) * 107.3, (a[1] - b[1]) * 111.3);

/** Middle of a neighbourhood: its landmark, where the name sits on the map. */
const HOODS = (getLayer("panjim", "neighbourhoods")!.data as FeatureCollection).features.map((f) => ({ id: f.properties!.id as string, at: [f.properties!.landmark.lon, f.properties!.landmark.lat] as Position }));
const SITES = (getLayer("panjim", "sites")!.data as FeatureCollection<Point>).features;

export function centresFor(run: RunRecord): CentresView {
  const depth = new Map((run.result?.depth_cells ?? []).map((c) => [c.index, c.depth_m]));
  const sites = SITES.map((f): SiteState => {
    const [lon, lat] = f.geometry.coordinates;
    const i = cellAt(lon, lat);
    const d = depth.get(i) ?? 0;
    return { id: f.properties!.id, name: f.properties!.name, kind: f.properties!.kind, places: f.properties!.places ?? null, lon, lat, dry: !depth.has(i), depth_m: Math.round(d * 100) / 100, on_map: i >= 0 };
  });
  const dry = sites.filter((s) => s.kind === "shelter" && s.dry);
  const nearest = Object.fromEntries(HOODS.map((h) => {
    const best = dry.map((s) => ({ id: s.id, name: s.name, km: Math.round(km(h.at, [s.lon, s.lat]) * 10) / 10 })).sort((a, b) => a.km - b.km)[0];
    return [h.id, best ?? null];
  }));
  return { sites, shelters_dry: dry.length, shelters_total: sites.filter((s) => s.kind === "shelter").length, places_dry: dry.reduce((a, s) => a + (s.places ?? 0), 0), nearest };
}
