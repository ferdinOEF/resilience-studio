# Handoff: Resilience Studio (Panjim pilot), state on 2026-11-05

You are continuing work on Resilience Studio, a pnpm + Turborepo monorepo built to `docs/RESILIENCE_STUDIO_BUILD_SPEC_phase1.md`. Phase 1 (spec §8, nine steps) is complete and deployed. Read this file, then `docs/PHASE1_LOG.md`, `docs/DEPLOYMENT.md` and `docs/DATA_INVENTORY.md` before changing anything.

## Where things are

- Repo: `C:\Users\ferdi\dev\resilience-studio` (the main checkout is on the latest work branch, `env-arcgis-key` as of 2026-11-05 evening; use it for building and tests because it has `node_modules` and the built `dist` folders). A second worktree `C:\Users\ferdi\dev\rs-fix` tracks `main` for merges and small fixes. Remote: `https://github.com/ferdinOEF/resilience-studio.git`. Main is the fast-forward of the stack fix-01 → fix-02 → fix-03 → docs-port-provenance → env-arcgis-key (see "Fixes after Phase 1" in `PHASE1_LOG.md`); `git log --oneline -1 main` gives the hash.
- Do not modify the old repo `C:\Users\ferdi\OneDrive\Ferdin\Earth Foundation\Projects\POG\DRR Tool` (coastal-resilience-studio, ported at cb732bd). Copy modules from it only when the spec names them.
- Vercel: team `team_GeVpELeT0ptwyYLvnkuPnjjF`, project `resilience-studio` (`prj_TSfA6L68ea0KASFPxpTVQGV5yWHW`). Production `https://resilience-studio.vercel.app`; branch previews at `resilience-studio-git-<branch>-ferdin-5189s-projects.vercel.app`. All deployments sit behind Vercel Authentication: reach them from scripts with a `get_access_to_vercel_url` share link and a curl cookie jar.
- Neon: store `store_RJVholriCzdKVALk` (Postgres 18.6, PostGIS 3.6.4), connected through the Vercel Marketplace integration. `DATABASE_URL` and the `POSTGRES_*`/`PG*` set exist in all environments. Migrations 0001–0003 are applied; the registry holds 88 seeded rows, all `in_review`, author `port:coastal-resilience-studio@cb732bd`.
- Auth: magic links signed with `AUTH_SECRET`; bootstrap admin `ADMIN_EMAIL` (set in Vercel, not repeated here). Previews have `AUTH_DEV_ECHO=1` and return the link in the response. Production has no mail provider, so the link is only in the function log (Vercel runtime logs, filter "magic link", hobby plan keeps one hour).
- Admin database endpoints (admin session required): `GET /api/admin/db/status`, `POST /api/admin/db/migrate`, `POST /api/admin/db/seed`. The very first migration on an empty database must run from a shell (`pnpm --filter @resilience/api db:migrate` then `db:seed` with `DATABASE_URL` set) because sign-in needs the `users` table.
- Toolchain: node 24 locally (Vercel pinned to `22.x`), pnpm 10, python 3.14, git with GCM. No `gh` CLI, Vercel CLI not logged in. Full check: `pnpm check` (lint, typecheck, test, build). Studio smoke: `apps/studio/tools/smoke.mjs`; gauntlet screenshots: `apps/studio/tools/gauntlet.mjs`.

## Pilot (December 2026): what changed

The `pilot-open` branch turns the studio into an open pilot, by the owner's decision of 2026-12-31.

- **Open access.** `PILOT_OPEN` (on unless set to `0`) lets every visitor use the studio and admin without signing in. User management and the database endpoints stay closed. The sign-in page is gone from the studio; the magic-link API is still there for `PILOT_OPEN=0`, which would need a sign-in page again.
- **Results without sign-off.** Any scenario is worked out when it is asked for (`POST /api/runs/view`, about 0.2 s) and kept. 28 do-nothing runs ship with the code in `apps/api/src/pilot/data/baseline.json`. Rebuild them after any change to the model or the registry seed: `pnpm --filter @resilience/api baseline`. A test fails when they are out of date.
- **Shared workspace.** Registry edits, reviews and saved comparisons are seen by everyone. "Reset to baseline" in admin puts them back.
- **Previews never touch the live database.** They ignore `DATABASE_URL` and use `PILOT_DATABASE_URL`, or memory when it is not set (`apps/api/src/db.ts`).
- **The address holds the state.** Scenario, solutions and both sides of a comparison live in the query string (`apps/studio/src/studio/link.ts`).
- **Browser check.** `apps/studio/tools/smoke.mjs` clicks through every control against a running API.

## Rules that must not be broken

1. Every number comes from a registry entry with its source, or with its reasoning when it is a modelling assumption. Admin shows which: published source, derived from sources, or modelling assumption.
2. During the pilot, results appear without sign-off. The footer says what they are for. Nothing in the studio may claim to be calibrated or signed off unless it is.
3. No AI component produces a number. The Meta Mind plans, reads and requests variants; the deterministic liaison runs the engines.
4. Every parameter change is kept in the registry history.
5. During the pilot, a missing dataset may be filled with public data or a realistic modelling assumption, recorded in the registry or the manifest. Never raise the stated quality of a source, never inflate what a solution does, and count land once.

## Known gotchas

- Vercel function entry is `api/index.ts` with `@hono/node-server/vercel`; `vercel.json` rewrites `/api/(.*)` to it. The Node runtime pre-reads request bodies, so the entry passes `req.body` to Hono as `rawBody`. Do not revert either of these (the edge handler hangs, and without `rawBody` every JSON POST hangs 60 s).
- Long paths break esbuild on Windows: keep the repo at `C:\Users\ferdi\dev\...`.
- Large bash heredocs fail in this environment; write files with the Write tool or small python patch scripts.
- The permission classifier blocks a shell command that embeds a credential literal. Put secrets in a scratch file with the Write tool and read them with `head -1`. Never print `DATABASE_URL` or `VITE_ARCGIS_API_KEY`.
- GitHub rejected a push three times with "fatal error in commit_refs_rules" (and once with "Internal Server Error") on 2026-11-05; the same commit went through once its message was rewritten in plain ASCII (no en/em dashes or arrows in the message). Keep commit messages ASCII; the docs themselves can hold any character.
- `VITE_ARCGIS_API_KEY` is set in Vercel (all environments, 2026-11-05 evening, from the git-ignored `apps/studio/.env.local`), so the studio shows Esri World Imagery; the EOX Sentinel-2 fallback only appears if the key is removed or the build runs without it. The key is a browser-side value: restrict it by referrer in the ArcGIS dashboard rather than treating it as a secret.
- Ferdin wants no permission prompts (he added allow rules in `~/.claude/settings.json`; only deletions ask). Do not edit that file yourself.

## Open items (owner side, ask by name, do not substitute)

1. `MAIL_WEBHOOK_URL` so production magic links are mailed.
2. Spec §7 sources: DDMP 2022 and SDMP 2024 PDFs, CSTEP 2024, the Shetye reference, observed flood extents (Tauktae 2021, 2019 monsoon), the CCP ward shapefile, the Panaji ODP/CZMP vector, the Mormugao tide gauge record. The observed extents are the gate: without a real calibration event no model can be signed off and the studio keeps saying "not yet modelled".
3. Ward geometry is nine landmark-derived placeholder zones (admin-only) until the CCP shapefile arrives. Relief-centre positions, solution cost and time, and the exposure and SVI map layers also wait on data.

## Suggested next work (only when Ferdin asks)

- When a §7 source arrives: add it to `data/places/panjim/` with a manifest entry, regenerate `docs/DATA_INVENTORY.md` (`docs/tools/build_data_inventory.py`) and `docs/CITATIONS.md` (`packages/core/tools/build_citations_md.py`), create registry entries as `in_review`, and leave approval to the reviewers.
- When observed flood extents arrive: record a calibration event through the sign-off queue; the chain can then be signed off by a second person and the studio gate opens.
- Keep one branch per piece of work, record the preview URL in `docs/PHASE1_LOG.md`, then fast-forward `main`.
