/** Risk at State scale: Goa's talukas shaded by what you choose to show, towns, cyclone tracks and beaches. */
import { useMemo, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Point } from "geojson";
import { fmtPeople } from "../admin/numbers";
import type { Hazard } from "../admin/types";
import { Link } from "../router";
import { scenarioBody, scenarioLabel, useFetch, useStudio, useView } from "./data";
import { LEGEND_ROOM, bboxOf, centroidOf, padBounds, StudioMap, useGeoJson, useMarkers, type MarkerDef } from "./Map";
import { RISK_HEX } from "./cityLayers";
import { ScenarioPicker } from "./ScenarioPicker";
import { Layout, ScaleControl } from "./Shell";
import { CheckRow, DASH, GreyNote, Legend, RadioRow, RiskChip, SectionLabel, StatTile, Swatch, Updating } from "./ui";
import { RISK_CLASS_LABEL, STUDIO_HAZARD_LABEL, type LayerResponse } from "./types";

type Mode = "combined" | "hazard" | "people" | "coverage";
type Cls = 1 | 2 | 3 | 4;
const MODE_LABEL: Record<Mode, string> = { combined: "Combined risk", hazard: "Hazard only", people: "People exposed", coverage: "Model coverage" };
interface Taluka { id: string; name: string; people: number; hazard: Record<string, number> }

const level = (t: Taluka, h: Hazard) => (h === "compound" ? Math.max(t.hazard.surge, t.hazard.flood) : t.hazard[h]) ?? 1;
const peopleLevel = (t: Taluka) => (t.people >= 170_000 ? 3 : t.people >= 80_000 ? 2 : 1);
const HAZARD_CLS: Record<number, Cls> = { 1: 1, 2: 3, 3: 4 };
const SUM_CLS: Record<number, Cls> = { 2: 1, 3: 2, 4: 3, 5: 3, 6: 4 };
const PILOT = "tiswadi";
function classOf(t: Taluka, m: Mode, h: Hazard): Cls {
  if (m === "hazard") return HAZARD_CLS[level(t, h)];
  if (m === "people") return HAZARD_CLS[peopleLevel(t)];
  if (m === "coverage") return t.id === PILOT ? 4 : 1;
  return SUM_CLS[level(t, h) + peopleLevel(t)];
}
const COVERAGE_HEX: Record<number, string> = { 4: "#0f6e76", 1: "#dfe5e7" };
const PEOPLE_HEX: Record<number, string> = { 1: "#d6e6df", 3: "#7cb8a5", 4: "#1f6b57" };
const hex = (m: Mode, c: Cls) => (m === "coverage" ? COVERAGE_HEX[c] : m === "people" ? PEOPLE_HEX[c] : RISK_HEX[c]);
const PEOPLE_WORD: Record<number, string> = { 1: "Under 80,000", 3: "80,000 to 170,000", 4: "Over 170,000" };

export function RiskState() {
  const { scenario } = useStudio();
  const [map, setMap] = useState<MLMap | null>(null);
  const [mode, setMode] = useState<Mode>("combined");
  const [sel, setSel] = useState<string | null>(null);
  const [on, setOn] = useState({ towns: true, tracks: false, beaches: false });
  const talukas = useFetch<LayerResponse>("/api/places/india/layers/talukas").data?.data ?? null;
  const towns = useFetch<LayerResponse>("/api/places/india/layers/goa_towns").data?.data ?? null;
  const tracks = useFetch<LayerResponse>(on.tracks ? "/api/places/india/layers/cyclone_tracks" : null).data?.data ?? null;
  const beaches = useFetch<LayerResponse>(on.beaches ? "/api/places/india/layers/beach_change" : null).data?.data ?? null;
  const { data: view, updating, error } = useView(scenarioBody(scenario));

  const list = useMemo<Taluka[]>(() => (talukas?.features ?? []).map((f) => ({ id: String(f.properties!.id), name: String(f.properties!.name), people: Number(f.properties!.population_2011), hazard: f.properties!.hazard as Record<string, number> })), [talukas]);
  const ranked = useMemo(() => [...list].sort((a, b) => classOf(b, mode, scenario.hazard) - classOf(a, mode, scenario.hazard) || b.people - a.people), [list, mode, scenario.hazard]);
  const styled = useMemo<FeatureCollection | null>(() => talukas && { type: "FeatureCollection", features: talukas.features.map((f) => { const t = list.find((x) => x.id === f.properties!.id)!; return { ...f, properties: { ...f.properties, colour: hex(mode, classOf(t, mode, scenario.hazard)), selected: t.id === sel } }; }) }, [talukas, list, mode, scenario.hazard, sel]);
  useGeoJson(map, "talukas", styled, [
    { id: "talukas-fill", type: "fill", paint: { "fill-color": ["get", "colour"], "fill-opacity": 0.72 } },
    { id: "talukas-line", type: "line", paint: { "line-color": "#ffffff", "line-width": 1.2 } },
    { id: "talukas-selected", type: "line", filter: ["==", ["get", "selected"], true], paint: { "line-color": "#0f6e76", "line-width": 3 } }
  ]);
  useGeoJson(map, "tracks", tracks, [{ id: "tracks-line", type: "line", paint: { "line-color": ["step", ["get", "max_wind_kt"], "#8b6fb0", 64, "#b0308f", 96, "#7a0f3d"], "line-width": 2, "line-opacity": 0.85 } }], on.tracks);
  const bounds = useMemo(() => { if (on.tracks) return [66, 8, 80, 21] as [number, number, number, number]; const b = bboxOf(talukas); return b ? padBounds(b, 0.06) : ([73.6, 14.85, 74.4, 15.85] as [number, number, number, number]); }, [talukas, on.tracks]);

  const markers = useMemo<MarkerDef[]>(() => {
    const out: MarkerDef[] = [];
    if (!on.tracks) for (const f of talukas?.features ?? []) { const c = centroidOf(f as Feature); if (c) out.push({ id: `t-${f.properties!.id}`, lngLat: [c[0], c[1] + 0.03], className: "map-label map-label-taluka", text: String(f.properties!.name) }); }
    if (on.towns) for (const f of (towns?.features ?? []) as Feature<Point>[]) { const p = f.properties!; out.push({ id: `p-${p.id}`, lngLat: f.geometry.coordinates as [number, number], className: `place-dot ${p.id === "panjim" ? "place-dot-modelled" : "place-dot-town"}`, title: `${p.name}, ${fmtPeople(p.population_2011)} people in 2011. ${p.summary}`, onClick: () => setSel(String(p.taluka)) }); }
    if (on.beaches) for (const f of (beaches?.features ?? []) as Feature<Point>[]) { const p = f.properties!; out.push({ id: `b-${p.name}`, lngLat: f.geometry.coordinates as [number, number], className: `beach beach-${p.trend}`, text: p.trend === "eroding" ? "−" : p.trend === "gaining" ? "+" : "=", title: `${p.name}: ${p.trend === "eroding" ? "losing sand" : p.trend === "gaining" ? "gaining sand" : "stable"}${p.m_per_year ? `, ${Math.abs(p.m_per_year)} m a year` : ""}` }); }
    // a storm's name goes somewhere along its own track that is clear of the other names
    const taken: number[][] = [];
    if (on.tracks) for (const f of tracks?.features ?? []) {
      const p = f.properties!;
      if (/^Cyclone of/.test(p.name)) continue;
      const line = f.geometry.type === "MultiLineString" ? f.geometry.coordinates.flat() : (f.geometry as GeoJSON.LineString).coordinates;
      const clear = (x: number[]) => Math.min(...taken.map((o) => Math.hypot((o[0] - x[0]) / 2.6, o[1] - x[1])), 9);
      const near = line.filter((x) => x[0] > 68 && x[0] < 78.5 && x[1] > 9.5 && x[1] < 20 && Math.hypot(x[0] - 74, x[1] - 15.3) > 0.8);
      if (!near.length) continue;
      const at = near.reduce((b, x) => (clear(x) > clear(b) ? x : b));
      taken.push(at);
      out.push({ id: `c-${p.name}-${p.year}`, lngLat: at as [number, number], className: "map-label", text: `${p.name} ${p.year}` });
    }
    return out;
  }, [talukas, towns, beaches, tracks, on]);
  useMarkers(map, markers);
  const onClick = (p: { lng: number; lat: number }) => { if (!map?.getLayer("talukas-fill")) return; const hit = map.queryRenderedFeatures(map.project([p.lng, p.lat]), { layers: ["talukas-fill"] })[0]; if (hit) setSel((s) => (s === hit.properties.id ? null : String(hit.properties.id))); };

  const t = list.find((x) => x.id === sel) ?? null;
  const word = (x: Taluka) => { const c = classOf(x, mode, scenario.hazard); return mode === "coverage" ? (x.id === PILOT ? "Street by street" : "State level") : mode === "people" ? PEOPLE_WORD[c] : RISK_CLASS_LABEL[c]; };
  const inTop = list.filter((x) => classOf(x, mode, scenario.hazard) === 4);
  const localTowns = (towns?.features ?? []).filter((f) => !sel || f.properties!.taluka === sel);
  const legend = ([...new Set(list.map((x) => classOf(x, mode, scenario.hazard)))] as Cls[]).sort();
  const summary: Record<Mode, string> = {
    combined: `${STUDIO_HAZARD_LABEL[scenario.hazard]} levels weighed with how many people live there.`,
    hazard: `Where ${STUDIO_HAZARD_LABEL[scenario.hazard].toLowerCase()} is most likely, whoever lives there.`,
    people: "How many people live in each taluka, whatever the hazard.",
    coverage: "Where the model works street by street, and where only state-level levels are used."
  };

  const rail = (
    <>
      <SectionLabel>Scale</SectionLabel>
      <ScaleControl scale="state" />
      <SectionLabel>Show</SectionLabel>
      <div className="rail-rows">{(Object.keys(MODE_LABEL) as Mode[]).map((m) => <RadioRow key={m} name="show" label={MODE_LABEL[m]} value={m} current={mode} onChange={(v) => setMode(v as Mode)} />)}</div>
      <ScenarioPicker />
      <SectionLabel>On the map</SectionLabel>
      <div className="rail-rows">
        <CheckRow label="Towns" checked={on.towns} onChange={(v) => setOn({ ...on, towns: v })} />
        <CheckRow label="Cyclone tracks since 1980" checked={on.tracks} onChange={(v) => setOn({ ...on, tracks: v })} hint="Storms that came within 300 km of Panjim. IBTrACS, NOAA" swatch="#b0308f" />
        <CheckRow label="Beaches losing or gaining sand" checked={on.beaches} onChange={(v) => setOn({ ...on, beaches: v })} hint="National Institute of Oceanography study, 1995 to 2023" />
      </div>
    </>
  );
  const card = (
    <>
      <div className="card-head">
        <SectionLabel>{t ? "Taluka" : "State"}</SectionLabel>
        <h1 className="card-title">{t?.name ?? "Goa"}</h1>
        <div className="muted small">{MODE_LABEL[mode]}. {summary[mode]}</div>
        {t ? <button type="button" className="link-btn small" onClick={() => setSel(null)}>Back to all of Goa</button> : null}
      </div>
      <div className="stat-tiles two">
        <StatTile label="People" value={list.length ? fmtPeople(t ? t.people : list.reduce((a, x) => a + x.people, 0)) : DASH} sub="Census 2011" />
        {t ? <StatTile label={MODE_LABEL[mode]} value={<span className="stat-word">{word(t)}</span>} sub={mode === "coverage" ? undefined : STUDIO_HAZARD_LABEL[scenario.hazard]} /> : <StatTile label={mode === "coverage" ? "Street by street" : mode === "people" ? "Largest group" : "Very high"} value={inTop.length} sub={`${inTop.length === 1 ? "taluka" : "talukas"} of ${list.length}`} />}
      </div>
      {t ? (
        <>
          <SectionLabel>Hazard levels</SectionLabel>
          <ul className="fit-list">{(["rain", "surge", "flood", "slr", "landslide"] as const).map((h) => <li key={h}><span>{STUDIO_HAZARD_LABEL[h]}</span><RiskChip cls={HAZARD_CLS[t.hazard[h]]} /></li>)}</ul>
        </>
      ) : (
        <>
          <SectionLabel>Talukas</SectionLabel>
          <ol className="ranked">{ranked.map((x, i) => <li key={x.id} className="ranked-row is-link"><button type="button" className="ranked-btn" onClick={() => setSel(x.id)}><span className="ranked-n">{i + 1}</span><span className="ranked-name">{x.name}</span><span className="swatch" style={{ background: hex(mode, classOf(x, mode, scenario.hazard)) }} /><span className="ranked-val wide">{mode === "people" ? fmtPeople(x.people) : word(x)}</span></button></li>)}</ol>
        </>
      )}
      <SectionLabel>Towns</SectionLabel>
      <ul className="towns">{localTowns.map((f) => <li key={String(f.properties!.id)}><strong>{f.properties!.name}</strong> <span className="muted small">{fmtPeople(f.properties!.population_2011)} people</span><div className="small muted">{f.properties!.summary}</div></li>)}{!localTowns.length ? <li className="muted small">No large town here.</li> : null}</ul>
      {!t || t.id === PILOT ? <GreyNote title="Panjim in this scenario"><Updating on={updating} error={error} />{view?.run.result ? <>{fmtPeople(view.run.result.totals.people_affected.central)} people affected in the city. {scenarioLabel(scenario)}.</> : "Working it out."}</GreyNote> : <GreyNote>Levels come from the state climate plan, the state disaster plan and a landslide study. Panjim is the first place worked out street by street.</GreyNote>}
      <Link href="/risk/city" className="btn btn-primary btn-lg st-cta">Open Panjim →</Link>
    </>
  );
  return (
    <Layout view="risk" scale="state" rail={rail} card={card}>
      <StudioMap bounds={bounds} padding={LEGEND_ROOM} onLoad={setMap} onUnload={() => setMap(null)} onClick={onClick}>
        <Legend title={mode === "people" || mode === "coverage" ? MODE_LABEL[mode] : `${MODE_LABEL[mode]}: ${STUDIO_HAZARD_LABEL[scenario.hazard]}`}>
          {legend.map((c) => <Swatch key={c} color={hex(mode, c)} label={mode === "coverage" ? (c === 4 ? "Street by street" : "State level") : mode === "people" ? PEOPLE_WORD[c] : RISK_CLASS_LABEL[c]} />)}
          {on.tracks ? <><Swatch kind="line" color="#8b6fb0" label="Storm under 64 knots" /><Swatch kind="line" color="#b0308f" label="Cyclone, 64 knots and over" /><Swatch kind="line" color="#7a0f3d" label="Very severe, 96 knots and over" /></> : null}
          {on.beaches ? <div className="legend-inline"><span className="legend-row"><span className="beach beach-eroding">−</span> losing sand</span><span className="legend-row"><span className="beach beach-gaining">+</span> gaining</span><span className="legend-row"><span className="beach beach-stable">=</span> stable</span></div> : null}
          <div className="legend-credit">Boundaries: GADM 4.1</div>
        </Legend>
      </StudioMap>
    </Layout>
  );
}
