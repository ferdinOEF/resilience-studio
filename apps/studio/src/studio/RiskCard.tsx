/** The neighbourhood card: rating tile, what drives it, key figures, and where people can go. */
import { fmtKm2, fmtMetres, fmtPeople } from "../admin/numbers";
import { RISK_HEX } from "./cityLayers";
import { scenarioLabel, useStudio } from "./data";
import { RunLink, SectionLabel, Updating } from "./ui";
import { RISK_CLASS_LABEL, type View, type ZoneStats } from "./types";

export type ShowAs = "combined" | "H" | "E" | "V";
const share = (n: number) => `${Math.round(n * 100)}%`;

export function RiskCard({ zone, view, updating, error, cls, showAs }: { zone: ZoneStats | null; view: View | null; updating: boolean; error: string | null; cls: 1 | 2 | 3 | 4; showAs: ShowAs }) {
  const { scenario, setScenario } = useStudio();
  if (!zone || !view) return <div className="rc"><SectionLabel>Neighbourhood</SectionLabel><Updating on={updating} error={error} /><div className="muted">Working out the neighbourhoods.</div></div>;
  const zones = view.zones;
  const slope = scenario.hazard === "landslide";
  const max = (f: (z: ZoneStats) => number) => Math.max(...zones.map(f), 1e-6);
  const factors = [
    { key: "H", label: "Hazard", w: zone.flooded_cells / max((z) => z.flooded_cells), why: zone.flooded_cells ? (slope ? `${fmtKm2(zone.flooded_km2)} km² of slope likely to slip` : `${fmtKm2(zone.flooded_km2 + zone.bunded_km2)} km² under water, ${fmtMetres(zone.depth_mean_m ?? 0)} m deep on average`) : slope ? "No slope here is likely to slip in this event" : "No water reaches this neighbourhood in this event" },
    { key: "E", label: "People and buildings", w: (zone.people_total + zone.buildings_total) / max((z) => z.people_total + z.buildings_total), why: `${fmtPeople(zone.people_total)} people live here, in ${fmtPeople(zone.buildings_total)} buildings` },
    { key: "V", label: "Social vulnerability", w: zone.svi_higher_share / max((z) => z.svi_higher_share), why: zone.svi_higher_share ? `${share(zone.svi_higher_share)} of the area has higher vulnerability` : "Lower or middle vulnerability across the area" }
  ];
  const near = view.centres.nearest[zone.id];
  const pumps = scenario.hazard === "rain" && zone.id === "mala" && scenario.mala === "working" && zone.people_in_flood < 50;
  return (
    <div className="rc">
      <div className="rc-head">
        <SectionLabel>Neighbourhood</SectionLabel>
        <h1 className="rc-name">{zone.name}</h1>
        <div className="muted small">{scenarioLabel(scenario)}</div>
        <Updating on={updating} error={error} />
      </div>
      <div className="rc-rating">
        <div className="rc-tile" style={{ background: RISK_HEX[cls], color: cls === 4 ? "#fff" : "var(--ink)" }}>{cls}</div>
        <div className="rc-rating-text">
          <div className="rc-rating-title">{RISK_CLASS_LABEL[cls]}{showAs === "combined" ? " risk" : showAs === "H" ? " hazard" : showAs === "E" ? " exposure" : " vulnerability"}</div>
          <div className="muted small">Compared with the other eight, and by how many people it affects. Number {zone.rank} of {zones.length} by people affected.</div>
        </div>
      </div>
      {pumps ? (
        <div className="grey-note">
          The Mala pumping station keeps this low ground dry.{" "}
          <button type="button" className="link-btn" onClick={() => setScenario({ mala: "stopped" })}>See it with the pumps stopped</button>
        </div>
      ) : null}
      <div className="rc-factors">
        {factors.map((f) => (
          <div key={f.key} className="rc-factor">
            <div className="rc-factor-head"><span>{f.label}</span></div>
            <div className="progress"><div className="progress-bar" style={{ width: `${Math.max(2, Math.round(f.w * 100))}%`, background: f.key === "H" ? "var(--flood-deep)" : f.key === "E" ? "var(--teal)" : "var(--risk-3)" }} /></div>
            <div className="muted small">{f.why}</div>
          </div>
        ))}
      </div>
      <SectionLabel>Key figures</SectionLabel>
      <dl className="rc-figures">
        <dt>{slope ? "People on these slopes" : "People in the flooded area"}</dt>
        <dd>{fmtPeople(zone.people_in_flood)} <span className="muted small">({share(zone.people_share)})</span></dd>
        <dt>{slope ? "Area likely to slip" : "Area flooded"}</dt>
        <dd>{fmtKm2(zone.flooded_km2 + zone.bunded_km2)} km²</dd>
        {slope ? null : (<><dt>Deepest water</dt><dd>{zone.depth_max_m ? `${fmtMetres(zone.depth_max_m)} m` : "dry"}</dd></>)}
        <dt>Buildings affected</dt>
        <dd>{fmtPeople(zone.buildings_in_flood)}</dd>
        <dt>Nearest dry relief centre</dt>
        <dd>{near ? <>{near.name} <span className="muted small">({near.km} km)</span></> : "none dry"}</dd>
      </dl>
      <div className="rc-foot">
        <div className="muted small">People: Census 2011 and GHS-POP. Damage curves: Huizinga and others, 2017.</div>
        <RunLink run={view.run} />
      </div>
    </div>
  );
}
