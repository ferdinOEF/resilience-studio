/** Solution sets: packages as sets, both sides of a comparison, and small naming helpers. */
import type { Hazard } from "../admin/types";
import { scenarioBody, type LostHabitat } from "./data";
import type { Side } from "./link";
import { DO_NOTHING, type PackageDef, type Placement, type ScenarioChoice, type Solution, type SolutionSet, type SolutionsResponse } from "./types";

export const shortName = (name: string) => name.startsWith("Flap") ? "Outfall flap gates" : name.split(" (")[0].split(" / ")[0];
export const solName = (sols: Solution[], id: string) => shortName(sols.find((s) => s.id === id)?.name ?? id.replace(/_/g, " "));

export function packageSet(p: PackageDef): SolutionSet {
  return { id: p.id, label: p.name, placements: p.placements.map((q) => ({ id: q.id, solutionId: q.solutionId, segmentId: q.segmentId, params: q.params, lon: q.geometry.coordinates[0], lat: q.geometry.coordinates[1] })) };
}

/** A name for a set put together by hand: what is in it. */
export function nameSet(placements: Placement[], sols: Solution[]): string {
  const names = [...new Set(placements.map((p) => solName(sols, p.solutionId)))];
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ");
}

export interface SideDef { side: Side; label: string; set: SolutionSet; without: LostHabitat[] }
export function sideDef(side: Side, mine: SolutionSet, cat: SolutionsResponse | null): SideDef {
  const plain = (label: string, without: LostHabitat[] = []): SideDef => ({ side, label, set: DO_NOTHING, without });
  if (side === "mine") return mine.placements.length ? { side, label: mine.label, set: mine, without: [] } : plain("Do nothing more");
  if (side === "lost:mangroves") return plain("Today's mangroves lost", ["mangroves"]);
  if (side === "lost:khazans") return plain("Today's khazans lost", ["khazans"]);
  if (side.startsWith("pkg:")) {
    const p = cat?.packages.find((x) => x.id === side.slice(4));
    if (p) return { side, label: p.name, set: packageSet(p), without: [] };
  }
  return plain("Do nothing more");
}
export const sideBody = (s: ScenarioChoice, d: SideDef) => scenarioBody(s, d.set, d.without);
/** The side to show for B: what was chosen, or a sensible start when nothing (or an emptied set) was. */
export const pickB = (b: Side | null, mine: SolutionSet, hazard: Hazard): Side => (!b || (b === "mine" && !mine.placements.length) ? defaultB(mine, hazard) : b);
/** What to compare with when nobody has chosen yet. */
export const defaultB = (mine: SolutionSet, hazard: Hazard): Side => (mine.placements.length ? "mine" : hazard === "rain" ? "pkg:city_drainage" : "pkg:living_shoreline");
