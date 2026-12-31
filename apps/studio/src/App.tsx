/**
 * The studio: one map-first layout at State, City and Neighbourhood scale, plus Scenarios, Solutions, Policy and the
 * printable brief. The admin side lives under /admin (Root.tsx).
 */
import { useEffect } from "react";
import { navigate } from "./router";
import { Brief } from "./studio/Brief";
import { StudioProvider } from "./studio/data";
import { Policy } from "./studio/Policy";
import { RiskPlace } from "./studio/RiskPlace";
import { RiskState } from "./studio/RiskState";
import { Scenarios } from "./studio/Scenarios";
import { Solutions } from "./studio/Solutions";

const HOME = "/risk/city";
/** older addresses keep working */
const REDIRECT: Record<string, string> = { "/": HOME, "/index.html": HOME, "/risk": HOME, "/risk/ward": "/risk/neighbourhood" };
export const STUDIO_PATHS = [...Object.keys(REDIRECT), "/risk/state", "/risk/city", "/risk/neighbourhood", "/scenarios", "/solutions", "/policy", "/brief"];
const clean = (path: string) => path.replace(/\/+$/, "") || "/";

export function isStudioPath(path: string): boolean {
  return STUDIO_PATHS.includes(clean(path));
}

function Routes({ path }: { path: string }) {
  const p = clean(path);
  const redirect = REDIRECT[p] ?? null;
  useEffect(() => {
    if (redirect) navigate(redirect + window.location.search, { replace: true });
  }, [redirect]);
  if (redirect) return null;
  switch (p) {
    case "/risk/state": return <RiskState />;
    case "/risk/neighbourhood": return <RiskPlace key="n" scale="neighbourhood" />;
    case "/scenarios": return <Scenarios />;
    case "/solutions": return <Solutions />;
    case "/policy": return <Policy />;
    case "/brief": return <Brief />;
    default: return <RiskPlace key="c" scale="city" />;
  }
}

export function App({ path }: { path: string }) {
  return (
    <StudioProvider path={path}>
      <Routes path={path} />
    </StudioProvider>
  );
}
