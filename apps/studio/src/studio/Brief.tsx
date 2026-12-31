/** A printable brief of the current scenario: what happens, who is affected, what the chosen solutions change, and what the rules say. */
import { useMemo } from "react";
import type { FeatureCollection, Position } from "geojson";
import { fmtCrore, fmtKm2, fmtPeople } from "../admin/numbers";
import { Link } from "../router";
import { CompareTable, compareRows } from "./Compare";
import { scenarioLabel, useFetch, useStudio, useView } from "./data";
import { labelPoint } from "./Map";
import { RISK_HEX, useCityGeometry } from "./cityLayers";
import { pickB, sideBody, sideDef } from "./sets";
import { FOOTER } from "./Shell";
import { POLICY_LABEL } from "./Solutions";
import { costText, RiskChip, Updating, yearsText } from "./ui";
import type { ClauseMap, LayerResponse, View } from "./types";

export function Brief() {
  const { scenario, solutionSet, catalogue, sides } = useStudio();
  const first = sideDef(sides.a, solutionSet, catalogue), second = sideDef(pickB(sides.b, solutionSet, scenario.hazard), solutionSet, catalogue);
  // A brief always starts from doing nothing, also when the reader had swapped the two sides
  const swap = second.label === "Do nothing more" && first.label !== second.label, A = swap ? second : first, B = swap ? first : second;
  const a = useView(catalogue ? sideBody(scenario, A) : null), b = useView(catalogue ? sideBody(scenario, B) : null);
  const clause = useFetch<{ data: ClauseMap }>("/api/places/panjim/layers/policy_clause_map").data?.data ?? null;
  const t = a.data?.run.result?.totals, slope = scenario.hazard === "landslide";
  const risk = clause?.risks.find((r) => (scenario.bundsFailed ? r.id === "khazan_bund_failure" : r.chain_hazard === scenario.hazard)) ?? null;
  const cells = clause?.cells.filter((c) => c.risk === risk?.id && c.review !== "set_aside") ?? [];
  const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="brief-page">
      <div className="brief-bar no-print">
        <Link href="/scenarios">← Back to scenarios</Link>
        <Updating on={a.updating || b.updating} error={a.error ?? b.error} />
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <article className="brief">
        <header>
          <div className="muted small">Resilience Studio · Panjim, Goa · {today}</div>
          <h1>{scenarioLabel(scenario)}</h1>
          {a.data && t ? (
            <p className="brief-lead">
              {t.people_affected.central >= 1 ? <>About <strong>{fmtPeople(t.people_affected.central)} people</strong> are {slope ? "at risk" : "affected"}, with a range of {fmtPeople(Math.min(t.people_affected.low, t.people_affected.high))} to {fmtPeople(Math.max(t.people_affected.low, t.people_affected.high))}. {slope ? "Ground likely to slip covers" : "Water covers"} {fmtKm2(t.flooded_km2.central)} km² and damage comes to {fmtCrore(t.damage_inr.central)}.</> : <>No homes are affected in the central estimate. In the worse case, {fmtPeople(Math.max(t.people_affected.low, t.people_affected.high))} people are.</>}
              {A.label !== "Do nothing more" ? ` This is with: ${A.label.toLowerCase()}.` : ""}
            </p>
          ) : <p>Working it out.</p>}
        </header>
        {a.data ? (
          <div className="brief-cols">
            <BriefMap view={a.data} />
            <table className="ab-table">
              <thead><tr><th>Neighbourhood</th><th>Risk</th><th className="num">People</th><th className="num">{slope ? "km² unstable" : "km² flooded"}</th></tr></thead>
              <tbody>{a.data.zones.map((z) => <tr key={z.id}><td>{z.name}</td><td><RiskChip cls={z.rank_class} /></td><td className="num">{fmtPeople(z.people_in_flood)}</td><td className="num">{fmtKm2(z.flooded_km2 + z.bunded_km2)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : null}
        {a.data && !slope ? <p>{a.data.centres.shelters_dry} of {a.data.centres.shelters_total} schools and halls that could serve as relief centres stay dry, with room for about {fmtPeople(a.data.centres.places_dry)} people.</p> : null}
        <h2>What would change: {B.label.toLowerCase()}</h2>
        <CompareTable rows={compareRows(a.data, b.data, slope)} />
        <p className="small muted">A is {A.label.toLowerCase()}. B is {B.label.toLowerCase()}.{b.data?.cost ? ` B costs ${costText(b.data.cost)} to build and takes ${yearsText(b.data.cost.years)}.` : ""}</p>
        {(b.data?.run.result?.notes ?? []).map((n) => <p key={n} className="small">{n}</p>)}
        <h2>What the rules say</h2>
        {cells.length ? <table className="ab-table"><tbody>{cells.map((c) => <tr key={c.instrument}><td>{clause!.instruments.find((i) => i.id === c.instrument)?.short}</td><td><span className={`chip chip-policy-${c.state}`}>{POLICY_LABEL[c.state]}</span></td><td>{c.finding}</td></tr>)}</tbody></table> : <p>The policy board has no row for this hazard yet.</p>}
        <h2>How to read this</h2>
        <p className="small">Results come from a chain of models: hazard, then exposure of people and buildings, then damage. The ranges cover uncertainty in water levels, rain and ground height. People come from Census 2011 and GHS-POP; damage curves from Huizinga and others, 2017; sea levels from IPCC AR6. The policy readings are drafts for discussion, not legal advice.</p>
        <footer className="small muted">{FOOTER} {window.location.origin}{a.data ? ` · Run ${a.data.run.id}` : ""}</footer>
      </article>
    </div>
  );
}

/** The map as drawing, so it prints without waiting for imagery. */
function BriefMap({ view }: { view: View }) {
  const g = useCityGeometry();
  const zones = useFetch<LayerResponse>("/api/places/panjim/layers/neighbourhoods").data?.data ?? null;
  const [w, s, e, n] = g.bounds;
  const W = 420, k = Math.cos((15.49 * Math.PI) / 180), H = Math.round((W * (n - s)) / ((e - w) * k));
  const path = useMemo(() => {
    const ring = (r: Position[]) => "M" + r.map(([x, y]) => `${(((x - w) / (e - w)) * W).toFixed(1)} ${(((n - y) / (n - s)) * H).toFixed(1)}`).join("L") + "Z";
    return (fc: FeatureCollection | null, keep: (p: Record<string, unknown>) => boolean = () => true) => (fc?.features ?? []).filter((f) => keep(f.properties ?? {})).map((f) => (f.geometry.type === "Polygon" ? f.geometry.coordinates.map(ring).join("") : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.flat().map(ring).join("") : "")).join("");
  }, [w, s, e, n, H]);
  return (
    <svg className="brief-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Map of the affected area by neighbourhood">
      <rect width={W} height={H} fill="#eef3f5" />
      {(zones?.features ?? []).map((f) => { const z = view.zones.find((x) => x.id === f.properties?.id); return <path key={String(f.properties?.id)} d={path({ type: "FeatureCollection", features: [f] })} fill={z ? RISK_HEX[z.rank_class] : "#fff"} fillOpacity={0.6} stroke="#fff" />; })}
      <path d={path(view.extent, (p) => p.band === 1)} fill="#4a8fb5" fillOpacity={0.7} />
      <path d={path(view.extent, (p) => p.band === 2)} fill="#2d6a8e" fillOpacity={0.85} />
      <path d={path(g.city)} fill="none" stroke="#0f6e76" strokeWidth={1.5} />
      {(zones?.features ?? []).map((f) => { const c = labelPoint(f); return c ? <text key={String(f.properties?.id)} x={((c[0] - w) / (e - w)) * W} y={((n - c[1]) / (n - s)) * H} fontSize={10} textAnchor="middle" stroke="#fff" strokeWidth={2.5} paintOrder="stroke" fill="#1a1d1f">{String(f.properties?.name)}</text> : null; })}
    </svg>
  );
}
