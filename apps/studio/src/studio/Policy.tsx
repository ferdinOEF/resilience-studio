/** Policy: six risks against six sets of rules. Each cell opens the finding, the clauses behind it, and the scenario it concerns. */
import { useState } from "react";
import { navigate } from "../router";
import { useFetch, useStudio } from "./data";
import { Layout } from "./Shell";
import { GreyNote, SectionLabel } from "./ui";
import { POLICY_LABEL } from "./Solutions";
import { STUDIO_HAZARD_LABEL, type ClauseMap, type PolicyClause, type PolicyState, type ScenarioChoice } from "./types";

const STATES: PolicyState[] = ["covered", "partial", "gap", "conflict"];
const MEANING: Record<PolicyState, string> = { covered: "A rule in force deals with this risk.", partial: "A rule exists, but its limits are out of date or too narrow.", gap: "No rule deals with this risk.", conflict: "A rule stands in the way of the best solution." };
const REVIEW: Record<string, string> = { draft: "Meta Mind draft", accepted: "Accepted by a reviewer", set_aside: "Set aside by a reviewer" };

/** the scenario that shows a risk */
export const riskScenario = (id: string, hazard: ScenarioChoice["hazard"]): Partial<ScenarioChoice> =>
  id === "khazan_bund_failure" ? { hazard: "surge", bundsFailed: true } : hazard === "slr" ? { hazard: "slr", year: 2100, pathway: "ssp585", bundsFailed: false } : { hazard, bundsFailed: false };

export function Clause({ c }: { c: PolicyClause }) {
  return (
    <div className="clause">
      <div className="clause-ref">{c.ref}</div>
      <div>{c.quote ? `“${c.text}”` : c.text}</div>
      {c.url ? <a className="small" href={c.url} target="_blank" rel="noreferrer">Read the source</a> : null}
    </div>
  );
}

function remembered(): { risk: string; instrument: string } | null {
  try { const v = sessionStorage.getItem("policy.cell"); sessionStorage.removeItem("policy.cell"); return v ? JSON.parse(v) : null; } catch { return null; }
}

export function Policy() {
  const { setScenario } = useStudio();
  const cm = useFetch<{ data: ClauseMap }>("/api/places/panjim/layers/policy_clause_map", false);
  const [sel, setSel] = useState(remembered);
  const [only, setOnly] = useState<PolicyState | null>(null);
  const data = cm.data?.data ?? null;
  const cell = (r: string, i: string) => data?.cells.find((c) => c.risk === r && c.instrument === i) ?? null;
  const count = (s: PolicyState) => data?.cells.filter((c) => c.state === s).length ?? 0;
  const first = data?.cells.find((c) => c.state === "conflict") ?? data?.cells[0] ?? null;
  const at = sel ?? (first ? { risk: first.risk, instrument: first.instrument } : null);
  const current = at ? cell(at.risk, at.instrument) : null;
  const risk = data?.risks.find((r) => r.id === at?.risk) ?? null;
  const instrument = data?.instruments.find((i) => i.id === at?.instrument) ?? null;
  const clauses = current ? current.clause_ids.flatMap((id) => data!.clauses.find((c) => c.id === id) ?? []) : [];

  const board = (
    <div className="policy">
      <div className="policy-head">
        <h1 className="page-title">Do the rules cover Panjim's risks?</h1>
        <div className="muted">{data?.note}</div>
      </div>
      <div className="stat-tiles policy-tiles four">
        {STATES.map((s) => (
          <button key={s} type="button" className={`stat stat-btn${only === s ? " is-selected" : ""}`} aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}>
            <span className={`chip chip-policy-${s}`}>{POLICY_LABEL[s]}</span><span className="stat-num">{count(s)}</span><span className="stat-sub">{MEANING[s]}</span>
          </button>
        ))}
      </div>
      {cm.error ? <div className="notice">{cm.error}</div> : null}
      {data ? (
        <div className="matrix-wrap">
          <table className="matrix">
            <thead><tr><th />{data.instruments.map((i) => <th key={i.id} title={i.title}>{i.short}</th>)}</tr></thead>
            <tbody>
              {data.risks.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.title}</th>
                  {data.instruments.map((i) => {
                    const c = cell(r.id, i.id);
                    const on = at?.risk === r.id && at.instrument === i.id;
                    return <td key={i.id}>{c ? <button type="button" className={`pm-cell pm-${c.state}${on ? " is-selected" : ""}${only && only !== c.state ? " is-dim" : ""}`} onClick={() => setSel({ risk: r.id, instrument: i.id })} aria-pressed={on} title={c.finding}>{POLICY_LABEL[c.state]}</button> : null}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );

  const go = () => { if (risk) setScenario(riskScenario(risk.id, risk.chain_hazard)); };
  const card = current && risk && instrument ? (
    <>
      <div className="card-head">
        <div className="chip-row"><span className={`chip chip-policy-${current.state}`}>{POLICY_LABEL[current.state]}</span><span className="chip chip-kind">{REVIEW[current.review ?? "draft"]}</span></div>
        <h1 className="card-title" style={{ marginTop: 8 }}>{current.finding}</h1>
        <div className="muted small">{risk.title}, against {instrument.title}</div>
      </div>
      <SectionLabel>What the rules say</SectionLabel>
      {clauses.length ? clauses.map((c) => <Clause key={c.id} c={c} />) : <GreyNote>{instrument.note ?? "No clause in this document deals with the risk."}</GreyNote>}
      {clauses.length && instrument.note ? <div className="muted small">{instrument.note}</div> : null}
      <SectionLabel>What that label means</SectionLabel>
      <GreyNote>{MEANING[current.state]} This is a reading for discussion, not legal advice.</GreyNote>
      <div className="st-actions">
        <button type="button" className="btn btn-primary" onClick={() => { go(); navigate("/scenarios"); }}>Open the scenario: {risk.id === "khazan_bund_failure" ? "bunds failed" : STUDIO_HAZARD_LABEL[risk.chain_hazard].toLowerCase()}</button>
        <button type="button" className="btn" onClick={() => { go(); navigate("/brief"); }}>Export a brief</button>
      </div>
    </>
  ) : <div className="muted">Loading the findings.</div>;

  return <Layout view="policy" scale={null} card={card} cardWidth={420}><div className="st-scroll">{board}</div></Layout>;
}
