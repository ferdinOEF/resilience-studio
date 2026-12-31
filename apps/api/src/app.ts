import { Hono } from "hono";
import { cors } from "hono/cors";
import { cleanResponses, isAllowedOrigin, rejectForeignWrites } from "./pilot/guards";
import { adminDb } from "./routes/admin-db";
import { auth } from "./routes/auth";
import { health } from "./routes/health";
import { models } from "./routes/models";
import { places } from "./routes/places";
import { registry } from "./routes/registry";
import { runs } from "./routes/runs";
import { signoff } from "./routes/signoff";
import { solutions } from "./routes/solutions";
import { workspace } from "./routes/workspace";

/** The API, mounted under /api on Vercel (api/[[...route]].ts) and on the local dev server (src/dev.ts). */
export function createApp() {
  const app = new Hono().basePath("/api");
  app.use("*", cors({ origin: (origin, c) => (isAllowedOrigin(origin, c) ? origin : null), credentials: true }));
  app.use("*", rejectForeignWrites());
  app.use("*", cleanResponses());
  app.route("/health", health);
  app.route("/auth", auth);
  app.route("/admin/db", adminDb);
  app.route("/registry", registry);
  app.route("/runs", runs);
  app.route("/models", models);
  app.route("/places", places);
  app.route("/signoff", signoff);
  app.route("/solutions", solutions);
  app.route("/workspace", workspace);
  app.notFound((c) => c.json({ error: "not found", path: c.req.path }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "Something went wrong on our side. Please try again." }, 500);
  });
  return app;
}

export const app = createApp();
export type App = typeof app;
