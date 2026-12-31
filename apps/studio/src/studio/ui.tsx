/** Small shared pieces of the studio views: segmented controls, layer rows, stat tiles, chips, legends. */
import { useState, type ReactNode } from "react";
import type { Bounds, RunSummary } from "../admin/types";
import { Link } from "../router";
import { RISK_CLASS_LABEL } from "./types";

export const DASH = "—";

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="adm-section-label st-label">{children}</div>;
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

export function Segmented<T extends string>({ options, value, onChange, ariaLabel }: { options: SegOption<T>[]; value: T; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" className={`seg-btn${o.value === value ? " is-active" : ""}`} disabled={o.disabled} title={o.title} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CheckRow({ label, checked, onChange, hint, swatch }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string | null; swatch?: string }) {
  return (
    <label className="layer-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="layer-row-text">
        <span className="layer-row-label">{label}</span>
        {checked && hint ? <span className="layer-row-hint">{hint}</span> : null}
      </span>
      {swatch ? <span className="swatch" style={{ background: swatch }} /> : null}
    </label>
  );
}

export function RadioRow({ name, label, value, current, onChange }: { name: string; label: string; value: string; current: string; onChange: (v: string) => void }) {
  return (
    <label className="layer-row">
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} />
      <span className="layer-row-text"><span className="layer-row-label">{label}</span></span>
    </label>
  );
}

export function StatTile({ label, value, sub, title }: { label: string; value: ReactNode; sub?: ReactNode; title?: string }) {
  return (
    <div className="stat" title={title}>
      <div className="stat-label">{label}</div>
      <div className="stat-num">{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function RiskChip({ cls }: { cls: 1 | 2 | 3 | 4 }) {
  return <span className={`chip chip-risk-${cls}`}>{RISK_CLASS_LABEL[cls]}</span>;
}

/** Shown while the model works on a new answer; the last one stays on screen. */
export function Updating({ on, error }: { on: boolean; error?: string | null }) {
  if (error) return <div className="notice small updating-error" role="status">{error}</div>;
  return <div className={`updating${on ? " is-on" : ""}`} role="status" aria-live="polite">{on ? "Updating" : ""}</div>;
}

export function Legend({ title, children, className }: { title: ReactNode; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <div className={`legend${className ? " " + className : ""}`}>
      <button type="button" className="legend-title" aria-expanded={open} onClick={() => setOpen(!open)}><span>{title}</span><span aria-hidden="true">{open ? "–" : "+"}</span></button>
      {open ? children : null}
    </div>
  );
}

export function Swatch({ color, label, kind = "fill", opacity }: { color: string; label: ReactNode; kind?: "fill" | "line" | "dash" | "dot"; opacity?: number }) {
  const style =
    kind === "fill"
      ? { background: color, opacity: opacity ?? 1 }
      : kind === "line"
        ? { border: `2px solid ${color}`, background: "transparent" }
        : kind === "dash"
          ? { border: `2px dashed ${color}`, background: "transparent" }
          : { background: color, borderRadius: 999, width: 10, height: 10 };
  return (
    <div className="legend-row">
      <span className={`swatch swatch-${kind}`} style={style} />
      <span>{label}</span>
    </div>
  );
}

export function GreyNote({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`grey-note${className ? " " + className : ""}`}>
      {title ? <div className="grey-note-title">{title}</div> : null}
      {children}
    </div>
  );
}

/** A quantity with its range: central large, low to high beside it. */
export function BoundValue({ v, fmt }: { v: Bounds | null | undefined; fmt: (n: number) => string }) {
  if (!v) return <span className="num-dash">{DASH}</span>;
  return (
    <span className="bv">
      <span className="bv-central">{fmt(v.central)}</span>
      <span className="bv-range">{fmt(Math.min(v.low, v.high))} to {fmt(Math.max(v.low, v.high))}</span>
    </span>
  );
}

/** Every number leads back to the run behind it. */
export function RunLink({ run, children = "How this was worked out" }: { run: RunSummary | null | undefined; children?: ReactNode }) {
  return run ? <Link href={`/admin/runs/${encodeURIComponent(run.id)}`} className="small">{children} →</Link> : null;
}

export function costText(c: { low: number; high: number } | null | undefined): string {
  if (!c) return DASH;
  const cr = c.high >= 1e7, k = cr ? 1e7 : 1e5;
  const f = (n: number) => { const v = n / k; return v >= 100 ? Math.round(v).toLocaleString("en-IN") : v >= 10 ? String(Math.round(v)) : v >= 0.1 ? v.toFixed(1) : v.toFixed(2); };
  return `₹${f(c.low)} to ${f(c.high)} ${cr ? "crore" : "lakh"}`;
}
export function yearsText(y: [number, number] | undefined): string {
  if (!y) return DASH;
  if (y[1] <= 1) return "under 1 year";
  return y[0] === y[1] ? `${y[0]} years` : `${y[0] < 1 ? "under 1" : y[0]} to ${y[1]} years`;
}
