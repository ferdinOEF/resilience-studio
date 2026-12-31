/** The studio shell: header (logo, places, views, Admin), then one row: left rail, the map, right card, and one quiet line below. */
import type { ReactNode } from "react";
import { Link } from "../router";
import { LogoMark } from "../admin/AdminLayout";
import { useStudio } from "./data";

export type Scale = "state" | "city" | "neighbourhood";
export type ViewKey = "risk" | "scenarios" | "solutions" | "policy";

const VIEWS: { key: ViewKey; label: string; href: string }[] = [
  { key: "risk", label: "Risk", href: "/risk/city" },
  { key: "scenarios", label: "Scenarios", href: "/scenarios" },
  { key: "solutions", label: "Solutions", href: "/solutions" },
  { key: "policy", label: "Policy", href: "/policy" }
];
export const FOOTER = "Pilot for planning discussion. Not for emergency use.";

export function hoodName(id: string | null): string | null {
  return id ? ({ st_inez: "St Inez" }[id] ?? id.charAt(0).toUpperCase() + id.slice(1)) : null;
}

export function Header({ view, scale }: { view: ViewKey; scale: Scale | null }) {
  const { hood } = useStudio();
  const crumbs: { key: Scale; label: string; href: string }[] = [
    { key: "state", label: "Goa", href: "/risk/state" },
    { key: "city", label: "Panjim", href: "/risk/city" },
    { key: "neighbourhood", label: hoodName(hood) ?? "Neighbourhood", href: "/risk/neighbourhood" }
  ];
  return (
    <header className="st-header">
      <Link href="/risk/city" className="st-brand">
        <LogoMark />
        <span>Resilience Studio</span>
      </Link>
      <nav className="st-crumbs" aria-label="Places">
        {crumbs.map((c, i) => (
          <span key={c.key} className="st-crumb-wrap">
            {i > 0 ? <span className="st-chevron">›</span> : null}
            <Link href={c.href} className={`crumb${scale === c.key ? " is-current" : ""}`} aria-current={scale === c.key ? "page" : undefined}>
              {c.label}
            </Link>
          </span>
        ))}
      </nav>
      <nav className="st-nav" aria-label="Views">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.href} className={`st-nav-btn${view === v.key ? " is-active" : ""}`} aria-current={view === v.key ? "page" : undefined}>
            {v.label}
          </Link>
        ))}
      </nav>
      <div className="st-header-right">
        <Link href="/admin" className="btn btn-sm st-admin-btn">
          Admin
        </Link>
      </div>
    </header>
  );
}

export function Layout({ view, scale, rail, railWidth = 288, card, cardWidth = 360, children }: { view: ViewKey; scale: Scale | null; rail?: ReactNode; railWidth?: number; card?: ReactNode; cardWidth?: number; children: ReactNode }) {
  return (
    <div className="st">
      <Header view={view} scale={scale} />
      <div className="st-body">
        {rail ? <aside className="st-rail" style={{ width: railWidth }}>{rail}</aside> : null}
        <main className="st-main">{children}</main>
        {card ? <aside className="st-card" style={{ width: cardWidth }}>{card}</aside> : null}
      </div>
      <footer className="st-footer">{FOOTER}</footer>
    </div>
  );
}

/** Scale switcher at the top of the Risk rail. */
export function ScaleControl({ scale }: { scale: Scale }) {
  return (
    <div className="seg" role="group" aria-label="Scale">
      {(["state", "city", "neighbourhood"] as Scale[]).map((s) => (
        <Link key={s} href={`/risk/${s}`} className={`seg-btn${scale === s ? " is-active" : ""}`} aria-current={scale === s ? "page" : undefined}>
          {s === "state" ? "State" : s === "city" ? "City" : "Neighbourhood"}
        </Link>
      ))}
    </div>
  );
}
