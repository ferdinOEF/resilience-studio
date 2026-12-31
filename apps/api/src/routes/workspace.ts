/** The shared pilot workspace: saved comparisons, and "Reset to baseline". */
import { Hono } from "hono";
import { newId } from "@resilience/meta-mind";
import { z } from "zod";
import { requireUser } from "../auth";
import { resetRegistry, writesAllowed } from "../registry";
import { ScenarioSchema } from "../runs/service";
import { itemStore, resetWorkspace } from "../runs/stores";

export const workspace = new Hono();
const MAX_SAVED = 100;

const Comparison = z.object({
  name: z.string().trim().min(1, "give it a name").max(80),
  a: ScenarioSchema,
  b: ScenarioSchema,
  /** the studio address that reopens this comparison (query part only) */
  link: z.string().max(6000).regex(/^\?[A-Za-z0-9=&_.,:~!%+*'()-]*$/, "that link cannot be saved").optional(),
  /** the headline numbers when it was saved, for the list */
  digest: z.object({ people_a: z.number(), people_b: z.number(), damage_a: z.number(), damage_b: z.number() }).optional()
});

workspace.get("/comparisons", async (c) => c.json({ comparisons: await itemStore().list() }));
workspace.get("/comparisons/:id", async (c) => {
  const item = await itemStore().get(c.req.param("id"));
  return item ? c.json({ comparison: item }) : c.json({ error: "This comparison was deleted or never saved." }, 404);
});
workspace.post("/comparisons", requireUser("propose"), async (c) => {
  const w = writesAllowed();
  if (!w.ok) return c.json({ error: w.reason, code: "read_only" }, 503);
  const parsed = Comparison.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues.map((i) => i.message).join("; "), code: "invalid" }, 400);
  if ((await itemStore().list()).length >= MAX_SAVED) return c.json({ error: `The shared list holds ${MAX_SAVED} comparisons. Delete one you no longer need first.`, code: "limit" }, 409);
  const { name, ...record } = parsed.data;
  const item = { id: newId("cmp"), created_at: new Date().toISOString(), name, record: record as Record<string, unknown> };
  await itemStore().save(item);
  return c.json({ comparison: item }, 201);
});
workspace.patch("/comparisons/:id", requireUser("propose"), async (c) => {
  const item = await itemStore().get(c.req.param("id"));
  if (!item) return c.json({ error: "This comparison was deleted or never saved." }, 404);
  const name = z.string().trim().min(1).max(80).safeParse(((await c.req.json().catch(() => ({}))) as { name?: string }).name);
  if (!name.success) return c.json({ error: "Give it a name of up to 80 letters.", code: "invalid" }, 400);
  await itemStore().save({ ...item, name: name.data });
  return c.json({ comparison: { ...item, name: name.data } });
});
workspace.delete("/comparisons/:id", requireUser("propose"), async (c) => ((await itemStore().remove(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "This comparison was already deleted." }, 404)));

workspace.post("/reset", requireUser("sign_off"), async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== "reset") return c.json({ error: "Confirm the reset first.", code: "invalid" }, 400);
  await resetRegistry();
  await resetWorkspace();
  return c.json({ ok: true, message: "The workspace is back to the baseline." });
});
