/** The shared scenario, chosen once and carried across every view. Only the choices that change the chosen hazard are offered. */
import { PATHWAY_LABEL } from "../admin/numbers";
import { HAZARDS, PATHWAYS, RETURN_PERIODS, type Hazard, type Pathway, type ReturnPeriod } from "../admin/types";
import { uses, useStudio } from "./data";
import { Segmented, SectionLabel } from "./ui";
import { STUDIO_HAZARD_LABEL } from "./types";

const PATHWAY_HINT: Record<Pathway, string> = { ssp126: "low emissions", ssp245: "middle road", ssp585: "high emissions" };

export function ScenarioPicker({ title = "Scenario" }: { title?: string }) {
  const { scenario: s, setScenario } = useStudio();
  return (
    <div className="picker" data-testid="scenario-picker">
      <SectionLabel>{title}</SectionLabel>
      <label className="field-label" htmlFor="sp-hazard">Hazard</label>
      <select id="sp-hazard" className="select" value={s.hazard} onChange={(e) => setScenario({ hazard: e.target.value as Hazard })}>
        {HAZARDS.map((h) => <option key={h} value={h}>{STUDIO_HAZARD_LABEL[h]}</option>)}
      </select>
      {uses.chance(s) ? (
        <>
          <div className="field-label">How rare</div>
          <Segmented ariaLabel="How rare" value={String(s.rp)} onChange={(v) => setScenario({ rp: Number(v) as ReturnPeriod })} options={RETURN_PERIODS.map((r) => ({ value: String(r), label: r === 1 ? "Yearly" : `1-in-${r}`, title: r === 1 ? "An event expected every year" : `An event with a 1 in ${r} chance each year` }))} />
        </>
      ) : null}
      {uses.year(s) ? (
        <>
          <label className="field-label" htmlFor="sp-year">Year <strong className="ink">{s.year}</strong></label>
          <input id="sp-year" type="range" min={2025} max={2100} step={5} value={s.year} onChange={(e) => setScenario({ year: Number(e.target.value) })} className="range" />
        </>
      ) : null}
      {uses.pathway(s) ? (
        <>
          <label className="field-label" htmlFor="sp-pathway">Climate pathway</label>
          <select id="sp-pathway" className="select" value={s.pathway} onChange={(e) => setScenario({ pathway: e.target.value as Pathway })}>
            {PATHWAYS.map((p) => <option key={p} value={p}>{PATHWAY_LABEL[p]} · {PATHWAY_HINT[p]}</option>)}
          </select>
        </>
      ) : null}
      {uses.bunds(s) ? (
        <>
          <div className="field-label">Khazan bunds</div>
          <Segmented ariaLabel="Khazan bunds" value={s.bundsFailed ? "failed" : "holding"} onChange={(v) => setScenario({ bundsFailed: v === "failed" })} options={[{ value: "holding", label: "Holding" }, { value: "failed", label: "Failed" }]} />
        </>
      ) : null}
      {uses.mala(s) ? (
        <>
          <label className="field-label" htmlFor="sp-mala">Mala pumping station</label>
          <select id="sp-mala" className="select" value={s.mala} onChange={(e) => setScenario({ mala: e.target.value as typeof s.mala })}>
            <option value="working">Working</option>
            <option value="stopped">Stopped</option>
            <option value="before_2023">Before it opened in July 2023</option>
          </select>
        </>
      ) : null}
    </div>
  );
}
