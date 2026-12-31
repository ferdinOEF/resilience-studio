/**
 * Shapes the studio reads from the API (apps/api/src/routes/{places,runs,solutions}.ts). The run, model and registry
 * shapes are shared with the admin side (../admin/types.ts, ../api.ts); only the place, gate, solutions and policy
 * shapes are restated here.
 */
import type { FeatureCollection } from "geojson";
import type { Grounding, Level, SourceType } from "../api";
import type { Hazard, Pathway, ReturnPeriod, RunSummary } from "../admin/types";

export interface PlaceSummary {
  id: string;
  name: string;
  level: "national" | "state" | "city";
  layers: number;
  updated_at: string;
}

export type LayerStatus = "supplied" | "derived" | "not_yet_supplied";

export interface LayerInfo {
  id: string;
  title: string;
  kind: string;
  file: string | null;
  format: string;
  crs: string;
  source: string;
  source_type: SourceType;
  citation_ids: string[];
  level: Level;
  grounding: Grounding;
  status: LayerStatus;
  admin_only: boolean;
  replaced_by: string | null;
  note: string;
}

export interface PolicyInstrument {
  id: string;
  title: string;
  issuer: string;
  year: number | null;
  kind: string;
  file: string | null;
  url: string | null;
  status: "supplied" | "public_not_fetched" | "not_yet_supplied";
  applicability: "confirmed" | "to_confirm_clause_by_clause";
}

export interface CalibrationEventInfo {
  id: string;
  name: string;
  date: string;
  hazard: string;
  observations: { kind: string; source: string; file: string | null; status: LayerStatus }[];
  status: "observations_pending" | "ready" | "calibrated";
}

export interface Manifest {
  id: string;
  name: string;
  level: "national" | "state" | "city";
  geography: { city?: string; state?: string; national: string };
  bbox: [number, number, number, number];
  description: string;
  layers: LayerInfo[];
  calibration_events: CalibrationEventInfo[];
  policy_corpus: PolicyInstrument[];
  overrides_national: string[];
  updated_at: string;
}

export interface InventoryRow {
  id: string;
  title: string;
  status: LayerStatus;
  grounding: Grounding;
  admin_only: boolean;
  replaced_by: string | null;
}

export interface PlaceResponse {
  manifest: Manifest;
  studio_layers: string[];
  inventory: InventoryRow[];
}

export interface LayerResponse {
  layer: LayerInfo;
  data: FeatureCollection;
}

export interface CrzResponse {
  classes: Record<string, string>;
  grounding: string;
  source: string;
  data: FeatureCollection;
}

export interface ZoneStats {
  id: string;
  name: string;
  cells: number;
  people_total: number;
  buildings_total: number;
  flooded_cells: number;
  flooded_km2: number;
  bunded_km2: number;
  people_in_flood: number;
  buildings_in_flood: number;
  depth_mean_m: number | null;
  depth_max_m: number | null;
  people_share: number;
  svi_higher_share: number;
  rank: number;
  rank_class: 1 | 2 | 3 | 4;
}

export interface SiteState { id: string; name: string; kind: "shelter" | "hospital" | "emergency"; lon: number; lat: number; places: number | null; dry: boolean; depth_m: number; on_map: boolean }
export interface CentresView { sites: SiteState[]; shelters_dry: number; shelters_total: number; places_dry: number; nearest: Record<string, { id: string; name: string; km: number } | null> }
export interface CostRange { low: number; high: number; years: [number, number] }

/** POST /api/runs/view: everything the studio shows for one scenario. */
export interface View {
  run: RunSummary;
  extent: FeatureCollection;
  zones: ZoneStats[];
  centres: CentresView;
  cost: CostRange | null;
  placements: { id: string; cost: CostRange | null; footprint: FeatureCollection }[];
}

/** One effect or instance parameter of a solution, as the registry resolves it (value null = not in the approved registry). */
export interface SolutionParam {
  registry_id: string;
  value: number | null;
  low: number | null;
  high: number | null;
  unit: string;
  grounding: Grounding | string;
  level_used: string | null;
  level_label?: string;
  status: string;
  version_id?: string;
  citation_ids: string[];
  citation?: string;
  label: string;
}

export interface InstanceParam extends SolutionParam {
  key: string;
  step: number | null;
  options: { value: number; label: string }[] | null;
  note: string | null;
}

export interface IpccReference {
  row: string;
  technicalEconomic: string;
  institutionalGeophysical: string;
  socioEcological: string;
  general: string;
  effectiveness: string;
  mappingGrounding: string;
  mappingNote: string;
  citations: string[];
}

export type SolutionCategory = "nbs" | "engineered" | "hybrid";

export interface Solution {
  id: string;
  name: string;
  category: SolutionCategory;
  summary: string;
  evidence: string;
  hazard_components: string[];
  allowed_settings: string[];
  allowed_segments: string[];
  place_as: "point" | "line" | null;
  effects: { kind: string; params: Record<string, SolutionParam> }[];
  instance_params: InstanceParam[];
  ipcc_ar6_reference: IpccReference | null;
  /** hazards this solution acts on */
  helps: Hazard[];
  scale: "frontage" | "catchment" | "creek_mouth" | "khazan" | "wetland";
  cost: { per: string; unit: string; low: number; high: number; years: [number, number]; basis: string; url: string | null; published: string | null; benefits: string; side_effects: string } | null;
}

/** Ready-made packages as the API lists them. */
export interface PackageDef { id: string; name: string; summary: string; helps: Hazard[]; placements: { id: string; solutionId: string; segmentId: string; params: Record<string, number>; geometry: { type: "Point"; coordinates: [number, number] } }[] }
export interface SitingResult { ok: boolean; point: [number, number] | null; segmentId: string | null; catchment: number | null; message: string; limits: { key: string; max: number; note: string }[] }

export interface SegmentDef {
  id: string;
  name: string;
  setting: string;
  khazanPresent: boolean;
  settingNote?: string;
}

export interface SolutionsResponse {
  solutions: Solution[];
  segments: SegmentDef[];
  catchments: string[];
  packages: PackageDef[];
  room: { mangrove_m: Record<string, number>; khazan_ha: Record<string, number>; wetland_ha: number[] };
  rubric: unknown;
  citations: Record<string, { short: string; full: string }>;
  admin: boolean;
}

export type PolicyState = "covered" | "partial" | "gap" | "conflict";
export interface PolicyClause { id: string; instrument: string; ref: string; text: string; quote: boolean; url: string }
export interface ClauseMap {
  place: string;
  note: string;
  states: Record<string, string>;
  instruments: { id: string; short: string; title: string; note?: string }[];
  risks: { id: string; title: string; chain_hazard: Hazard }[];
  cells: { risk: string; instrument: string; state: PolicyState; finding: string; clause_ids: string[]; review?: "draft" | "accepted" | "set_aside" }[];
  clauses: PolicyClause[];
  solution_fit: Record<string, { state: PolicyState; text: string; clause_ids: string[]; risk: string; instrument: string }>;
}

/** A solution placed on the map, at the point the model uses. */
export interface Placement {
  id: string;
  solutionId: string;
  segmentId: string;
  params: Record<string, number>;
  lon: number;
  lat: number;
}

export interface SolutionSet {
  id: string;
  label: string;
  placements: Placement[];
}

export const DO_NOTHING: SolutionSet = { id: "do-nothing", label: "Do nothing (today's measures)", placements: [] };

/** The one scenario every view shares. */
export interface ScenarioChoice {
  hazard: Hazard;
  rp: ReturnPeriod;
  year: number;
  pathway: Pathway;
  bundsFailed: boolean;
  mala: "working" | "stopped" | "before_2023";
}
export const OPENING: ScenarioChoice = { hazard: "rain", rp: 50, year: 2050, pathway: "ssp245", bundsFailed: false, mala: "working" };

export const STUDIO_HAZARD_LABEL: Record<Hazard, string> = { rain: "Heavy rain at high tide", surge: "Cyclone surge", flood: "River flood", compound: "Surge and river flood", slr: "Sea-level rise", landslide: "Landslide" };
export const RISK_CLASS_LABEL: Record<1 | 2 | 3 | 4, string> = { 1: "Low", 2: "Moderate", 3: "High", 4: "Very high" };
