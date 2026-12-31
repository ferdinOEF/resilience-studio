/**
 * Solutions catalogue (spec section 1.1, solutions layer): interventions expressed as changes to model inputs, with their
 * effect parameters read from the registry (level used and grounding beside every number), siting rules, the IPCC AR6
 * feasibility reference and the IUCN NbS checklist carried from the old repo's rubric.
 */
import { Hono } from "hono";
import { AREA, CITATIONS, COSTS, defaultPoint, helpsWith, KHAZAN_HA, MANGROVE_ROOM_M, PACKAGES, RAIN, RAW_DATA, siteSolution, sitingScale, SOLUTIONS, WETLAND_ROOM_HA, type SegmentDef } from "@resilience/core";
import { PANJIM, resolveAll } from "@resilience/registry";
import { z } from "zod";
import { pilotOpen, sessionUser } from "../auth";
import { registryStore } from "../registry";

export const solutions = new Hono();

solutions.get("/", async (c) => {
  const admin = pilotOpen() || c.req.query("admin") === "1";
  if (admin && !sessionUser(c)) return c.json({ error: "Sign in required", code: "unauthenticated" }, 401);
  const all = await registryStore().all();
  const resolved = resolveAll(all, PANJIM, { allowUnapproved: admin });
  const segs = (AREA.segments as SegmentDef[]).map((s) => ({ id: s.id, name: s.name, setting: s.setting, khazanPresent: s.khazanPresent, settingNote: s.settingNote }));
  const param = (id: string, fallback: { value: number; low?: number; high?: number; unit: string; grounding: string; citations?: string[]; label?: string }) => {
    const r = resolved.get(id);
    if (!r || r.entry.value.type !== "scalar") return { registry_id: id, value: admin ? fallback.value : null, low: fallback.low ?? null, high: fallback.high ?? null, unit: fallback.unit, grounding: fallback.grounding, level_used: null, status: "from the catalogue", citation_ids: fallback.citations ?? [], label: fallback.label ?? id };
    return { registry_id: id, value: r.entry.value.value, low: r.entry.value.low ?? null, high: r.entry.value.high ?? null, unit: r.entry.unit, grounding: r.entry.grounding, level_used: r.levelUsed, level_label: r.levelLabel, status: r.entry.status, version_id: r.entry.version_id, citation_ids: r.entry.source.citation_ids, citation: r.entry.source.citation, label: r.entry.label };
  };
  const items = SOLUTIONS.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    summary: s.summary,
    evidence: s.evidence,
    hazard_components: s.hazardComponents,
    allowed_settings: s.allowedSettings,
    allowed_segments: segs.filter((g) => s.allowedSettings.includes(g.setting) || (g.khazanPresent && s.allowedSettings.includes("khazan"))).map((g) => g.id),
    place_as: s.placeAs ?? null,
    effects: s.effects.map((e) => ({ kind: e.kind, params: Object.fromEntries(Object.entries(e.params).map(([k, p]) => [k, param(`solutions.${s.id}.effects.${e.kind}.params.${k}`, p)])) })),
    instance_params: s.instanceParams.map((ip) => ({ ...param(`solutions.${s.id}.instanceParams.${ip.key}`, { value: ip.default, low: ip.min, high: ip.max, unit: ip.unit, grounding: ip.grounding, label: ip.label }), key: ip.key, step: ip.step, options: ip.options ?? null, note: ip.note ?? null })),
    ipcc_ar6_reference: s.ipccAr6Reference ?? null,
    helps: helpsWith(s.id),
    scale: sitingScale(s),
    cost: COSTS[s.id] ?? null
  }));
  return c.json({ solutions: items, segments: segs, catchments: RAIN.catchments.map((k) => k.name.replace(/ \(.*/, "")), packages: PACKAGES, room: { mangrove_m: MANGROVE_ROOM_M, khazan_ha: KHAZAN_HA, wetland_ha: WETLAND_ROOM_HA }, rubric: RAW_DATA.rubric, citations: Object.fromEntries(Object.entries(CITATIONS).map(([k, v]) => [k, { short: v.short, full: v.full }])), admin });
});

const Site = z.object({ solution_id: z.string().max(60), lon: z.number(), lat: z.number() });
/** Where a click lands for a solution: the nearest place it can work, with the room there, or why it cannot go here. */
solutions.post("/site", async (c) => {
  const p = Site.safeParse(await c.req.json().catch(() => ({})));
  if (!p.success) return c.json({ error: "Click a place on the map.", code: "invalid" }, 400);
  return c.json(siteSolution(p.data.solution_id, p.data.lon, p.data.lat));
});
/** A sensible spot for a solution added by name, without a click. */
solutions.get("/:id/spot", (c) => {
  const s = SOLUTIONS.find((x) => x.id === c.req.param("id"));
  if (!s) return c.json({ error: "not found" }, 404);
  const seg = c.req.query("segment") ?? (AREA.segments as SegmentDef[]).find((g) => s.allowedSettings.includes(g.setting))?.id ?? AREA.segments[0].id;
  const hasCatchment = s.instanceParams.some((d) => d.key === "catchment");
  const [lon, lat] = defaultPoint(s.id, seg, hasCatchment ? Number(c.req.query("catchment") ?? 3) : undefined);
  return c.json(siteSolution(s.id, lon, lat));
});
