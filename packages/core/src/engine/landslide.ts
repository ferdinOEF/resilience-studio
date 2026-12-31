/**
 * Shallow landslides set off by heavy rain: the infinite-slope factor of safety, cell by cell.
 *
 *   FS = (c + (g - m gw) z cos2(b) tan(phi)) / (g z sin(b) cos(b)),   m = min(1, m0 + rain x infiltration / (porosity x z))
 *
 * b is the steepest fall from a cell to a neighbour on the terrain grid. A cell counts as unstable when FS < 1. This
 * marks slopes where a slide could start in the event; it does not say that every one of them will fail.
 */
import { neighbours, type Grid } from "./grid";
import type { Param, Bound } from "./types";

export type LandslideParams = Record<"cohesionKPa" | "frictionDeg" | "soilDepthM" | "unitWeightKNm3" | "antecedentWetness" | "infiltrationShare" | "drainablePorosity" | "slideShare" | "structureLoss", Param>;
export type LandslideValues = Record<keyof LandslideParams, number>;

/** Values at a bound: "low" takes the most hazardous end of every range, "high" the least hazardous. */
export function landslideValues(p: LandslideParams, bound: Bound): LandslideValues {
  return Object.fromEntries((Object.entries(p) as [keyof LandslideParams, Param][]).map(([k, x]) => {
    if (bound === "central" || x.low === undefined || x.high === undefined) return [k, x.value];
    const worst = x.moreHazardous === "lower" ? x.low : x.high;
    return [k, bound === "low" ? worst : worst === x.low ? x.high : x.low];
  })) as LandslideValues;
}

/** Steepest fall (degrees) from each land cell to a neighbour. */
export function slopeDeg(g: Grid, elevM: Float32Array): Float32Array {
  const out = new Float32Array(elevM.length);
  for (let i = 0; i < elevM.length; i++) {
    if (!Number.isFinite(elevM[i])) continue;
    let steep = 0;
    for (const j of neighbours(g, i)) {
      if (!Number.isFinite(elevM[j])) continue;
      const dx = ((j % g.cols) - (i % g.cols)) * g.dxKm * 1000, dy = (Math.floor(j / g.cols) - Math.floor(i / g.cols)) * g.dyKm * 1000;
      steep = Math.max(steep, (elevM[i] - elevM[j]) / Math.hypot(dx, dy));
    }
    out[i] = (Math.atan(steep) * 180) / Math.PI;
  }
  return out;
}

export function safetyFactor(slope: number, rainMm: number, v: LandslideValues): number {
  if (slope < 1) return Infinity;
  const b = (slope * Math.PI) / 180, z = v.soilDepthM;
  const m = Math.min(1, v.antecedentWetness + ((rainMm / 1000) * v.infiltrationShare) / (v.drainablePorosity * z));
  return (v.cohesionKPa + (v.unitWeightKNm3 - m * 9.81) * z * Math.cos(b) ** 2 * Math.tan((v.frictionDeg * Math.PI) / 180)) / (v.unitWeightKNm3 * z * Math.sin(b) * Math.cos(b));
}

export function unstableCells(slope: Float32Array, land: (i: number) => boolean, rainMm: number, v: LandslideValues): number[] {
  const out: number[] = [];
  for (let i = 0; i < slope.length; i++) if (land(i) && safetyFactor(slope[i], rainMm, v) < 1) out.push(i);
  return out;
}
