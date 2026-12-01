// Pure helpers for the Google Health (Fitbit) integration.
// No Deno or npm imports here on purpose: this file is also imported by the
// Vitest suite in src/test/googleHealth.test.ts.

export const GOOGLE_HEALTH_SCOPE_STEPS =
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
export const GOOGLE_HEALTH_SCOPE_SLEEP =
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly";

/** Must match the return address registered on the Google sign-in client exactly. */
export const GOOGLE_HEALTH_REDIRECT_URI =
  "https://app.physiquecrafters.com/health-connect/callback";

export const STATE_TTL_SECONDS = 10 * 60;

export interface GrantedPermissions {
  steps: boolean;
  sleep: boolean;
}

export interface SleepNight {
  date: string;
  total_minutes: number;
  in_bed_minutes?: number;
  asleep_minutes?: number;
  deep_minutes?: number;
  rem_minutes?: number;
  light_minutes?: number;
  awake_minutes?: number;
  bedtime_at?: string | null;
  wake_at?: string | null;
}

/* ───────────── Signed connect token (OAuth state) ───────────── */

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Builds a short-lived, tamper-proof token that ties the Google sign-in to one client. */
export async function signState(
  userId: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<string> {
  if (!secret) throw new Error("Missing state secret");
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(12)));
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({ uid: userId, exp: Math.floor(nowMs / 1000) + STATE_TTL_SECONDS, n: nonce }),
    ),
  );
  const sig = toBase64Url(await hmac(secret, payload));
  return `${payload}.${sig}`;
}

export type StateResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export async function verifyState(
  state: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<StateResult> {
  if (!secret || typeof state !== "string") return { ok: false, reason: "malformed" };
  const parts = state.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  const [payload, sig] = parts;

  let given: Uint8Array;
  try {
    given = fromBase64Url(sig);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const expected = await hmac(secret, payload);
  if (!timingSafeEqual(given, expected)) return { ok: false, reason: "bad_signature" };

  let parsed: { uid?: unknown; exp?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof parsed.uid !== "string" || typeof parsed.exp !== "number") {
    return { ok: false, reason: "malformed" };
  }
  if (parsed.exp * 1000 <= nowMs) return { ok: false, reason: "expired" };
  return { ok: true, userId: parsed.uid };
}

/* ───────────── Permissions ───────────── */

/** Reads the space-separated scope string Google returns and reports what the client allowed. */
export function parseGrantedPermissions(scope: string | string[] | null | undefined): GrantedPermissions {
  const list = Array.isArray(scope) ? scope : (scope ?? "").split(/\s+/).filter(Boolean);
  return {
    steps: list.includes(GOOGLE_HEALTH_SCOPE_STEPS),
    sleep: list.includes(GOOGLE_HEALTH_SCOPE_SLEEP),
  };
}

/* ───────────── Dates ───────────── */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value);
}

/** Calendar arithmetic on a plain YYYY-MM-DD value, with no time zone involved. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function civilDateToString(date: { year?: number; month?: number; day?: number } | undefined): string | null {
  if (!date || !date.year || !date.month || !date.day) return null;
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

function toCivil(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return { date: { year, month, day }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } };
}

/** Splits an inclusive date range into chunks no longer than Google's per-request limit. */
export function chunkDateRange(start: string, end: string, maxDays = 90): Array<{ start: string; end: string }> {
  const chunks: Array<{ start: string; end: string }> = [];
  let cursor = start;
  while (cursor <= end) {
    const chunkEnd = addDays(cursor, maxDays - 1);
    const last = chunkEnd < end ? chunkEnd : end;
    chunks.push({ start: cursor, end: last });
    cursor = addDays(last, 1);
  }
  return chunks;
}

/* ───────────── Steps ───────────── */

/** Request body for the daily step totals. Google's range end is exclusive, so it is the day after `end`. */
export function buildStepsRollupBody(start: string, end: string, pageToken?: string) {
  const body: Record<string, unknown> = {
    range: { start: toCivil(start), end: toCivil(addDays(end, 1)) },
    windowSizeDays: 1,
  };
  if (pageToken) body.pageToken = pageToken;
  return body;
}

/**
 * Maps Google's daily totals to one row per local calendar day.
 * Days the device was not worn come back without a steps value and are skipped,
 * so they never overwrite steps the client logged another way.
 */
export function mapDailySteps(response: any): Array<{ date: string; steps: number }> {
  const out: Array<{ date: string; steps: number }> = [];
  for (const point of response?.rollupDataPoints ?? []) {
    const date = civilDateToString(point?.civilStartTime?.date);
    const raw = point?.steps?.countSum;
    if (!date || raw === undefined || raw === null) continue;
    const steps = Number.parseInt(String(raw), 10);
    if (!Number.isFinite(steps) || steps < 0) continue;
    out.push({ date, steps });
  }
  return out;
}

/* ───────────── Sleep ───────────── */

export function buildSleepFilter(start: string, end: string): string {
  return `sleep.interval.civil_end_time >= "${start}" AND sleep.interval.civil_end_time < "${addDays(end, 1)}"`;
}

function parseOffsetSeconds(offset: unknown): number {
  if (typeof offset !== "string") return 0;
  const n = Number.parseFloat(offset.replace(/s$/, ""));
  return Number.isFinite(n) ? n : 0;
}

function toInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? n : undefined;
}

/** The client's local wake-up date for a sleep session. */
export function sleepWakeDate(interval: any): string | null {
  const civil = civilDateToString(interval?.civilEndTime?.date);
  if (civil) return civil;
  if (!interval?.endTime) return null;
  const endMs = Date.parse(interval.endTime);
  if (Number.isNaN(endMs)) return null;
  const localMs = endMs + parseOffsetSeconds(interval.endUtcOffset) * 1000;
  return new Date(localMs).toISOString().slice(0, 10);
}

/**
 * Maps Google's sleep sessions to one night per wake-up date.
 * When a day has several sessions (a nap plus the night), the main sleep wins,
 * then the longest one.
 */
export function mapSleepNights(response: any): SleepNight[] {
  const best = new Map<string, { night: SleepNight; main: boolean }>();

  for (const point of response?.dataPoints ?? []) {
    const sleep = point?.sleep;
    if (!sleep?.interval) continue;
    const date = sleepWakeDate(sleep.interval);
    if (!date) continue;

    const summary = sleep.summary ?? {};
    const stage = (type: string) =>
      toInt((summary.stagesSummary ?? []).find((s: any) => s?.type === type)?.minutes);

    const startMs = Date.parse(sleep.interval.startTime);
    const endMs = Date.parse(sleep.interval.endTime);
    const spanMinutes =
      Number.isNaN(startMs) || Number.isNaN(endMs) ? 0 : Math.max(0, Math.round((endMs - startMs) / 60000));

    const inBed = toInt(summary.minutesInSleepPeriod) ?? spanMinutes;
    const awake = toInt(summary.minutesAwake) ?? stage("AWAKE");
    const asleep = toInt(summary.minutesAsleep) ?? Math.max(0, inBed - (awake ?? 0));
    if (asleep <= 0 && inBed <= 0) continue;

    const night: SleepNight = {
      date,
      total_minutes: asleep,
      in_bed_minutes: inBed,
      asleep_minutes: asleep,
      deep_minutes: stage("DEEP"),
      rem_minutes: stage("REM"),
      light_minutes: stage("LIGHT"),
      awake_minutes: awake,
      bedtime_at: Number.isNaN(startMs) ? null : new Date(startMs).toISOString(),
      wake_at: Number.isNaN(endMs) ? null : new Date(endMs).toISOString(),
    };
    const main = sleep.metadata?.mainSleep === true;

    const current = best.get(date);
    const better =
      !current ||
      (main && !current.main) ||
      (main === current.main && night.total_minutes > current.night.total_minutes);
    if (better) best.set(date, { night, main });
  }

  return [...best.values()].map((v) => v.night).sort((a, b) => a.date.localeCompare(b.date));
}
