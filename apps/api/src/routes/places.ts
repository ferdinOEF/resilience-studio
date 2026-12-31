/** Place layer API: manifests and vector layers of the national base data and the place packs. */
import { Hono } from "hono";
import { sessionUser } from "../auth";
import { reviewedMap } from "../pilot/findings";
import { signOffStore } from "../runs/stores";
import { getLayer, getManifest, inventory, listPlaces, studioLayers, tiswadiFootprint } from "@resilience/places";
import { GRID_DATA } from "@resilience/core";
import { crzClassesGeoJSON } from "../studio/geometry";
import { catchmentsGeoJSON, frontagesGeoJSON, gridLayer, GRID_LAYERS } from "../studio/base-layers";

export const places = new Hono();

places.get("/", (c) => c.json({ places: listPlaces() }));

places.get("/:id", (c) => {
  const m = getManifest(c.req.param("id"));
  if (!m) return c.json({ error: "not found" }, 404);
  return c.json({ manifest: m, studio_layers: studioLayers(m).map((l) => l.id), inventory: inventory(m) });
});

places.get("/:id/layers/:layer", async (c) => {
  const admin = c.req.query("admin") === "1";
  if (admin && !sessionUser(c)) return c.json({ error: "Sign in required for admin-only layers", code: "unauthenticated" }, 401);
  const r = getLayer(c.req.param("id"), c.req.param("layer"));
  if (!r) return c.json({ error: "not found" }, 404);
  if (r.layer.admin_only && !admin) return c.json({ error: "This layer is a working file for the admin side.", code: "admin_only" }, 403);
  // the policy board shows what people decided in the sign-off queue
  if (r.layer.id === "policy_clause_map") return c.json({ layer: r.layer, data: reviewedMap(await signOffStore().list()) });
  c.header("cache-control", "public, max-age=3600");
  return c.json({ layer: r.layer, data: r.data });
});

let crzCache: ReturnType<typeof crzClassesGeoJSON> | null = null;
/** CRZ classification polygons (CZMP Goa, 55 m grid, reasoned_extrapolation) with the class legend. */
places.get("/panjim/crz_classes", (c) => {
  crzCache ??= crzClassesGeoJSON();
  c.header("cache-control", "public, max-age=3600");
  return c.json({ classes: GRID_DATA.classes, grounding: "reasoned_extrapolation", source: "Goa CZMP (NCSCM, CRZ Notification 2011), colour-classified raster gridded at 55 m", data: crzCache });
});

places.get("/panjim/frame/tiswadi", (c) => {
  c.header("cache-control", "public, max-age=3600");
  return c.json({ data: tiswadiFootprint() });
});

/** The four frontages and the four creek catchments that solutions are placed in. */
places.get("/panjim/siting", (c) => {
  c.header("cache-control", "public, max-age=3600");
  return c.json({ frontages: frontagesGeoJSON(), catchments: catchmentsGeoJSON() });
});

/** The model's own grids as map layers: buildings, roads, people, social vulnerability, slope. */
places.get("/panjim/grid/:name", (c) => {
  const name = c.req.param("name");
  if (!(name in GRID_LAYERS)) return c.json({ error: "not found" }, 404);
  c.header("cache-control", "public, max-age=3600");
  return c.json(gridLayer(name as keyof typeof GRID_LAYERS));
});
