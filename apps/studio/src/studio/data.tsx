/**
 * What every studio view shares: the scenario, the solutions, the place manifests and the catalogue. The model answers a
 * scenario through POST /api/runs/view; the last answer stays on screen while the next one is worked out.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "../api";
import { PATHWAY_LABEL } from "../admin/numbers";
import { fromQuery, toQuery, type LinkState, type Side } from "./link";
import { DO_NOTHING, STUDIO_HAZARD_LABEL, type PlaceResponse, type ScenarioChoice, type SolutionSet, type SolutionsResponse, type View } from "./types";

/* ------------------------------------------------------------------ fetch helpers */

const cache = new Map<string, Promise<unknown>>();

/** GET with a per-session cache for things that do not change while the page is open (geometry, manifests). */
export function cachedGet<T>(path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined;
  if (!p) {
    p = api<T>(path).catch((e) => {
      cache.delete(path);
      throw e;
    });
    cache.set(path, p);
  }
  return p;
}

export interface Fetched<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** Fetch a path (null = nothing to fetch). cached=true goes through the session cache. */
export function useFetch<T>(path: string | null, cached = true): Fetched<T> {
  const [state, setState] = useState<Fetched<T>>({ data: null, error: null, loading: !!path });
  useEffect(() => {
    if (!path) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    (cached ? cachedGet<T>(path) : api<T>(path))
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((e) => live && setState({ data: null, error: errorMessage(e), loading: false }));
    return () => {
      live = false;
    };
  }, [path, cached]);
  return state;
}

/* ------------------------------------------------------------------ asking the model */

export type LostHabitat = "mangroves" | "khazans";
/** The scenario as the API takes it. */
export function scenarioBody(s: ScenarioChoice, set: SolutionSet = DO_NOTHING, without: LostHabitat[] = []) {
  return {
    hazard: s.hazard, headline_rp: s.rp, year: s.year, pathway: s.pathway, bunds_failed: s.bundsFailed, mala: s.mala, without,
    solution_set: { id: set.id, label: set.label.slice(0, 200), placements: set.placements.map(({ id, solutionId, segmentId, params, lon, lat }) => ({ id, solutionId, segmentId, params, geometry: { type: "Point", coordinates: [lon, lat] } })) }
  };
}

const KEEP_MS = 60_000;
const answers = new Map<string, { t: number; p: Promise<unknown> }>();
/** Ask once per question; a registry edit elsewhere shows up within a minute. */
function ask<T>(path: string, body: string): Promise<T> {
  const key = `${path} ${body}`;
  const hit = answers.get(key);
  if (hit && Date.now() - hit.t < KEEP_MS) return hit.p as Promise<T>;
  const p = api<T>(path, { method: "POST", json: { scenario: JSON.parse(body) } }).catch((e) => { answers.delete(key); throw e; });
  answers.set(key, { t: Date.now(), p });
  if (answers.size > 60) answers.delete(answers.keys().next().value!);
  return p;
}

export interface Answered<T> { data: T | null; updating: boolean; error: string | null }
export function useAnswer<T>(path: string, body: object | null, keepLast = true): Answered<T> {
  const text = body ? JSON.stringify(body) : null;
  const [state, setState] = useState<Answered<T>>({ data: null, updating: !!text, error: null });
  const first = useRef(true);
  useEffect(() => {
    if (!text) { setState({ data: null, updating: false, error: null }); return; }
    let live = true;
    setState((s) => ({ data: keepLast ? s.data : null, updating: true, error: null }));
    // sliders move faster than the model: wait for a pause before asking
    const timer = setTimeout(() => {
      ask<T>(path, text)
        .then((data) => live && setState({ data, updating: false, error: null }))
        .catch((e) => live && setState((s) => ({ ...s, updating: false, error: errorMessage(e) })));
    }, first.current ? 0 : 180);
    first.current = false;
    return () => { live = false; clearTimeout(timer); };
  }, [path, text, keepLast]);
  return state;
}
export const useView = (body: object | null) => useAnswer<View>("/api/runs/view", body);

/* ------------------------------------------------------------------ the shared state */

export interface StudioState {
  india: PlaceResponse | null;
  panjim: PlaceResponse | null;
  catalogue: SolutionsResponse | null;
  scenario: ScenarioChoice;
  setScenario: (patch: Partial<ScenarioChoice>) => void;
  solutionSet: SolutionSet;
  setSolutionSet: (s: SolutionSet) => void;
  hood: string | null;
  setHood: (id: string | null) => void;
  sides: { a: Side; b: Side | null };
  setSides: (s: Partial<{ a: Side; b: Side | null }>) => void;
  /** open a whole saved state */
  open: (query: string) => void;
  query: string;
}

const StudioContext = createContext<StudioState | null>(null);
const LAST = "studio.last";

function initial(): LinkState {
  if (window.location.search.length > 1) return fromQuery(window.location.search);
  try { return fromQuery(window.sessionStorage.getItem(LAST) ?? ""); } catch { return fromQuery(""); }
}

export function StudioProvider({ children, path }: { children: ReactNode; path: string }) {
  const [state, setState] = useState<LinkState>(initial);
  const india = useFetch<PlaceResponse>("/api/places/india").data;
  const panjim = useFetch<PlaceResponse>("/api/places/panjim").data;
  const catalogue = useFetch<SolutionsResponse>("/api/solutions").data;
  const query = useMemo(() => toQuery(state), [state]);

  // the address follows the state; back and forward follow the address
  useEffect(() => {
    if (window.location.search !== query) window.history.replaceState(null, "", window.location.pathname + query);
    try { window.sessionStorage.setItem(LAST, query); } catch { /* private mode */ }
  }, [query, path]);
  useEffect(() => {
    const back = () => { if (window.location.search.length > 1) setState(fromQuery(window.location.search)); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const setScenario = useCallback((patch: Partial<ScenarioChoice>) => setState((s) => ({ ...s, scenario: { ...s.scenario, ...patch } })), []);
  const setSolutionSet = useCallback((set: SolutionSet) => setState((s) => ({ ...s, set: set.placements.length ? set : DO_NOTHING })), []);
  const setHood = useCallback((hood: string | null) => setState((s) => ({ ...s, hood })), []);
  const setSides = useCallback((p: Partial<{ a: Side; b: Side | null }>) => setState((s) => ({ ...s, ...p })), []);
  const open = useCallback((q: string) => setState(fromQuery(q)), []);

  const value = useMemo<StudioState>(
    () => ({ india, panjim, catalogue, scenario: state.scenario, setScenario, solutionSet: state.set, setSolutionSet, hood: state.hood, setHood, sides: { a: state.a, b: state.b }, setSides, open, query }),
    [india, panjim, catalogue, state, setScenario, setSolutionSet, setHood, setSides, open, query]
  );
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioState {
  const s = useContext(StudioContext);
  if (!s) throw new Error("useStudio() needs a <StudioProvider>");
  return s;
}

/** Which scenario choices matter for a hazard: the rest is not offered. */
export const uses = {
  chance: (s: ScenarioChoice) => s.hazard !== "slr",
  year: (s: ScenarioChoice) => s.hazard !== "landslide",
  pathway: (s: ScenarioChoice) => s.hazard !== "landslide" && s.year > 2025,
  bunds: (s: ScenarioChoice) => ["surge", "flood", "compound", "slr"].includes(s.hazard),
  mala: (s: ScenarioChoice) => s.hazard === "rain"
};
export const chanceLabel = (rp: number) => (rp === 1 ? "Every year" : `1-in-${rp} year`);
/** "Heavy rain at high tide · 1-in-50 year · 2050 · SSP2-4.5" */
export function scenarioLabel(s: ScenarioChoice): string {
  return [STUDIO_HAZARD_LABEL[s.hazard], uses.chance(s) ? chanceLabel(s.rp) : null, uses.year(s) ? String(s.year) : null, uses.pathway(s) ? PATHWAY_LABEL[s.pathway] : null, uses.bunds(s) && s.bundsFailed ? "khazan bunds failed" : null, uses.mala(s) && s.mala !== "working" ? (s.mala === "stopped" ? "Mala pumps stopped" : "Mala before 2023") : null].filter(Boolean).join(" · ");
}
