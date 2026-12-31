/** The policy board's gaps and conflicts as items for the sign-off queue. They ship with the code, so ids and dates are fixed. */
import type { SignOffItem } from "@resilience/meta-mind";
import { getLayer } from "@resilience/places";

export interface PolicyCell { risk: string; instrument: string; state: string; finding: string; clause_ids: string[]; review?: "draft" | "accepted" | "set_aside" }
export interface PolicyMap { instruments: { id: string; short: string; title: string }[]; risks: { id: string; title: string }[]; cells: PolicyCell[]; [k: string]: unknown }

export const policyMap = (): PolicyMap => getLayer("panjim", "policy_clause_map")!.data as unknown as PolicyMap;
export const findingId = (risk: string, instrument: string) => `so_policy_${risk}_${instrument}`;

export function baselineFindings(): SignOffItem[] {
  const m = policyMap();
  const LABEL: Record<string, string> = { gap: "Gap", conflict: "Conflict" };
  return m.cells.filter((c) => LABEL[c.state]).map((c, k) => ({
    id: findingId(c.risk, c.instrument), kind: "policy_finding", title: `${LABEL[c.state]}: ${m.risks.find((r) => r.id === c.risk)!.title}, ${m.instruments.find((i) => i.id === c.instrument)!.short}`,
    reasoning: c.finding, payload: { risk: c.risk, instrument: c.instrument, state: c.state, clause_ids: c.clause_ids }, proposed_by: "Meta Mind", status: "pending",
    created_at: new Date(Date.UTC(2026, 11, 31, 6, 0, k)).toISOString(), decided_by: null, decided_at: null, decision_note: null
  }));
}

/** The board with what people decided in the sign-off queue. */
export function reviewedMap(items: SignOffItem[]): PolicyMap {
  const by = new Map(items.map((i) => [i.id, i]));
  const m = policyMap();
  return { ...m, cells: m.cells.map((c) => { const s = by.get(findingId(c.risk, c.instrument))?.status; return { ...c, review: s === "approved" ? "accepted" : s === "rejected" ? "set_aside" : "draft" }; }) };
}
