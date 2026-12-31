/**
 * Click-through of the whole pilot in a browser, against a running API. Starts at the opening view and uses every kind of
 * control; fails on a page error, a failed API call, a missing result, or wording the studio must not show.
 *   (cd apps/api && PORT=3100 npx tsx src/dev.ts) & (cd apps/studio && API_PROXY=http://localhost:3100 npx vite) &
 *   pnpm --filter @resilience/studio smoke            # SMOKE_URL to point it elsewhere, SMOKE_READONLY=1 to leave edits out
 * Screenshots land in tests/smoke-output/ (git-ignored).
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.SMOKE_URL ?? "http://localhost:5173";
const READONLY = process.env.SMOKE_READONLY === "1";
const OUT = "tests/smoke-output";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
const IGNORE = /Failed to load resource|AJAXError|net::ERR|WebGL|GPU stall/i;
let where = "start";
page.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`${where}: console ${m.text().slice(0, 300)}`); });
page.on("pageerror", (e) => problems.push(`${where}: ${e}`));
page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400) problems.push(`${where}: ${r.status()} ${r.url()}`); });
const WORDS = /dummy|\btest(s|ing)?\b|\bsample|placeholder|unsigned|awaiting|uncalibrated|not yet modelled|not modelled|sign in|ask the studio|\bward\b|undefined|\bNaN\b|\[object/i;

const settle = async () => { await page.waitForTimeout(350); await page.waitForFunction(() => !document.querySelector(".updating.is-on"), null, { timeout: 30000 }); await page.waitForTimeout(100); };
const check = async (name, shot = true) => {
  await settle();
  const text = await page.evaluate(() => document.body.innerText + " " + [...document.querySelectorAll("[title],[placeholder],[aria-label]")].map((e) => [e.getAttribute("title"), e.getAttribute("placeholder"), e.getAttribute("aria-label")].join(" ")).join(" "));
  const bad = text.match(WORDS);
  if (bad) problems.push(`${where}/${name}: shows "${text.slice(Math.max(0, bad.index - 40), bad.index + 50).replace(/\s+/g, " ")}"`);
  if (await page.locator(".updating-error, .notice-error").count()) problems.push(`${where}/${name}: ${await page.locator(".updating-error, .notice-error").first().innerText()}`);
  const off = await page.locator("button:disabled, select:disabled, input:disabled").count();
  if (off) problems.push(`${where}/${name}: ${off} greyed-out controls: ${await page.locator("button:disabled, select:disabled, input:disabled").first().evaluate((e) => e.outerHTML.slice(0, 120))}`);
  if (shot) await page.screenshot({ path: `${OUT}/${where}-${name}.png` });
};
const go = async (name, path) => { where = name; await page.goto(BASE + path); await page.locator("h1").first().waitFor(); };
const expect = (ok, what) => { if (!ok) problems.push(`${where}: ${what}`); };
const card = () => page.locator(".st-card").innerText();

/** every hazard, chance, year, pathway and switch of the shared picker */
async function scenarioControls() {
  const picker = page.getByTestId("scenario-picker");
  for (const h of ["surge", "flood", "compound", "slr", "landslide", "rain"]) { await picker.locator("#sp-hazard").selectOption(h); await check(`hazard-${h}`, false); }
  const seen = new Set();
  for (const r of ["Yearly", "1-in-10", "1-in-100", "1-in-50"]) { await picker.getByRole("button", { name: r, exact: true }).click(); await settle(); seen.add(await card()); }
  expect(seen.size === 4, "the chance of the event does not change the card");
  await picker.locator("#sp-year").fill("2100"); await settle();
  await picker.locator("#sp-pathway").selectOption("ssp585"); await settle();
  for (const m of ["stopped", "before_2023", "working"]) { await picker.locator("#sp-mala").selectOption(m); await settle(); }
  await picker.locator("#sp-hazard").selectOption("surge");
  await picker.getByRole("button", { name: "Failed" }).click(); await check("bunds-failed", false);
  await picker.getByRole("button", { name: "Holding" }).click(); await settle();
}
const toggleLayers = async () => { for (const c of await page.locator(".st-rail input[type=checkbox]").all()) { const was = await c.isChecked(); await c.click(); await page.waitForTimeout(250); if (was) await c.click(); } };

try {
  await go("city", "/");
  await page.waitForURL("**/risk/city**");
  await check("opening");
  expect(/St Inez/.test(await card()), "no neighbourhood list");
  await toggleLayers(); await check("all-layers");
  for (const s of ["Hazard", "People", "Vulnerable", "Risk"]) await page.getByRole("group", { name: "Shade neighbourhoods by" }).getByRole("button", { name: s }).click();
  await scenarioControls();
  await page.locator(".ranked-btn").nth(1).click(); await settle();
  await page.locator(".st-cta").click(); await page.waitForURL("**/risk/neighbourhood**"); where = "neighbourhood"; await check("opened");

  await go("neighbourhood", "/risk/neighbourhood?hazard=rain&chance=50&year=2050&pathway=ssp245&place=mala");
  await check("mala");
  await page.getByRole("button", { name: "See it with the pumps stopped" }).click(); await check("mala-stopped");
  expect(!/0 \(0%\)/.test(await card()), "Mala stays dry with its pumps stopped");
  await toggleLayers(); await check("layers", false);
  await page.locator(".map-label-zone", { hasText: "Fontainhas" }).click(); await settle();
  expect(/Fontainhas/.test(await card()), "a neighbourhood label does not open its card");

  await go("state", "/risk/state");
  for (const m of ["Hazard only", "People exposed", "Model coverage", "Combined risk"]) { await page.getByLabel(m).check(); await check(m.split(" ")[0].toLowerCase()); }
  await page.locator(".ranked-btn", { hasText: "Salcete" }).click(); await check("taluka");
  await page.getByRole("button", { name: "Back to all of Goa" }).click();
  await page.getByLabel("Beaches losing or gaining sand").check(); await check("beaches");
  await page.getByLabel("Cyclone tracks since 1980").check(); await check("cyclones");
  await page.locator(".st-map").click({ position: { x: 400, y: 300 } });
  await page.getByRole("group", { name: "Scale" }).getByText("City").click(); await page.waitForURL("**/risk/city**");

  await go("solutions", "/solutions?hazard=rain&chance=50&year=2050&pathway=ssp245");
  await settle();
  for (const p of ["City drainage", "Living shoreline", "Walls and gates", "Combined"]) { await page.locator(".pkg", { hasText: p }).first().click(); await check(p.split(" ")[0].toLowerCase()); expect((await page.locator(".placed").count()) > 4, `${p} places nothing`); }
  await page.getByRole("button", { name: "Clear all" }).click(); await settle();
  for (const f of ["Nature-based", "Nature and engineering", "Engineered", "All"]) await page.locator(".chip-filter", { hasText: new RegExp(`^${f}$`) }).click();
  const n = await page.locator(".sol-card").count();
  expect(n === 14, `${n} solutions in the catalogue`);
  for (let i = 0; i < n; i++) {
    const c = page.locator(".sol-card").nth(i);
    await c.locator(".sol-card-btn").click();
    await c.getByRole("button", { name: "Add at a suggested spot" }).click();
    await page.waitForFunction((k) => document.querySelectorAll(".placed").length > k, i, { timeout: 8000 }).catch(() => problems.push(`solutions: card ${i} was not placed`));
    await settle();
    for (const s of await page.locator(".placed.is-open input[type=range]").all()) { await s.evaluate((e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(e, e.max); e.dispatchEvent(new Event("input", { bubbles: true })); }); }
    await settle();
  }
  await check("all-fourteen");
  await page.getByRole("button", { name: "Clear all" }).click();
  await page.getByTestId("scenario-picker").locator("#sp-hazard").selectOption("surge");
  await page.locator(".sol-card", { hasText: "Mangroves" }).first().locator(".sol-card-btn").click();
  await page.getByRole("button", { name: "Add on both banks" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".placed").length === 2); await check("mangroves-both-banks");
  const grown = await card();
  await page.locator(".placed.is-open").getByRole("button", { name: "New" }).click(); await settle();
  expect((await card()) !== grown, "young mangroves do the same as mature ones");
  const box = await page.locator(".st-map-canvas").boundingBox();
  await page.mouse.click(box.x + box.width * 0.72, box.y + box.height * 0.42);
  await page.waitForFunction(() => document.querySelectorAll(".placed").length === 3).catch(() => problems.push("solutions: clicking the map adds nothing"));
  await check("map-click");
  await page.locator(".placed .link-btn").first().click(); await settle();
  await page.locator(".fit-btn").first().click(); await page.waitForURL("**/policy**"); await page.goBack(); await settle();
  expect((await page.locator(".placed").count()) === 2, "going back loses the solutions");
  await page.getByRole("button", { name: /Compare on the map/ }).click();

  where = "scenarios"; await page.waitForURL("**/scenarios**"); await check("mine");
  for (const v of ["none", "pkg:city_drainage", "pkg:walls_gates", "pkg:combined", "lost:mangroves", "lost:khazans", "pkg:living_shoreline"]) { await page.locator("#side-b").selectOption(v); await check(v.replace(":", "-"), v !== "none"); }
  await page.locator("#side-a").selectOption("pkg:living_shoreline"); await settle();
  expect(await page.getByText("A and B are the same").count(), "no warning when both sides match");
  await page.locator("#side-a").selectOption("none"); await page.getByRole("button", { name: "Swap A and B" }).click(); await settle();
  const h = await page.locator(".swipe-handle").boundingBox();
  await page.mouse.move(h.x, h.y + 408); await page.mouse.down(); await page.mouse.move(h.x - 200, h.y + 408); await page.mouse.up();
  if (!READONLY) {
    await page.getByLabel("Name for this comparison").fill("Shore against nothing"); await page.getByRole("button", { name: "Save comparison" }).click();
    await page.locator(".saved-name", { hasText: "Shore against nothing" }).waitFor();
    await page.getByRole("button", { name: "Swap A and B" }).click(); await settle();
    await page.locator(".saved-name").first().click(); await settle();
    expect((await page.locator("#side-a").inputValue()) === "pkg:living_shoreline", "a saved comparison does not reopen as saved");
    await page.getByRole("button", { name: "Rename" }).first().click(); await page.getByLabel("New name").fill("Shoreline first"); await page.locator(".saved form button").click();
    await page.locator(".saved-name", { hasText: "Shoreline first" }).waitFor(); await check("saved");
    await page.getByRole("button", { name: "Delete", exact: true }).first().click(); await page.getByRole("button", { name: "Delete for everyone" }).click(); await page.waitForTimeout(600);
  }
  await page.getByRole("link", { name: /Make a brief/ }).click(); where = "brief"; await page.waitForURL("**/brief**"); await check("brief");
  expect(await page.getByRole("button", { name: /Print/ }).count(), "no print button");

  await go("policy", "/policy"); await check("board");
  const cells = page.locator(".pm-cell"), cn = await cells.count();
  expect(cn === 36, `${cn} policy cells`);
  const heads = new Set();
  for (let i = 0; i < cn; i++) { await cells.nth(i).click(); heads.add(await card()); }
  expect(heads.size === 36, "policy cells share a card");
  for (const s of await page.locator(".stat-btn").all()) { await s.click(); await s.click(); }
  for (let i = 0; i < 6; i++) { await cells.nth(i * 6).click(); await page.getByRole("button", { name: /Open the scenario/ }).click(); await page.waitForURL("**/scenarios**"); await check(`from-policy-${i}`, false); await page.goBack(); await page.locator(".pm-cell").first().waitFor(); }
  await page.getByRole("button", { name: "Export a brief" }).click(); await page.waitForURL("**/brief**"); await check("brief-from-policy", false);

  where = "admin"; await page.goto(BASE + "/risk/city"); await page.getByRole("link", { name: "Admin" }).click(); await page.waitForURL("**/admin/registry");
  await page.locator(".table tbody tr.is-link").first().waitFor(); await check("registry");
  await page.locator(".table tbody tr.is-link").first().click(); await page.waitForTimeout(800); await check("entry");
  for (const [n2, p] of [["runs", "/admin/runs"], ["models", "/admin/models"], ["library", "/admin/library"], ["review", "/admin/sign-off"]]) {
    await page.goto(BASE + p); await page.locator(".table tbody tr").first().waitFor(); await page.waitForTimeout(800); await check(n2);
    const row = page.locator(".table tbody tr.is-link").first();
    if (n2 !== "library" && (await row.count())) { await row.click(); await page.waitForTimeout(900); await check(`${n2}-open`); }
  }
  await page.goto(BASE + "/admin/library"); await page.locator(".table button").first().click(); await page.waitForURL("**/admin/runs/**"); await page.waitForTimeout(800); await check("library-run");
  if (!READONLY) {
    await page.goto(BASE + "/admin/runs"); await page.getByRole("button", { name: "New run" }).click(); await page.locator("#nr-solution option", { hasText: "Living shoreline" }).waitFor({ state: "attached" }); await page.locator("#nr-solution").selectOption({ label: "Living shoreline" }); await page.getByRole("button", { name: "Run the chain" }).click();
    await page.waitForURL("**/admin/runs/run_**"); await page.waitForTimeout(800); await check("new-run");
    await page.goto(BASE + "/admin/sign-off"); await page.locator(".table tbody tr").first().waitFor(); await page.waitForTimeout(600);
    const accept = page.getByRole("button", { name: "Accept", exact: true });
    if (!(await accept.count())) await page.locator(".table tbody tr").first().click();
    await accept.first().click(); await page.locator(".notice-ok").waitFor(); await check("accepted");
    await page.getByRole("button", { name: "Reset to baseline" }).click(); await check("reset-ask"); await page.getByRole("button", { name: "Keep the changes" }).click();
    await page.getByRole("button", { name: "Reset to baseline" }).click(); await page.locator(".dialog .btn-primary").click(); await page.waitForURL("**/admin/registry"); await page.waitForTimeout(800);
  }
} catch (e) {
  problems.push(`${where}: stopped: ${String(e).split("\n").slice(0, 4).join(" ")}`);
  await page.screenshot({ path: `${OUT}/stopped.png` });
}
await browser.close();
if (problems.length) { console.error(`${problems.length} problems:\n` + [...new Set(problems)].join("\n")); process.exit(1); }
console.log("click-through passed");
