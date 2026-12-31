/** The address bar holds the scenario, the solutions and the comparison, so a link reopens the same view. */
import { HAZARDS, type Hazard, type Pathway, type ReturnPeriod } from "../admin/types";
import { DO_NOTHING, OPENING, type Placement, type ScenarioChoice, type SolutionSet } from "./types";

/** what each side of a comparison shows: nothing added, my solutions, a package, or today's habitat taken away */
export type Side = "none" | "mine" | `pkg:${string}` | "lost:mangroves" | "lost:khazans";
export interface LinkState { scenario: ScenarioChoice; set: SolutionSet; hood: string | null; a: Side; b: Side | null }

const round = (n: number, d: number) => String(Math.round(n * 10 ** d) / 10 ** d);
/** solution~frontage~lon,lat~key:value,key:value  with ! between placements */
export function encodeSet(placements: Placement[]): string {
  return placements.map((p) => [p.solutionId, p.segmentId, `${round(p.lon, 5)},${round(p.lat, 5)}`, Object.entries(p.params).map(([k, v]) => `${k}:${round(v, 4)}`).join(",")].join("~")).join("!");
}
export function decodeSet(s: string): Placement[] {
  return s.split("!").flatMap((t, i): Placement[] => {
    const [solutionId, segmentId, at, params = ""] = t.split("~");
    const [lon, lat] = (at ?? "").split(",").map(Number);
    if (!solutionId || !segmentId || !Number.isFinite(lon) || !Number.isFinite(lat)) return [];
    const kv = params.split(",").map((x) => x.split(":")).filter(([k, v]) => k && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]);
    return [{ id: `p${i + 1}-${solutionId}`, solutionId, segmentId, lon, lat, params: Object.fromEntries(kv) }];
  }).slice(0, 60);
}

export function toQuery(l: LinkState): string {
  const q = new URLSearchParams();
  const s = l.scenario;
  q.set("hazard", s.hazard);
  q.set("chance", String(s.rp));
  q.set("year", String(s.year));
  q.set("pathway", s.pathway);
  if (s.bundsFailed) q.set("bunds", "failed");
  if (s.mala !== "working") q.set("mala", s.mala);
  if (l.hood) q.set("place", l.hood);
  if (l.a !== "none") q.set("a", l.a);
  if (l.b) q.set("b", l.b);
  if (l.set.placements.length) { q.set("name", l.set.label); q.set("set", encodeSet(l.set.placements)); }
  return `?${q.toString().replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%7E/g, "~").replace(/%21/g, "!")}`;
}

const isSide = (s: string | null): s is Side => !!s && /^(none|mine|pkg:[a-z_]+|lost:(mangroves|khazans))$/.test(s);
export function fromQuery(search: string): LinkState {
  const q = new URLSearchParams(search);
  const one = <T extends string>(k: string, ok: readonly T[], d: T): T => ((ok as readonly string[]).includes(q.get(k) ?? "") ? (q.get(k) as T) : d);
  const year = Math.round(Number(q.get("year") ?? OPENING.year));
  const placements = q.get("set") ? decodeSet(q.get("set")!) : [];
  return {
    scenario: {
      hazard: one<Hazard>("hazard", HAZARDS, OPENING.hazard),
      rp: Number(one("chance", ["1", "10", "50", "100"] as const, "50")) as ReturnPeriod,
      year: year >= 2025 && year <= 2100 ? year : OPENING.year,
      pathway: one<Pathway>("pathway", ["ssp126", "ssp245", "ssp585"], OPENING.pathway),
      bundsFailed: q.get("bunds") === "failed",
      mala: one("mala", ["working", "stopped", "before_2023"] as const, "working")
    },
    set: placements.length ? { id: "mine", label: (q.get("name") ?? "My solutions").slice(0, 120), placements } : DO_NOTHING,
    hood: /^[a-z_]{2,30}$/.test(q.get("place") ?? "") ? q.get("place") : null,
    a: isSide(q.get("a")) ? (q.get("a") as Side) : "none",
    b: isSide(q.get("b")) ? (q.get("b") as Side) : null
  };
}
