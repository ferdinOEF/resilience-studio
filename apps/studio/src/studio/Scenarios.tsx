/** Scenarios: one scenario, two sides (A and B), a map you can swipe between them, the numbers beside it, and a shared list of saved comparisons. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { api, errorMessage } from "../api";
import { fmtPeople } from "../admin/numbers";
import { Link } from "../router";
import { CompareTable, compareRows, delta, habitat, percent } from "./Compare";
import { scenarioLabel, useFetch, useStudio, useView } from "./data";
import type { Side } from "./link";
import { basemap, StudioMap, useGeoJson, useMarkers, type MarkerDef } from "./Map";
import { useCityBase, useCityGeometry, useExtentLayer } from "./cityLayers";
import { ScenarioPicker } from "./ScenarioPicker";
import { defaultB, sideBody, sideDef, solName, type SideDef } from "./sets";
import { Layout } from "./Shell";
import { costText, GreyNote, RunLink, SectionLabel, Swatch, Updating, yearsText } from "./ui";
import type { SolutionsResponse, View } from "./types";

interface Saved { id: string; name: string; created_at: string; record: { link?: string; digest?: { people_a: number; people_b: number } } }

export const FOOTPRINT_LAYERS = (p = "") => [
  { id: `${p}footprints-fill`, type: "fill" as const, paint: { "fill-color": "#1f7a45", "fill-opacity": 0.45 } },
  { id: `${p}footprints-line`, type: "line" as const, paint: { "line-color": "#0f4f2c", "line-width": 1.2 } }
];
export function footprints(view: View | null) {
  return view ? { type: "FeatureCollection" as const, features: view.placements.flatMap((p) => p.footprint.features) } : null;
}
function setMarkers(d: SideDef, cat: SolutionsResponse | null): MarkerDef[] {
  return d.set.placements.map((p) => ({ id: p.id, lngLat: [p.lon, p.lat], className: "placement-dot", title: solName(cat?.solutions ?? [], p.solutionId) }));
}

export function Scenarios() {
  const { scenario, solutionSet, catalogue, sides, setSides, open, query } = useStudio();
  const [mapA, setMapA] = useState<MLMap | null>(null);
  const [mapB, setMapB] = useState<MLMap | null>(null);
  const [split, setSplit] = useState(0.5);
  const wrap = useRef<HTMLDivElement>(null);
  const g = useCityGeometry();
  useCityBase(mapA, g, { prefix: "a-" });
  useCityBase(mapB, g, { prefix: "b-" });

  const sideB = sides.b ?? defaultB(solutionSet, scenario.hazard);
  const A = useMemo(() => sideDef(sides.a, solutionSet, catalogue), [sides.a, solutionSet, catalogue]);
  const B = useMemo(() => sideDef(sideB, solutionSet, catalogue), [sideB, solutionSet, catalogue]);
  const bodyA = sideBody(scenario, A), bodyB = sideBody(scenario, B);
  const a = useView(catalogue ? bodyA : null), b = useView(catalogue ? bodyB : null);
  const same = JSON.stringify([A.set.placements, A.without]) === JSON.stringify([B.set.placements, B.without]);

  useExtentLayer(mapA, a.data?.extent ?? null, true, "a-");
  useExtentLayer(mapB, b.data?.extent ?? null, true, "b-");
  const fa = useMemo(() => footprints(a.data), [a.data]), fb = useMemo(() => footprints(b.data), [b.data]);
  useGeoJson(mapA, "a-footprints", fa, FOOTPRINT_LAYERS("a-"));
  useGeoJson(mapB, "b-footprints", fb, FOOTPRINT_LAYERS("b-"));
  useMarkers(mapA, useMemo(() => setMarkers(A, catalogue), [A, catalogue]));
  useMarkers(mapB, useMemo(() => setMarkers(B, catalogue), [B, catalogue]));

  // keep the two maps in step
  useEffect(() => {
    if (!mapA || !mapB) return;
    let lock = false;
    const follow = (from: MLMap, to: MLMap) => () => {
      if (lock) return;
      lock = true;
      to.jumpTo({ center: from.getCenter(), zoom: from.getZoom(), bearing: 0, pitch: 0 });
      lock = false;
    };
    const ab = follow(mapA, mapB), ba = follow(mapB, mapA);
    mapA.on("move", ab);
    mapB.on("move", ba);
    return () => { mapA.off("move", ab); mapB.off("move", ba); };
  }, [mapA, mapB]);

  const at = (f: number) => setSplit(Math.min(0.95, Math.max(0.05, f)));
  const onHandleDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const el = wrap.current;
    if (!el) return;
    const move = (ev: PointerEvent) => { const r = el.getBoundingClientRect(); at((ev.clientX - r.left) / r.width); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, []);

  const options = (
    <>
      <option value="none">Do nothing more</option>
      {solutionSet.placements.length ? <option value="mine">My solutions: {solutionSet.label}</option> : null}
      <optgroup label="Ready-made packages">{(catalogue?.packages ?? []).map((p) => <option key={p.id} value={`pkg:${p.id}`}>{p.name}</option>)}</optgroup>
      <optgroup label="What today's nature is worth">
        <option value="lost:mangroves">Today's mangroves lost</option>
        <option value="lost:khazans">Today's khazans lost</option>
      </optgroup>
    </>
  );
  const rail = (
    <>
      <ScenarioPicker title="Scenario for both sides" />
      <SectionLabel>Compare</SectionLabel>
      <label className="field-label" htmlFor="side-a"><span className="ab-pill ab-a ab-mini">A</span> Left</label>
      <select id="side-a" className="select" value={sides.a === "mine" && !solutionSet.placements.length ? "none" : sides.a} onChange={(e) => setSides({ a: e.target.value as Side })}>{options}</select>
      <label className="field-label" htmlFor="side-b"><span className="ab-pill ab-b ab-mini">B</span> Right</label>
      <select id="side-b" className="select" value={sideB === "mine" && !solutionSet.placements.length ? "none" : sideB} onChange={(e) => setSides({ b: e.target.value as Side })}>{options}</select>
      <button type="button" className="btn btn-sm" onClick={() => setSides({ a: sideB, b: sides.a })}>Swap A and B</button>
      <Link href="/solutions" className="small">{solutionSet.placements.length ? "Change my solutions" : "Choose my own solutions"} →</Link>
      <SavedList open={open} query={query} a={bodyA} b={bodyB} va={a.data} vb={b.data} suggestion={`${B.label} against ${A.label.toLowerCase()}`} sideB={sideB} />
    </>
  );

  const slope = scenario.hazard === "landslide";
  const rows = compareRows(a.data, b.data, slope);
  const people = rows[0], pct = percent(people), d = delta(people);
  const hab = habitat(a.data, b.data);
  const notes = b.data?.run.result?.notes ?? [];
  const bm = basemap();
  const helps = catalogue?.solutions.filter((s) => B.set.placements.some((p) => p.solutionId === s.id)).some((s) => s.helps.includes(scenario.hazard)) ?? true;

  const card = (
    <>
      <div className="card-head">
        <SectionLabel>A and B</SectionLabel>
        <h1 className="card-title">{scenarioLabel(scenario)}</h1>
        <div className="small"><span className="ab-pill ab-a ab-mini">A</span> {A.label}</div>
        <div className="small"><span className="ab-pill ab-b ab-mini">B</span> {B.label}</div>
        <Updating on={a.updating || b.updating} error={a.error ?? b.error} />
      </div>
      {same ? <div className="notice small">A and B are the same, so nothing changes. Pick something different for one side.</div> : null}
      <CompareTable rows={rows} />
      <div className="muted small">Central estimates. Hold the pointer over a number for its range.</div>
      <SectionLabel>In plain words</SectionLabel>
      <GreyNote>
        {!a.data || !b.data ? "Working it out." : same ? "Both sides are the same." : d === null ? "" : d === 0 || people.fmt(people.a!) === people.fmt(people.b!) ? (helps ? "B makes no real difference to the people affected in this event." : slope ? "None of these solutions act on landslides. Slope drainage and keeping building off the steepest ground would, and they are planning choices rather than shore works." : "The solutions on side B do not act on this hazard. Try another hazard or another package.") : <>{d < 0 ? `${fmtPeople(-d)} fewer` : `${fmtPeople(d)} more`} people affected with B{pct !== null ? `, ${Math.abs(pct)}% ${d < 0 ? "less" : "more"} than A` : ""}.</>}
        {notes.length ? <ul className="note-list">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      </GreyNote>
      {hab.length ? <><SectionLabel>Nature, B against A</SectionLabel><ul className="fit-list">{hab.map((h) => <li key={h.label}><span>{h.label}</span><span className="num">{h.ha > 0 ? "+" : "−"}{Math.abs(h.ha)} ha</span></li>)}</ul></> : null}
      {b.data?.cost ? <><SectionLabel>What B would take</SectionLabel><ul className="fit-list"><li><span>Cost to build</span><span className="num">{costText(b.data.cost)}</span></li><li><span>Time</span><span className="num">{yearsText(b.data.cost.years)}</span></li></ul></> : null}
      <div className="st-actions"><RunLink run={a.data?.run}>How A was worked out</RunLink><RunLink run={b.data?.run}>How B was worked out</RunLink></div>
      <Link href="/brief" className="btn btn-primary btn-lg st-cta">Make a brief →</Link>
    </>
  );

  return (
    <Layout view="scenarios" scale={null} rail={rail} railWidth={300} card={card} cardWidth={372}>
      <div className="swipe" ref={wrap}>
        <div className="swipe-pane"><StudioMap bounds={g.bounds} padding={20} onLoad={setMapA} onUnload={() => setMapA(null)} nav={false} /></div>
        <div className="swipe-pane" style={{ clipPath: `inset(0 0 0 ${split * 100}%)` }}><StudioMap bounds={g.bounds} padding={20} onLoad={setMapB} onUnload={() => setMapB(null)} /></div>
        <div className="swipe-handle" style={{ left: `${split * 100}%` }} onPointerDown={onHandleDown} onKeyDown={(e) => { if (e.key === "ArrowLeft") at(split - 0.05); if (e.key === "ArrowRight") at(split + 0.05); }} tabIndex={0} role="slider" aria-label="Move between A and B" aria-valuemin={5} aria-valuemax={95} aria-valuenow={Math.round(split * 100)}>
          <div className="swipe-grip">⇔</div>
        </div>
        <span className="ab-pill ab-a swipe-label-a">A · {A.label}</span>
        <span className="ab-pill ab-b swipe-label-b">B · {B.label}</span>
        <div className="legend legend-strip">
          {slope ? <Swatch color="var(--flood-deep)" opacity={0.6} label="Likely to slip" /> : <><Swatch color="var(--flood-shallow)" opacity={0.5} label="Water under 0.5 m" /><Swatch color="var(--flood-deep)" opacity={0.6} label="Water 0.5 m and over" /></>}
          <Swatch kind="dot" color="var(--teal)" label="Solution" />
          <Swatch color="#1f7a45" opacity={0.5} label="Land it covers" />
          <span className="legend-credit">{bm.name}</span>
        </div>
      </div>
    </Layout>
  );
}

/** Saved comparisons are shared: everyone with the link to the studio sees the same list. */
function SavedList({ open, query, a, b, va, vb, suggestion, sideB }: { open: (q: string) => void; query: string; a: object; b: object; va: View | null; vb: View | null; suggestion: string; sideB: Side }) {
  const [n, setN] = useState(0);
  const list = useFetch<{ comparisons: Saved[] }>(`/api/workspace/comparisons?n=${n}`, false);
  const [keep, setKeep] = useState<Saved[]>([]);
  useEffect(() => { if (list.data) setKeep(list.data.comparisons); }, [list.data]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const act = async (f: () => Promise<unknown>, done: string) => {
    try { await f(); setMsg(done); setN((x) => x + 1); } catch (e) { setMsg(errorMessage(e)); }
  };
  // the side shown by default is written into the link, so it reopens exactly as saved
  const link = (() => { const q = new URLSearchParams(query); q.set("b", sideB); return `?${q.toString()}`; })();
  const save = () => {
    const pa = va?.run.result?.totals, pb = vb?.run.result?.totals;
    const digest = pa && pb ? { people_a: pa.people_affected.central, people_b: pb.people_affected.central, damage_a: pa.damage_inr.central, damage_b: pb.damage_inr.central } : undefined;
    void act(async () => { await api("/api/workspace/comparisons", { method: "POST", json: { name: (name.trim() || suggestion).slice(0, 80), a, b, link, digest } }); setName(""); }, "Saved. Everyone using the studio can open it.");
  };
  const share = async () => {
    const url = window.location.origin + "/scenarios" + link;
    try { await navigator.clipboard.writeText(url); setMsg("Link copied."); } catch { setMsg(url); }
  };
  return (
    <>
      <SectionLabel>Save or share</SectionLabel>
      <input className="input" aria-label="Name for this comparison" placeholder={suggestion.slice(0, 80)} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="btn-row">
        <button type="button" className="btn btn-sm btn-primary" onClick={save}>Save comparison</button>
        <button type="button" className="btn btn-sm" onClick={() => void share()}>Copy link</button>
      </div>
      {msg ? <div className="muted small" role="status" style={{ overflowWrap: "anywhere" }}>{msg}</div> : null}
      {keep.length ? (
        <ul className="saved" aria-label="Saved comparisons">
          {keep.map((s) => (
            <li key={s.id}>
              {editing?.id === s.id ? (
                <form className="btn-row" onSubmit={(e) => { e.preventDefault(); void act(() => api(`/api/workspace/comparisons/${s.id}`, { method: "PATCH", json: { name: editing.name } }), "Renamed."); setEditing(null); }}>
                  <input className="input" aria-label="New name" value={editing.name} maxLength={80} onChange={(e) => setEditing({ id: s.id, name: e.target.value })} autoFocus />
                  <button className="btn btn-sm" type="submit">Save</button>
                </form>
              ) : (
                <button type="button" className="link-btn saved-name" onClick={() => { if (s.record.link) { open(s.record.link); setMsg(`Opened "${s.name}".`); } }}>{s.name}</button>
              )}
              {s.record.digest ? <div className="muted small">{fmtPeople(s.record.digest.people_a)} people affected in A, {fmtPeople(s.record.digest.people_b)} in B</div> : null}
              <div className="btn-row small">
                <button type="button" className="link-btn small" onClick={() => setEditing({ id: s.id, name: s.name })}>Rename</button>
                {sure === s.id ? (
                  <><button type="button" className="link-btn small delta-bad" onClick={() => { setSure(null); void act(() => api(`/api/workspace/comparisons/${s.id}`, { method: "DELETE" }), "Deleted."); }}>Delete for everyone</button><button type="button" className="link-btn small" onClick={() => setSure(null)}>Keep</button></>
                ) : <button type="button" className="link-btn small" onClick={() => setSure(s.id)}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
