/**
 * The do-nothing library, worked out ahead by scripts/build-baseline.ts and shipped with the code. What every run has in
 * common is stored once; flood depths are stored as [cell, depth in cm, class].
 */
import type { RunRecord } from "@resilience/meta-mind";
import packed from "./data/baseline.json";

type Depths = [number, number, number][];
export interface PackedBaseline { registry_versions: RunRecord["registry_versions"]; plan_handoffs: RunRecord["plan"]["handoffs"]; runs: (Omit<RunRecord, "registry_versions"> & { depths: Depths })[] }

export function pack(runs: RunRecord[]): PackedBaseline {
  return {
    registry_versions: runs[0]?.registry_versions ?? [],
    plan_handoffs: runs[0]?.plan.handoffs ?? [],
    runs: runs.map(({ registry_versions: _shared, ...r }) => ({
      ...r, plan: { ...r.plan, handoffs: [], steps: r.plan.steps.map((s) => ({ ...s, inputs_from: [] })) },
      result: r.result ? { ...r.result, depth_cells: undefined } : r.result,
      depths: (r.result?.depth_cells ?? []).map((c): [number, number, number] => [c.index, Math.round(c.depth_m * 100), c.cls])
    }))
  };
}
export function baselineRuns(): RunRecord[] {
  const p = packed as unknown as PackedBaseline;
  return p.runs.map(({ depths, ...r }) => ({
    ...r, registry_versions: p.registry_versions,
    plan: { ...r.plan, handoffs: p.plan_handoffs, steps: r.plan.steps.map((s) => ({ ...s, inputs_from: p.plan_handoffs.filter((h) => h.to_model === s.model) })) },
    result: r.result ? { ...r.result, depth_cells: depths.map(([index, cm, cls]) => ({ index, depth_m: cm / 100, cls })) } : r.result
  }));
}
