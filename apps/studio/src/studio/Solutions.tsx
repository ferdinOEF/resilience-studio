/** Solutions: ready-made packages and the catalogue on the left, placing on the map, and what the set changes, costs and touches on the right. */
import { useMemo, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { api, errorMessage } from "../api";
import { fmtNum } from "../admin/format";
import type { Hazard } from "../admin/types";
import { navigate } from "../router";
import { compareRows, deltaClass, deltaText, habitat, percent } from "./Compare";
import { scenarioBody, scenarioLabel, useFetch, useStudio, useView } from "./data";
import { LEGEND_ROOM, StudioMap, useGeoJson, useMarkers, type MarkerDef } from "./Map";
import { useCityBase, useCityGeometry, useExtentLayer } from "./cityLayers";
import { FOOTPRINT_LAYERS, footprints } from "./Scenarios";
import { ScenarioPicker } from "./ScenarioPicker";
import { nameSet, packageSet, shortName, solName } from "./sets";
import { Layout } from "./Shell";
import { costText, GreyNote, Legend, RunLink, SectionLabel, Segmented, Swatch, Updating, yearsText } from "./ui";
import { DO_NOTHING, STUDIO_HAZARD_LABEL, type ClauseMap, type InstanceParam, type Placement, type SitingResult, type Solution, type SolutionCategory } from "./types";

const CATEGORY_LABEL: Record<SolutionCategory, string> = { nbs: "Nature-based", hybrid: "Nature and engineering", engineered: "Engineered" };
const ORDER: SolutionCategory[] = ["nbs", "hybrid", "engineered"];
export const POLICY_LABEL = { covered: "Covered", partial: "Partly covered", gap: "Gap", conflict: "Conflict" } as const;
const FLAG_TEXT: Record<string, string> = {
  scour: "A hard wall on a sandy beach can wash the sand away in front of it.",
  squeeze: "A wall behind mangroves stops them moving inland as the sea rises.",
  overtopped: "Water goes over the top in this event, so it does not protect here.",
  removed: "Waves wash it away in this event, so it does not protect here.",
  breached: "More water arrives than it can hold, so its storage is lost in this event.",
  not_allowed: "It cannot work on this shore, so it was left out."
};
const cleanLabel = (s: string) => s.replace(/ \(starting value\)/i, "").replace(/ \(cross-shore\)/, "").replace(/Stand maturity \/ density|Maturity \/ cover/, "How grown it is").replace(/ above stillwater/, "").replace(/Share of the segment's frontage covered/, "Share of the shore covered");
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
const helpsText = (hs: Hazard[]) => list(hs.map((h) => STUDIO_HAZARD_LABEL[h].toLowerCase()));
/** shores with the most room for a solution; the rest start at the first shore they suit */
const SUGGESTED: Record<string, string> = { tidal_wetland_polder: "st_inez_ribandar", seawall: "panjim_riverfront" };
const WHERE: Record<Solution["scale"], string> = { frontage: "Click near a highlighted shore", catchment: "Click inside a highlighted creek catchment", creek_mouth: "Click near the mouth of Ourem or St Inez creek", khazan: "Click near the khazan fields", wetland: "Click near low, open land" };

export function Solutions() {
  const { scenario, setScenario, solutionSet, setSolutionSet, setSides, catalogue } = useStudio();
  const [map, setMap] = useState<MLMap | null>(null);
  const [filter, setFilter] = useState<"all" | SolutionCategory>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [say, setSay] = useState<{ ok: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [undo, setUndo] = useState<typeof solutionSet | null>(null);
  const clause = useFetch<{ data: ClauseMap }>("/api/places/panjim/layers/policy_clause_map").data?.data ?? null;
  const siting = useFetch<{ frontages: FeatureCollection; catchments: FeatureCollection }>("/api/places/panjim/siting").data;
  const g = useCityGeometry();
  useCityBase(map, g);

  const a = useView(scenarioBody(scenario));
  const b = useView(scenarioBody(scenario, solutionSet));
  const placed = solutionSet.placements;
  useExtentLayer(map, b.data?.extent ?? null, true);
  useGeoJson(map, "footprints", useMemo(() => footprints(b.data), [b.data]), FOOTPRINT_LAYERS());

  const sols = catalogue?.solutions ?? [];
  const sol = sols.find((s) => s.id === selected) ?? null;
  const valid = useMemo<FeatureCollection | null>(() => {
    if (!sol || !siting) return null;
    if (sol.scale === "frontage") return { type: "FeatureCollection", features: siting.frontages.features.filter((f) => sol.allowed_segments.includes(String(f.properties?.id))) };
    if (sol.scale === "khazan" || sol.scale === "wetland") return null;
    return { type: "FeatureCollection", features: siting.catchments.features.filter((f) => sol.scale !== "creek_mouth" || [1, 3].includes(Number(f.properties?.id))) };
  }, [sol, siting]);
  useGeoJson(map, "frontages", valid, [{ id: "frontages-fill", type: "fill", paint: { "fill-color": "#f2c14e", "fill-opacity": 0.28 } }, { id: "frontages-line", type: "line", paint: { "line-color": "#b98200", "line-width": 1.5 } }]);
  const khazans = useFetch<{ data: FeatureCollection }>(sol?.scale === "khazan" ? "/api/places/panjim/layers/khazan_polygons" : null).data?.data ?? null;
  useGeoJson(map, "khazans", khazans, [{ id: "khazans-fill", type: "fill", paint: { "fill-color": "#f2c14e", "fill-opacity": 0.45 } }]);

  const markers = useMemo<MarkerDef[]>(() => placed.map((p, i) => ({ id: p.id, lngLat: [p.lon, p.lat], className: `placement-dot placement-n${openId === p.id ? " is-open" : ""}`, text: String(i + 1), title: solName(sols, p.solutionId), onClick: () => setOpenId(p.id) })), [placed, sols, openId]);
  useMarkers(map, markers);

  const update = (placements: Placement[]) => setSolutionSet(placements.length ? { id: "mine", label: nameSet(placements, sols), placements } : DO_NOTHING);
  const placement = (s: Solution, r: SitingResult, k: number): Placement => {
    const params: Record<string, number> = {};
    for (const p of s.instance_params) if (p.value !== null) params[p.key] = p.value;
    for (const l of r.limits) if (params[l.key] !== undefined) params[l.key] = Math.min(params[l.key], l.max);
    if (params.catchment !== undefined && r.catchment !== null) params.catchment = r.catchment;
    return { id: `p-${Date.now().toString(36)}${k}`, solutionId: s.id, segmentId: r.segmentId!, params, lon: r.point![0], lat: r.point![1] };
  };
  const add = async (s: Solution, ask: () => Promise<SitingResult[]>) => {
    try {
      const rs = await ask();
      const ok = rs.filter((r) => r.ok && r.point && r.segmentId);
      if (!ok.length) return setSay({ ok: false, text: rs[0]?.message ?? "It cannot go there." });
      if (placed.length + ok.length > 60) return setSay({ ok: false, text: "The map holds up to 60 solutions. Remove one first." });
      const fresh = ok.map((r, k) => placement(s, r, k));
      update([...placed, ...fresh]);
      setOpenId(fresh[fresh.length - 1].id);
      setSay({ ok: true, text: `${shortName(s.name)} added. ${ok.map((r) => r.message).join(" ")}` });
    } catch (e) { setSay({ ok: false, text: errorMessage(e) }); }
  };
  const site = (s: Solution, lon: number, lat: number) => api<SitingResult>("/api/solutions/site", { method: "POST", json: { solution_id: s.id, lon, lat } });
  const spot = (s: Solution, q = "") => api<SitingResult>(`/api/solutions/${s.id}/spot${q}`);
  const onClick = (p: { lng: number; lat: number }) => {
    if (!sol) return setSay({ ok: false, text: "Choose a solution in the list first, then click the map." });
    void add(sol, async () => [await site(sol, p.lng, p.lat)]);
  };
  const setParam = (id: string, key: string, v: number) => update(placed.map((p) => (p.id === id ? { ...p, params: { ...p.params, [key]: v } } : p)));

  const shown = [...sols].filter((s) => filter === "all" || s.category === filter).sort((x, y) => ORDER.indexOf(x.category) - ORDER.indexOf(y.category));
  const usedPackage = catalogue?.packages.find((p) => p.placements.length === placed.length && p.name === solutionSet.label)?.id;

  const rail = (
    <>
      <ScenarioPicker />
      <SectionLabel>Ready-made packages</SectionLabel>
      <div className="pkg-list">
        {(catalogue?.packages ?? []).map((p) => (
          <button key={p.id} type="button" className={`pkg${usedPackage === p.id ? " is-selected" : ""}`} aria-pressed={usedPackage === p.id} onClick={() => { if (placed.length && !usedPackage) setUndo(solutionSet); setSolutionSet(packageSet(p)); setSelected(null); setOpenId(null); setSay({ ok: true, text: `${p.name}: added to the map. Change or remove any part of it on the right.` }); }}>
            <span className="sol-name">{p.name}</span>
            <span className="muted small">{p.summary}</span>
            <span className={`small ${p.helps.includes(scenario.hazard) ? "ok-ink" : "muted"}`}>{p.helps.includes(scenario.hazard) ? "Acts on this hazard" : `Acts on ${helpsText(p.helps)}`}</span>
          </button>
        ))}
      </div>
      {undo ? <button type="button" className="link-btn small" onClick={() => { setSolutionSet(undo); setUndo(null); }}>Bring back my own solutions</button> : null}
      <SectionLabel>Or build your own</SectionLabel>
      <div className="chip-row">
        {(["all", ...ORDER] as const).map((f) => <button key={f} type="button" className={`chip-filter${filter === f ? " is-active" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === "all" ? "All" : CATEGORY_LABEL[f]}</button>)}
      </div>
      <div className="sol-list">
        {shown.map((s) => (
          <SolutionCard key={s.id} s={s} hazard={scenario.hazard} selected={s.id === selected} onSelect={() => { setSelected(s.id === selected ? null : s.id); setSay(null); }}
            onAdd={() => void add(s, async () => [await spot(s, SUGGESTED[s.id] ? `?segment=${SUGGESTED[s.id]}` : "")])}
            onBoth={s.id === "mangrove" ? () => void add(s, () => Promise.all(["panjim_riverfront", "st_inez_ribandar"].map((x) => spot(s, `?segment=${x}`)))) : undefined} />
        ))}
      </div>
    </>
  );

  const slope = scenario.hazard === "landslide";
  const rows = compareRows(a.data, b.data, slope).filter((r) => ["people", "area", "damage", "ead"].includes(r.key));
  const hab = habitat(a.data, b.data);
  const inSet = sols.filter((s) => placed.some((p) => p.solutionId === s.id));
  const acts = inSet.some((s) => s.helps.includes(scenario.hazard));
  const flags = [...new Set((b.data?.run.result?.per_segment ?? []).flatMap((s) => s.flags))].map((f) => FLAG_TEXT[f]).filter(Boolean);
  const cost = b.data?.cost ?? null;
  const saved = a.data && b.data ? (a.data.run.result?.totals.people_affected.central ?? 0) - (b.data.run.result?.totals.people_affected.central ?? 0) : 0;
  const notes = b.data?.run.result?.notes ?? [];

  const card = (
    <>
      <div className="card-head">
        <SectionLabel>On the map · {placed.length}</SectionLabel>
        <h1 className="card-title">{placed.length ? solutionSet.label : "Nothing added yet"}</h1>
        <div className="muted small">{scenarioLabel(scenario)}</div>
        <Updating on={a.updating || b.updating} error={a.error ?? b.error} />
      </div>
      {placed.length ? (
        <>
          <ul className="placed-list">
            {placed.map((p, i) => {
              const s = sols.find((x) => x.id === p.solutionId);
              return s ? <PlacedRow key={p.id} n={i + 1} p={p} s={s} open={openId === p.id} toggle={() => setOpenId(openId === p.id ? null : p.id)} room={catalogue!.room} segment={catalogue!.segments.find((x) => x.id === p.segmentId)?.name ?? ""} catchment={catalogue!.catchments[p.params.catchment]} cost={b.data?.placements.find((x) => x.id === p.id)?.cost ?? null} onParam={(k, v) => setParam(p.id, k, v)} onRemove={() => update(placed.filter((x) => x.id !== p.id))} /> : null;
            })}
          </ul>
          <button type="button" className="link-btn small" onClick={() => { setUndo(solutionSet); setSolutionSet(DO_NOTHING); setSay(null); }}>Clear all</button>
        </>
      ) : <GreyNote>Pick a package, or choose a solution on the left and click the map. The numbers here update straight away.</GreyNote>}
      {placed.length ? (
        <>
          <SectionLabel>What changes</SectionLabel>
          {!acts ? <GreyNote>{slope ? "None of these solutions act on landslides, so nothing changes." : <>These act on {helpsText([...new Set(inSet.flatMap((s) => s.helps))])}, not on {STUDIO_HAZARD_LABEL[scenario.hazard].toLowerCase()}. </>}{!slope && inSet[0] ? <button type="button" className="link-btn" onClick={() => setScenario({ hazard: inSet[0].helps[0] })}>See {STUDIO_HAZARD_LABEL[inSet[0].helps[0]].toLowerCase()}</button> : null}</GreyNote> : null}
          <div className="change-bars">
            {rows.map((r) => {
              const pct = percent(r);
              return <div key={r.key} className="change-row"><div className="change-head"><span>{r.label}</span><span className={`num${deltaClass(r)}`}>{deltaText(r)}</span></div><div className="progress"><div className="progress-bar" style={{ width: `${Math.min(100, Math.abs(pct ?? 0))}%`, background: (pct ?? 0) <= 0 ? "var(--green)" : "var(--risk-4)" }} /></div></div>;
            })}
          </div>
          {notes.length ? <ul className="note-list small">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
          <SectionLabel>Cost and time</SectionLabel>
          <ul className="fit-list">
            <li><span>Cost to build</span><span className="num">{costText(cost)}</span></li>
            <li><span>Time to build</span><span className="num">{yearsText(cost?.years)}</span></li>
            {cost && saved >= 1 ? <li><span>For each person no longer affected</span><span className="num">{costText({ low: cost.low / saved, high: cost.high / saved })}</span></li> : null}
          </ul>
          {hab.length ? <><SectionLabel>Nature</SectionLabel><ul className="fit-list">{hab.map((h) => <li key={h.label}><span>{h.label}</span><span className="num">{h.ha > 0 ? "+" : "−"}{Math.abs(h.ha)} ha</span></li>)}</ul></> : null}
          <SectionLabel>Good to know</SectionLabel>
          <ul className="note-list small">{flags.map((f) => <li key={f} className="hint-warn">{f}</li>)}{inSet.map((s) => s.cost ? <li key={s.id}><strong>{shortName(s.name)}.</strong> {s.cost.benefits} {s.cost.side_effects}</li> : null)}</ul>
          <SectionLabel>Policy fit</SectionLabel>
          <ul className="fit-list fit-policy">
            {inSet.map((s) => { const f = clause?.solution_fit[s.id]; return f ? <li key={s.id}><button type="button" className="fit-btn" onClick={() => { try { sessionStorage.setItem("policy.cell", JSON.stringify({ risk: f.risk, instrument: f.instrument })); } catch { /* private mode */ } navigate("/policy"); }}><span className="fit-head"><strong>{shortName(s.name)}</strong><span className={`chip chip-policy-${f.state}`}>{POLICY_LABEL[f.state]}</span></span><span className="muted small">{f.text}</span></button></li> : null; })}
          </ul>
        </>
      ) : null}
      <RunLink run={b.data?.run} />
      <button type="button" className="btn btn-primary btn-lg st-cta" onClick={() => { setSides({ a: "none", b: placed.length ? "mine" : null }); navigate("/scenarios"); }}>Compare on the map →</button>
    </>
  );

  return (
    <Layout view="solutions" scale={null} rail={rail} railWidth={330} card={card} cardWidth={380}>
      <StudioMap bounds={g.bounds} padding={LEGEND_ROOM} onLoad={setMap} onUnload={() => setMap(null)} onClick={onClick}>
        <div className={`map-note map-note-top${say && !say.ok ? " is-warn" : ""}`} role="status">{say?.text ?? (sol ? `${WHERE[sol.scale]} to add ${shortName(sol.name).toLowerCase()}.` : "Choose a solution, then click the map to add it.")}</div>
        <Legend title="With these solutions">
          {slope ? <Swatch color="var(--flood-deep)" opacity={0.6} label="Likely to slip" /> : <><Swatch color="var(--flood-shallow)" opacity={0.5} label="Water under 0.5 m" /><Swatch color="var(--flood-deep)" opacity={0.6} label="Water 0.5 m and over" /></>}
          <Swatch color="#1f7a45" opacity={0.5} label="Land the solutions cover" />
          {sol ? <Swatch color="#f2c14e" opacity={0.5} label={`Where ${shortName(sol.name).toLowerCase()} can go`} /> : null}
          <Swatch kind="line" color="var(--teal)" label="Panaji town, Census 2001" />
        </Legend>
      </StudioMap>
    </Layout>
  );
}

const GROWN = [{ value: "0.1", label: "New" }, { value: "0.5", label: "5 years" }, { value: "1", label: "Mature" }];
function PlacedRow({ n, p, s, open, toggle, room, segment, catchment, cost, onParam, onRemove }: { n: number; p: Placement; s: Solution; open: boolean; toggle: () => void; room: { mangrove_m: Record<string, number>; khazan_ha: Record<string, number>; wetland_ha: number[] }; segment: string; catchment?: string; cost: { low: number; high: number } | null; onParam: (k: string, v: number) => void; onRemove: () => void }) {
  const limit = (d: InstanceParam): number => (d.key === "areaHa" ? Math.max(1, s.scale === "khazan" ? (room.khazan_ha[p.segmentId] ?? 1) : (room.wetland_ha[p.params.catchment] ?? 1)) : (d.high ?? 1));
  const belt = room.mangrove_m[p.segmentId] ?? 0;
  const show = s.instance_params.filter((d) => d.key !== "catchment");
  return (
    <li className={`placed${open ? " is-open" : ""}`}>
      <div className="placed-head">
        <button type="button" className="placed-btn" onClick={toggle} aria-expanded={open}>
          <span className="placed-n">{n}</span>
          <span><strong>{shortName(s.name)}</strong><span className="muted small block">{catchment ? `${catchment} catchment` : segment}</span></span>
        </button>
        <button type="button" className="link-btn small" onClick={onRemove} aria-label={`Remove ${shortName(s.name)} ${n}`}>Remove</button>
      </div>
      {open ? (
        <div className="placed-body">
          {show.map((d) => {
            const v = p.params[d.key] ?? d.value ?? 0;
            if (d.key === "maturity") return <div key={d.key}><div className="field-label">{cleanLabel(d.label)}</div><Segmented ariaLabel={cleanLabel(d.label)} value={String(v <= 0.25 ? 0.1 : v <= 0.75 ? 0.5 : 1)} onChange={(x) => onParam(d.key, Number(x))} options={GROWN} /></div>;
            const pct = d.unit === "fraction", max = limit(d);
            return (
              <label key={d.key} className="param-slide">
                <span className="param-head"><span>{cleanLabel(d.label)}</span><strong className="ink">{pct ? `${Math.round(v * 100)}%` : `${fmtNum(v)} ${d.unit.replace(/ \(EGM2008\)/, "").replace("above MSL", "above sea level")}`}</strong></span>
                <input type="range" className="range" min={d.low ?? 0} max={max} step={d.step ?? 1} value={Math.min(v, max)} onChange={(e) => onParam(d.key, Number(e.target.value))} />
                {d.key === "areaHa" ? <span className="muted small">{max} ha of suitable land here</span> : null}
                {d.key === "widthM" && s.id === "mangrove" ? <span className={`small ${v > belt ? "hint-warn" : "muted"}`}>{v > belt ? `Wider than the ${belt} m of low, unbuilt land here: the rest would grow on the mudflats in front` : `Room for about ${belt} m on low, unbuilt land`}</span> : null}
              </label>
            );
          })}
          {!show.length ? <div className="muted small">One standard size.</div> : null}
          {cost ? <div className="small muted">Costs {costText(cost)}</div> : null}
        </div>
      ) : null}
    </li>
  );
}

function SolutionCard({ s, hazard, selected, onSelect, onAdd, onBoth }: { s: Solution; hazard: Hazard; selected: boolean; onSelect: () => void; onAdd: () => void; onBoth?: () => void }) {
  const ref = s.ipcc_ar6_reference;
  return (
    <div className={`sol-card${selected ? " is-selected" : ""}`}>
      <button type="button" className="sol-card-btn" onClick={onSelect} aria-pressed={selected}>
        <div className="sol-card-head"><span className="sol-name">{shortName(s.name)}</span><span className={`chip chip-cat-${s.category}`}>{s.category === "hybrid" ? "Both" : CATEGORY_LABEL[s.category]}</span></div>
        <div className={`small ${s.helps.includes(hazard) ? "ok-ink" : "muted"}`}>{s.helps.includes(hazard) ? "Acts on this hazard" : `Acts on ${helpsText(s.helps)}`}</div>
      </button>
      {selected ? (
        <div className="sol-detail">
          <div className="small">{s.summary}</div>
          {s.cost ? <div className="small"><strong>{costText(s.cost)}</strong> for each {s.cost.unit}, {yearsText(s.cost.years)}{s.cost.url ? <>. <a href={s.cost.url} target="_blank" rel="noreferrer">Source</a></> : null}</div> : null}
          <div className="btn-row">
            <button type="button" className="btn btn-sm btn-primary" onClick={onAdd}>Add at a suggested spot</button>
            {onBoth ? <button type="button" className="btn btn-sm" onClick={onBoth}>Add on both banks</button> : null}
          </div>
          {onBoth ? <div className="muted small">The river floods both sides, so mangroves on both banks do far more than one side alone.</div> : null}
          <details className="small sol-evidence"><summary className="muted">Evidence</summary><div className="muted">{s.evidence}{ref ? <div>IPCC AR6, {ref.row}: effectiveness {ref.effectiveness}, feasibility {ref.general}.</div> : null}</div></details>
        </div>
      ) : null}
    </div>
  );
}
