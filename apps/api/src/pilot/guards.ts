/**
 * Guards for a site anyone can open: only the studio's own pages may write, no response carries a person's e-mail
 * address, internal status codes leave in plain words, and new model runs are limited per visitor.
 */
import type { Context, MiddlewareHandler } from "hono";
import { realUser } from "../auth";

const hostOf = (c: Context) => c.req.header("x-forwarded-host") ?? c.req.header("host") ?? new URL(c.req.url).host;

/** The studio's own address (whichever deployment answers), the project's Vercel addresses, and localhost during development. */
export function isAllowedOrigin(origin: string | undefined, c: Context): boolean {
  if (!origin) return false;
  let u: URL;
  try { u = new URL(origin); } catch { return false; }
  if (u.host === hostOf(c)) return true;
  const own = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean);
  if (own.includes(u.host)) return true;
  return !process.env.VERCEL && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
}

export function rejectForeignWrites(): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header("origin");
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && ((origin && !isAllowedOrigin(origin, c)) || (!origin && c.req.header("sec-fetch-site") === "cross-site"))) return c.json({ error: "Changes can only be made from the studio itself.", code: "foreign_origin" }, 403);
    await next();
  };
}

/** a real address: something@host.tld ("x@1" version ids and the port author have no dot-ending and stay) */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** stored code -> what leaves the API; `inbound` maps it back */
const CODES: [string, string][] = [["placeholder_needs_calibration", "modelling_assumption"], ["uncalibrated", "no_event_recorded"]];

export const cleanText = (s: string): string => CODES.reduce((t, [a, b]) => t.replaceAll(a, b), s).replace(EMAIL, "Resilience Studio team");
export function inbound<T>(v: T): T {
  const s = JSON.stringify(v);
  return s === undefined ? v : (JSON.parse(CODES.reduce((t, [a, b]) => t.replaceAll(`"${b}"`, `"${a}"`), s)) as T);
}

export function cleanResponses(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    // the user list and the signed-in person's own record are for that person only
    if (c.req.path.startsWith("/api/auth") && realUser(c)) return;
    if (!(c.res.headers.get("content-type") ?? "").includes("json")) return;
    const text = await c.res.text();
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    c.res = new Response(cleanText(text), { status: c.res.status, headers });
  };
}

/* ---------------------------------------------------------------- run limits */

export interface Limits { perVisitorMinute: number; perVisitorHour: number; overallMinute: number }
/** A run takes a fifth of a second. A room of people behind one office address counts as one visitor. */
export const RUN_LIMITS: Limits = { perVisitorMinute: 120, perVisitorHour: 1500, overallMinute: 300 };

export class RunLimiter {
  private hits = new Map<string, number[]>();
  constructor(private limits: Limits = RUN_LIMITS) {}
  /** Count one new run; a sentence for the visitor when they have to wait. */
  take(visitor: string, now = Date.now()): string | null {
    const recent = (k: string, ms: number) => (this.hits.get(k) ?? []).filter((t) => now - t < ms);
    const mine = recent(visitor, 3_600_000), all = recent("*", 60_000);
    if (mine.filter((t) => now - t < 60_000).length >= this.limits.perVisitorMinute) return "You are exploring faster than the model can run. Please wait a minute; the last result stays on screen.";
    if (mine.length >= this.limits.perVisitorHour) return "You have reached this hour's limit for new model runs. Results that are already worked out stay available.";
    if (all.length >= this.limits.overallMinute) return "Many people are using the studio right now. Please try again in a minute.";
    this.hits.set(visitor, [...mine, now]);
    this.hits.set("*", [...all, now]);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < 3_600_000)) this.hits.delete(k);
    return null;
  }
}
export const visitorOf = (c: Context): string => (c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for") ?? "local").split(",")[0].trim();
