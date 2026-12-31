import { describe, expect, it } from "vitest";
import { getLayer, getManifest, inventory, listPlaces, NATIONAL, PANJIM_PACK, studioLayers, tiswadiFootprint } from "../src";

describe("place packs", () => {
  it("validates both manifests and lists them", () => {
    expect(listPlaces().map((p) => p.id)).toEqual(["india", "panjim"]);
    expect(PANJIM_PACK.geography.city).toBe("IN-GA-panjim");
    expect(NATIONAL.level).toBe("national");
  });
  it("serves the committed vector layers with real geometry", () => {
    const talukas = getLayer("india", "gadm_goa_talukas")!;
    expect((talukas.data as { features: unknown[] }).features).toHaveLength(12);
    expect(tiswadiFootprint().features).toHaveLength(1);
    const city = getLayer("panjim", "city_boundary")!;
    expect((city.data as { features: { properties: { NAME: string } }[] }).features[0].properties.NAME).toBe("Panaji");
    const zones = getLayer("panjim", "neighbourhoods")!;
    expect((zones.data as { features: unknown[] }).features.length).toBe(9);
    expect((getLayer("panjim", "khazan_polygons")!.data as { features: unknown[] }).features.length).toBeGreaterThan(100);
    expect(getLayer("panjim", "nope")).toBeNull();
    expect(getManifest("x")).toBeNull();
  });
  it("offers every layer in hand to the studio and keeps the working files in admin", () => {
    const ids = studioLayers(PANJIM_PACK).map((l) => l.id);
    expect(ids).toContain("city_boundary");
    for (const id of ["neighbourhoods", "khazan_polygons", "sites", "mangroves", "policy_clause_map"]) expect(ids).toContain(id);
    expect(ids).not.toContain("landmarks");
    expect(inventory(PANJIM_PACK).length).toBe(PANJIM_PACK.layers.length);
  });
  it("covers Goa with eleven named talukas whose people add up to the 2011 census", () => {
    const f = (getLayer("india", "talukas")!.data as { features: { properties: { name: string; population_2011: number } }[] }).features;
    expect(f).toHaveLength(11);
    expect(f.reduce((a, t) => a + t.properties.population_2011, 0)).toBe(1458545);
  });
  it("answers all 36 policy cells, quoting only listed clauses", () => {
    const m = getLayer("panjim", "policy_clause_map")!.data as unknown as { cells: { clause_ids: string[] }[]; clauses: { id: string; url: string }[] };
    expect(m.cells).toHaveLength(36);
    const ids = new Set(m.clauses.map((c) => c.id));
    for (const c of m.cells) for (const id of c.clause_ids) expect(ids.has(id)).toBe(true);
    for (const c of m.clauses) expect(c.url).toMatch(/^https:/);
  });
  it("lists the two calibration events with observations pending and the six policy instruments", () => {
    expect(PANJIM_PACK.calibration_events.map((e) => e.status)).toEqual(["observations_pending", "observations_pending"]);
    expect(PANJIM_PACK.policy_corpus).toHaveLength(6);
  });
});
