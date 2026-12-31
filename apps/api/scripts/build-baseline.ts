/** Works out the do-nothing library and writes src/pilot/data/baseline.json. Run after any change to the model or the seeded registry: pnpm --filter @resilience/api baseline */
import { writeFileSync } from "node:fs";
import { buildSeed, PANJIM, resolveAll } from "@resilience/registry";
import { pack } from "../src/pilot/baseline";
import { computeRun, libraryScenarios } from "../src/runs/service";

const resolved = resolveAll(buildSeed().entries, PANJIM, { allowUnapproved: true });
const runs = [];
for (const s of libraryScenarios()) {
  const run = await computeRun(s, "Resilience Studio", resolved);
  if (run.status !== "ok") throw new Error(`${s.hazard} ${s.horizon} ${s.pathway}: ${run.error}`);
  // fixed times, so that rebuilding with the same model writes the same file
  const text = JSON.stringify(run).replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "2026-12-31T06:00:00.000Z");
  runs.push({ ...JSON.parse(text), duration_ms: 0 });
}
const file = new URL("../src/pilot/data/baseline.json", import.meta.url);
writeFileSync(file, JSON.stringify(pack(runs)));
console.log(`${runs.length} runs, ${Math.round(JSON.stringify(pack(runs)).length / 1024)} KB`);
