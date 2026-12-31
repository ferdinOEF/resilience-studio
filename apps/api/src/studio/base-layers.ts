/** Map layers cut from the model's own grids: frontages, creek catchments, buildings, roads, people, vulnerability, slope. */
import type { Feature, FeatureCollection } from "geojson";
import { AREA, CATCHMENTS, DERIVED, GRIDS, IN_SCOPE, RAIN, SLOPE_DEG, type SegmentDef } from "@resilience/core";
import { cellsGeoJSON } from "./geometry";

const all = <T>(fn: (i: number) => T | null): { i: number; v: T }[] => { const out: { i: number; v: T }[] = []; for (let i = 0; i < IN_SCOPE.length; i++) { const v = IN_SCOPE[i] ? fn(i) : null; if (v !== null) out.push({ i, v }); } return out; };

export function frontagesGeoJSON(): FeatureCollection {
  return { type: "FeatureCollection", features: DERIVED.segments.flatMap((s, k) => cellsGeoJSON([...s.shoreCells], { id: s.id, name: (AREA.segments as SegmentDef[])[k].name }).features) };
}
export function catchmentsGeoJSON(): FeatureCollection {
  return { type: "FeatureCollection", features: CATCHMENTS.cells.flatMap((cells, k) => cellsGeoJSON([...cells], { id: k, name: RAIN.catchments[k].name.replace(/ \(.*/, "") }).features) };
}

interface GridSpec { title: string; note: string; classes: { label: string; min: number }[]; value: (i: number) => number }
/** Classes from low to high; a cell takes the last class whose `min` it reaches. */
export const GRID_LAYERS = {
  buildings: { title: "Buildings", note: "OpenStreetMap and Microsoft building footprints, per 55 m square", classes: [{ label: "1 to 3", min: 0.5 }, { label: "4 to 8", min: 3.5 }, { label: "9 or more", min: 8.5 }], value: (i: number) => GRIDS.buildings[i] },
  roads: { title: "Roads", note: "OpenStreetMap roads, square metres of road surface per 55 m square", classes: [{ label: "Some road", min: 1 }, { label: "Main or several roads", min: 600 }], value: (i: number) => GRIDS.m2.roads[i] },
  people: { title: "People", note: "GHS-POP 2020 matched to Census 2011 totals with growth, per 55 m square", classes: [{ label: "1 to 5", min: 0.5 }, { label: "6 to 15", min: 5.5 }, { label: "16 to 30", min: 15.5 }, { label: "Over 30", min: 30.5 }], value: (i: number) => GRIDS.pop[i] },
  vulnerability: { title: "Social vulnerability", note: "Census 2011 households, work and literacy by census town", classes: [{ label: "Lower", min: 0 }, { label: "Middle", min: 1 }, { label: "Higher", min: 2 }], value: (i: number) => (GRIDS.pop[i] > 0.5 ? GRIDS.svi[i] : -1) },
  slope: { title: "Slope", note: "From the ground heights in the model", classes: [{ label: "10 to 15 degrees", min: 10 }, { label: "15 to 20 degrees", min: 15 }, { label: "Over 20 degrees", min: 20 }], value: (i: number) => SLOPE_DEG[i] }
} satisfies Record<string, GridSpec>;

const cache = new Map<string, unknown>();
export function gridLayer(name: keyof typeof GRID_LAYERS): { title: string; note: string; classes: string[]; data: FeatureCollection } {
  const hit = cache.get(name);
  if (hit) return hit as ReturnType<typeof gridLayer>;
  const g: GridSpec = GRID_LAYERS[name];
  const cells: number[][] = g.classes.map(() => []);
  for (const { i, v } of all((i) => { const x = g.value(i); let k = -1; g.classes.forEach((c, n) => { if (x >= c.min) k = n; }); return k < 0 ? null : k; })) cells[v].push(i);
  const features: Feature[] = cells.flatMap((c, k) => (c.length ? cellsGeoJSON(c, { band: k + 1, label: g.classes[k].label }).features : []));
  const out = { title: g.title, note: g.note, classes: g.classes.map((c) => c.label), data: { type: "FeatureCollection" as const, features } };
  cache.set(name, out);
  return out;
}
