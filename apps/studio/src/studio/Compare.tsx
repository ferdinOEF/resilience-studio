/** The A and B numbers side by side, used by Scenarios, Solutions and the brief. */
import { fmtCrore, fmtKm2, fmtPeople } from "../admin/numbers";
import type { Bounds } from "../admin/types";
import { DASH } from "./ui";
import type { View } from "./types";

export interface CompareRow { key: string; label: string; a: number | null; b: number | null; ra: Bounds | null; rb: Bounds | null; fmt: (n: number) => string; moreIsBetter?: boolean }
export function compareRows(a: View | null, b: View | null, slope: boolean): CompareRow[] {
  const ta = a?.run.result?.totals, tb = b?.run.result?.totals;
  const bounded = (key: string, label: string, pick: (t: NonNullable<typeof ta>) => Bounds, fmt: (n: number) => string): CompareRow => {
    const ra = ta ? pick(ta) : null, rb = tb ? pick(tb) : null;
    return { key, label, a: ra?.central ?? null, b: rb?.central ?? null, ra, rb, fmt };
  };
  const plain = (key: string, label: string, f: (v: View) => number | undefined, fmt: (n: number) => string, moreIsBetter = false): CompareRow => ({ key, label, a: a ? (f(a) ?? null) : null, b: b ? (f(b) ?? null) : null, ra: null, rb: null, fmt, moreIsBetter });
  return [
    bounded("people", slope ? "People at risk" : "People affected", (t) => t.people_affected, fmtPeople),
    plain("any", slope ? "People on unstable slopes" : "People in any water", (v) => v.run.result?.people_in_flood, fmtPeople),
    bounded("area", slope ? "Area likely to slip (km²)" : "Area flooded (km²)", (t) => t.flooded_km2, fmtKm2),
    bounded("buildings", "Buildings affected", (t) => t.buildings_wet, fmtPeople),
    bounded("damage", "Damage", (t) => t.damage_inr, fmtCrore),
    { key: "ead", label: "Average damage a year", a: a?.run.result?.annual?.ead_inr.central ?? null, b: b?.run.result?.annual?.ead_inr.central ?? null, ra: a?.run.result?.annual?.ead_inr ?? null, rb: b?.run.result?.annual?.ead_inr ?? null, fmt: fmtCrore },
    plain("dry", slope ? "Relief centres on stable ground" : "Relief centres that stay dry", (v) => v.centres.shelters_dry, String, true)
  ];
}
export const delta = (r: CompareRow) => (r.a === null || r.b === null ? null : r.b - r.a);
/** -83% style, or null when there is nothing to compare with */
export const percent = (r: CompareRow) => (r.a && r.b !== null ? Math.round(((r.b - r.a) / r.a) * 100) : null);
export function deltaClass(r: CompareRow) {
  const d = delta(r);
  if (!d || (r.fmt(r.a!) === r.fmt(r.b!))) return "";
  return d < 0 === !r.moreIsBetter ? " delta-good" : " delta-bad";
}
export function deltaText(r: CompareRow) {
  const d = delta(r);
  if (d === null) return DASH;
  if (r.fmt(r.a!) === r.fmt(r.b!)) return "same";
  const p = percent(r);
  return `${d < 0 ? "−" : "+"}${r.fmt(Math.abs(d))}${p !== null && !r.moreIsBetter ? ` (${p < 0 ? "−" : "+"}${Math.abs(p)}%)` : ""}`;
}

export function CompareTable({ rows }: { rows: CompareRow[] }) {
  const range = (b: Bounds | null, f: (n: number) => string) => (b ? `${f(Math.min(b.low, b.high))} to ${f(Math.max(b.low, b.high))}` : undefined);
  return (
    <table className="ab-table">
      <thead><tr><th /><th className="num">A</th><th className="num">B</th><th className="num">Change</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td>{r.label}</td>
            <td className="num" title={range(r.ra, r.fmt)}>{r.a === null ? DASH : r.fmt(r.a)}</td>
            <td className="num" title={range(r.rb, r.fmt)}>{r.b === null ? DASH : r.fmt(r.b)}</td>
            <td className={`num ab-change${deltaClass(r)}`}>{deltaText(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Habitat gained or lost between two answers, in hectares; empty when nothing changes. */
export function habitat(a: View | null, b: View | null): { label: string; ha: number }[] {
  const ea = a?.run.result?.ecology, eb = b?.run.result?.ecology;
  if (!ea || !eb) return [];
  const rows: [string, number][] = [
    ["Mangroves", eb.mangrove_ha - ea.mangrove_ha], ["Wetland", eb.wetland_gained_ha - ea.wetland_gained_ha],
    ["Khazans repaired", eb.khazan_restored_ha - ea.khazan_restored_ha], ["Creek habitat", eb.creek_habitat_ha - ea.creek_habitat_ha],
    ["Mangroves with no room to move inland", eb.mangrove_squeezed_ha - ea.mangrove_squeezed_ha]
  ];
  return rows.map(([label, ha]) => ({ label, ha: Math.round(ha * 10) / 10 })).filter((r) => r.ha !== 0);
}
