/** Risk at City and Neighbourhood scale: the shared scenario, every map layer, and the card for the city or one neighbourhood. */
import { useEffect, useMemo, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import { fmtCrore, fmtKm2, fmtPeople } from "../admin/numbers";
import { navigate } from "../router";
import { scenarioBody, scenarioLabel, useAnswer, useFetch, useStudio, useView } from "./data";
import { LEGEND_ROOM, bboxOf, labelPoint, padBounds, StudioMap, useGeoJson, useMarkers, type MarkerDef } from "./Map";
import { CRZ_COLOUR, CRZ_ORDER, rankClasses, RISK_HEX, useCityBase, useCityGeometry, useCrz, useCrzLayer, useExtentLayer, useZoneLayer, zonesWithClass } from "./cityLayers";
import { RiskCard, type ShowAs } from "./RiskCard";
import { ScenarioPicker } from "./ScenarioPicker";
import { Layout, ScaleControl } from "./Shell";
import { BoundValue, CheckRow, DASH, GreyNote, Legend, RiskChip, RunLink, SectionLabel, Segmented, StatTile, Swatch, Updating } from "./ui";
import { RISK_CLASS_LABEL, type LayerResponse } from "./types";

type GridName = "buildings" | "roads" | "people" | "vulnerability" | "slope";
interface GridResponse { title: string; note: string; classes: string[]; data: FeatureCollection }
const RAMP: Record<GridName, string[]> = {
  buildings: ["#cfc3dc", "#9d86b9", "#6a4c93"], roads: ["#b9b4ad", "#6b6259"], people: ["#d6e6df", "#9ccabb", "#4f9d87", "#1f6b57"],
  vulnerability: ["#efe3d0", "#dbb98c", "#a86a2c"], slope: ["#e8dcc8", "#c9a878", "#8c6239"]
};
const GRID_LABEL: Record<GridName, string> = { buildings: "Buildings", roads: "Roads", people: "People", vulnerability: "Social vulnerability", slope: "Steep ground" };
const GRIDS = Object.keys(GRID_LABEL) as GridName[];
type Key = "zones" | "extent" | "slr" | "sites" | "mangroves" | "khazans" | "crz" | GridName;

function useGrid(map: MLMap | null, name: GridName, on: boolean): GridResponse | null {
  const r = useFetch<GridResponse>(on ? `/api/places/panjim/grid/${name}` : null).data;
  const c = RAMP[name];
  useGeoJson(map, name, r?.data ?? null, [{ id: `${name}-fill`, type: "fill", paint: { "fill-color": ["match", ["get", "band"], ...c.flatMap((x, i) => [i + 1, x]), c[0]], "fill-opacity": 0.8 } }], on);
  return r;
}

export function RiskPlace({ scale }: { scale: "city" | "neighbourhood" }) {
  const { scenario, hood, setHood } = useStudio();
  const local = scale === "neighbourhood";
  const [map, setMap] = useState<MLMap | null>(null);
  const [showAs, setShowAs] = useState<ShowAs>("combined");
  const [on, setOn] = useState<Record<Key, boolean>>({ zones: true, extent: true, slr: false, sites: !local, mangroves: false, khazans: false, crz: false, buildings: false, roads: false, people: false, vulnerability: false, slope: false });
  const set = (k: Key) => (v: boolean) => setOn((l) => ({ ...l, [k]: v }));
  const slope = scenario.hazard === "landslide";

  const { data: view, updating, error } = useView(scenarioBody(scenario));
  const wantSlr = on.slr && !slope && scenario.year > 2025;
  const slr = useAnswer<{ km2: number; people: number; data: FeatureCollection }>("/api/runs/sea-level-difference", wantSlr ? scenarioBody(scenario) : null);

  const g = useCityGeometry();
  useCityBase(map, g);
  const crz = useCrz(on.crz);
  useCrzLayer(map, crz.data?.data ?? null, on.crz);
  const khazans = useFetch<LayerResponse>(on.khazans ? "/api/places/panjim/layers/khazan_polygons" : null);
  useGeoJson(map, "khazans", khazans.data?.data ?? null, [{ id: "khazans-fill", type: "fill", paint: { "fill-color": "#8aa83b", "fill-opacity": 0.45 } }, { id: "khazans-line", type: "line", paint: { "line-color": "#5f7a1f", "line-width": 1 } }], on.khazans);
  const mangroves = useFetch<LayerResponse>(on.mangroves ? "/api/places/panjim/layers/mangroves" : null);
  useGeoJson(map, "mangroves", mangroves.data?.data ?? null, [{ id: "mangroves-fill", type: "fill", paint: { "fill-color": ["match", ["get", "kind"], "wetland", "#5fb3a8", "#1f7a45"], "fill-opacity": 0.6 } }], on.mangroves);
  const grids = { buildings: useGrid(map, "buildings", on.buildings), roads: useGrid(map, "roads", on.roads), people: useGrid(map, "people", on.people), vulnerability: useGrid(map, "vulnerability", on.vulnerability), slope: useGrid(map, "slope", on.slope) };
  useExtentLayer(map, view?.extent ?? null, on.extent);
  useGeoJson(map, "slr", slr.data?.data ?? null, [{ id: "slr-fill", type: "fill", paint: { "fill-color": "#b0308f", "fill-opacity": 0.65 } }], wantSlr);

  const geom = useFetch<LayerResponse>("/api/places/panjim/layers/neighbourhoods").data?.data ?? null;
  const zones = useMemo(() => view?.zones ?? [], [view]);
  const cls = useMemo(() => {
    if (showAs === "combined") return new Map(zones.map((z) => [z.id, z.rank_class]));
    if (showAs === "H") return rankClasses(zones, (z) => z.flooded_cells);
    if (showAs === "E") return rankClasses(zones, (z) => z.people_total + z.buildings_total);
    return rankClasses(zones, (z) => z.svi_higher_share);
  }, [zones, showAs]);
  const zone = zones.find((z) => z.id === hood) ?? zones[0] ?? null;
  useEffect(() => { if (local && zone && zone.id !== hood) setHood(zone.id); }, [local, zone, hood, setHood]);
  const selected = hood ?? (local ? (zone?.id ?? null) : null);
  const zonesFc = useMemo(() => zonesWithClass(geom, cls, selected), [geom, cls, selected]);
  useZoneLayer(map, zonesFc, on.zones);
  const bounds = useMemo(() => {
    const f = local && selected ? geom?.features.find((x) => x.properties?.id === selected) : null;
    const b = f ? bboxOf(f) : null;
    return b ? padBounds(b, 0.45) : g.bounds;
  }, [local, selected, geom, g.bounds]);

  const markers = useMemo<MarkerDef[]>(() => {
    const out: MarkerDef[] = [];
    if (on.zones) for (const f of geom?.features ?? []) {
      const id = String(f.properties?.id), at = labelPoint(f as Feature);
      if (at) out.push({ id, lngLat: at, className: `map-label map-label-zone${id === selected ? " is-selected" : ""}`, text: String(f.properties?.name), onClick: () => setHood(id) });
    }
    if (on.sites) for (const s of view?.centres.sites ?? []) out.push({ id: s.id, lngLat: [s.lon, s.lat], className: `site site-${s.kind}${s.dry ? "" : " is-wet"}`, text: s.kind === "hospital" ? "+" : s.kind === "emergency" ? "!" : "", title: `${s.name}. ${s.kind === "shelter" ? "Could serve as a relief centre" : s.kind === "hospital" ? "Hospital" : "Emergency service"}${s.places ? `, room for about ${s.places}` : ""}. ${s.dry ? (slope ? "On stable ground" : "Stays dry") : slope ? "On a slope likely to slip" : `Water ${s.depth_m} m deep`}.` });
    return out;
  }, [geom, on.zones, on.sites, selected, view, slope, setHood]);
  useMarkers(map, markers);
  const onClick = (p: { lng: number; lat: number }) => {
    if (!map || !map.getLayer("zones-fill")) return;
    const hit = map.queryRenderedFeatures(map.project([p.lng, p.lat]), { layers: ["zones-fill"] })[0];
    if (hit?.properties?.id) setHood(String(hit.properties.id));
  };

  const t = view?.run.result?.totals ?? null;
  const c = view?.centres ?? null;
  const outside = (view?.run.result?.people_in_flood ?? 0) - zones.reduce((n, z) => n + z.people_in_flood, 0);
  const slrHint = scenario.year <= 2025 ? "Choose a later year to compare with today." : slr.error ?? (slr.updating && !slr.data ? "Working it out" : slr.data ? (slr.data.km2 > 0 ? `${fmtKm2(slr.data.km2)} km² more under water than today, ${fmtPeople(slr.data.people)} people` : `No new land floods by ${scenario.year}: today's bunds and walls still hold the higher sea back.`) : null);

  const rail = (
    <>
      <SectionLabel>Scale</SectionLabel>
      <ScaleControl scale={scale} />
      <ScenarioPicker />
      <SectionLabel>Results</SectionLabel>
      <div className="rail-rows">
        <CheckRow label="Risk by neighbourhood" checked={on.zones} onChange={set("zones")} />
        <CheckRow label={slope ? "Slopes likely to slip" : "Flood depth"} checked={on.extent} onChange={set("extent")} />
        {slope ? null : <CheckRow label="Added by sea-level rise" checked={on.slr} onChange={set("slr")} hint={slrHint} swatch="#b0308f" />}
        <CheckRow label="Relief centres, hospitals, emergency" checked={on.sites} onChange={set("sites")} hint={c ? `${c.shelters_dry} of ${c.shelters_total} possible relief centres ${slope ? "are on stable ground" : "stay dry"}` : null} />
      </div>
      {on.zones ? (
        <>
          <div className="field-label">Shade neighbourhoods by</div>
          <Segmented<ShowAs> ariaLabel="Shade neighbourhoods by" value={showAs} onChange={setShowAs} options={[{ value: "combined", label: "Risk" }, { value: "H", label: "Hazard" }, { value: "E", label: "People" }, { value: "V", label: "Vulnerable" }]} />
        </>
      ) : null}
      <SectionLabel>People and places</SectionLabel>
      <div className="rail-rows">
        {GRIDS.map((k) => <CheckRow key={k} label={GRID_LABEL[k]} checked={on[k]} onChange={set(k)} hint={grids[k]?.note} swatch={RAMP[k][RAMP[k].length - 1]} />)}
      </div>
      <SectionLabel>Nature and rules</SectionLabel>
      <div className="rail-rows">
        <CheckRow label="Mangroves and marsh" checked={on.mangroves} onChange={set("mangroves")} swatch="#1f7a45" hint="ESA WorldCover 2021" />
        <CheckRow label="Khazans" checked={on.khazans} onChange={set("khazans")} swatch="#8aa83b" hint="From the Goa coastal zone plan" />
        <CheckRow label="Coastal regulation zones" checked={on.crz} onChange={set("crz")} hint="From the Goa coastal zone plan" />
      </div>
    </>
  );

  const cityCard = (
    <>
      <div className="card-head">
        <SectionLabel>City</SectionLabel>
        <h1 className="card-title">Panjim</h1>
        <div className="muted small">{scenarioLabel(scenario)}</div>
        <Updating on={updating} error={error} />
      </div>
      <div className="stat-tiles">
        <StatTile label={slope ? "People at risk" : "People affected"} value={<BoundValue v={t?.people_affected} fmt={fmtPeople} />} sub={slope ? "on slopes likely to slip" : "over 15 cm of water"} />
        <StatTile label={slope ? "Area" : "Area flooded"} value={<BoundValue v={t?.flooded_km2} fmt={(n) => n.toFixed(2)} />} sub="km²" />
        <StatTile label="Damage" value={<BoundValue v={t?.damage_inr} fmt={fmtCrore} />} sub="buildings, roads, farms" />
      </div>
      <div className="stat-tiles two">
        <StatTile label="In any water" value={view?.run.result?.people_in_flood !== undefined ? fmtPeople(view.run.result.people_in_flood) : t ? fmtPeople(t.people_affected.central) : DASH} sub="people, any depth" />
        <StatTile label={slope ? "Centres safe" : "Centres dry"} value={c ? `${c.shelters_dry} of ${c.shelters_total}` : DASH} sub={c ? `room for about ${fmtPeople(c.places_dry)}` : undefined} />
      </div>
      <SectionLabel>Neighbourhoods, most people affected first</SectionLabel>
      <ol className="ranked">
        {zones.map((z) => (
          <li key={z.id} className={`ranked-row is-link${selected === z.id ? " is-selected" : ""}`}>
            <button type="button" className="ranked-btn" onClick={() => setHood(z.id)} aria-pressed={selected === z.id}>
              <span className="ranked-n">{z.rank}</span>
              <span className="ranked-name">{z.name}</span>
              <RiskChip cls={z.rank_class} />
              <span className="ranked-val">{fmtPeople(z.people_in_flood)}</span>
            </button>
          </li>
        ))}
      </ol>
      {view && outside > 20 ? <div className="muted small">{fmtPeople(outside)} more people {slope ? "at risk" : "in the water"} live outside these nine, mostly along the river and fields to the east.</div> : null}
      <GreyNote>
        {view ? <CityRead view={view} /> : "Working out the city."} <RunLink run={view?.run} />
      </GreyNote>
      <button type="button" className="btn btn-primary btn-lg st-cta" onClick={() => { if (!hood && zones[0]) setHood(zones[0].id); navigate("/risk/neighbourhood"); }}>
        Open {zones.find((z) => z.id === hood)?.name ?? zones[0]?.name ?? "neighbourhood"} →
      </button>
    </>
  );

  return (
    <Layout view="risk" scale={scale} rail={rail} card={local ? <RiskCard zone={zone} view={view} updating={updating} error={error} cls={zone ? (cls.get(zone.id) ?? zone.rank_class) : 1} showAs={showAs} /> : cityCard}>
      <StudioMap bounds={bounds} padding={LEGEND_ROOM} onLoad={setMap} onUnload={() => setMap(null)} onClick={onClick}>
        <Legend title={scenarioLabel(scenario)}>
          {on.zones ? <div className="legend-ramp"><span className="legend-ramp-label">{RISK_CLASS_LABEL[1]}</span>{([1, 2, 3, 4] as const).map((k) => <span key={k} className="swatch" style={{ background: RISK_HEX[k] }} />)}<span className="legend-ramp-label">{RISK_CLASS_LABEL[4]}</span></div> : null}
          {on.extent ? (slope ? <Swatch color="var(--flood-deep)" opacity={0.6} label="Likely to slip" /> : <><Swatch color="var(--flood-shallow)" opacity={0.5} label="Water under 0.5 m" /><Swatch color="var(--flood-deep)" opacity={0.6} label="Water 0.5 m and over" /><Swatch kind="dash" color="var(--ink)" label="Wet land behind bunds" /></>) : null}
          {on.sites ? <><div className="legend-row"><span className="site site-shelter" /> <span>Possible relief centre (red ring: affected)</span></div><div className="legend-row"><span className="site site-hospital">+</span> <span>Hospital</span></div><div className="legend-row"><span className="site site-emergency">!</span> <span>Fire or police station</span></div></> : null}
          {GRIDS.filter((k) => on[k] && grids[k]).map((k) => <div key={k}><div className="legend-sub">{GRID_LABEL[k]}</div>{grids[k]!.classes.map((l, i) => <Swatch key={l} color={RAMP[k][i]} label={l} />)}</div>)}
          {on.crz ? CRZ_ORDER.map((k) => <Swatch key={k} kind="line" color={CRZ_COLOUR[k]} label={crz.data?.classes[k] ?? k} />) : null}
          <Swatch kind="line" color="var(--teal)" label="Panaji town, Census 2001" />
          <div className="legend-credit">Ground height: DeltaDTM and Copernicus</div>
        </Legend>
      </StudioMap>
    </Layout>
  );
}

/** Two plain sentences built from the run's own numbers. */
function CityRead({ view }: { view: NonNullable<ReturnType<typeof useView>["data"]> }) {
  const { scenario } = useStudio();
  const top = view.zones.filter((z) => z.people_in_flood > 0).slice(0, 2);
  if (!top.length) return <>{scenario.hazard === "slr" ? `The higher sea alone floods no homes in ${scenario.year}, because today's bunds and walls still stand above it. It makes surges and heavy rain worse: try one of those for the same year.` : "No homes are affected in the central estimate. The range above shows how that changes if conditions are worse."}</>;
  return <>{top.map((z) => z.name).join(" and ")} {top.length > 1 ? "have" : "has"} the most people affected. {scenario.hazard === "rain" ? "High tide shuts the outfalls, so rain collects in the low streets." : scenario.hazard === "landslide" ? "Slope and soaked soil drive this, not the river." : "Water comes in along low banks and the creek mouths."}</>;
}
