// Google Health (Fitbit) integration: token handling, data fetches and saves.
// Google retired the Fitbit Web API on 2026-11-02; Fitbit data is now read
// through the Google Health API with Google OAuth.
import {
  buildSleepFilter,
  buildStepsRollupBody,
  chunkDateRange,
  GOOGLE_HEALTH_REDIRECT_URI,
  type GrantedPermissions,
  isDateString,
  mapDailySteps,
  mapSleepNights,
  parseGrantedPermissions,
  type SleepNight,
} from "./google-health-core.ts";

export * from "./google-health-core.ts";

/** Kept as "fitbit" so step and sleep history, labels and source priority stay continuous. */
export const PROVIDER = "fitbit";
const SLEEP_PRIORITY = 80;
const API_BASE = "https://health.googleapis.com/v4/users/me/dataTypes";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const RECONNECT_MESSAGE = "Fitbit needs to be reconnected.";

export class ReconnectRequiredError extends Error {
  constructor(message = RECONNECT_MESSAGE) {
    super(message);
    this.name = "ReconnectRequiredError";
  }
}

export class GoogleHealthApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "GoogleHealthApiError";
    this.status = status;
    this.code = code;
  }
}

export function getGoogleHealthConfig() {
  const clientId = Deno.env.get("GOOGLE_HEALTH_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_HEALTH_CLIENT_SECRET");
  const stateSecret = Deno.env.get("HEALTH_OAUTH_STATE_SECRET");
  if (!clientId || !clientSecret || !stateSecret) return null;
  return { clientId, clientSecret, stateSecret };
}

/* ───────────── Tokens ───────────── */

export async function exchangeCode(code: string, clientId: string, clientSecret: string) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: GOOGLE_HEALTH_REDIRECT_URI,
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && !!data.access_token, data };
}

export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
  } catch (err) {
    console.error("[google-health] revoke failed:", (err as Error).message);
  }
}

export async function markReconnectRequired(supabase: any, clientId: string, message = RECONNECT_MESSAGE) {
  const { error } = await supabase
    .from("wearable_connections")
    .update({ sync_status: "reconnect_required", error_message: message, updated_at: new Date().toISOString() })
    .eq("client_id", clientId)
    .eq("provider", PROVIDER);
  if (error) console.error("[google-health] could not mark reconnect:", error.message);
}

/** Returns a usable access token, refreshing it with Google when it is about to expire. */
export async function getAccessToken(
  supabase: any,
  clientId: string,
): Promise<{ token: string; permissions: GrantedPermissions }> {
  const config = getGoogleHealthConfig();
  if (!config) throw new Error("Fitbit is not configured");

  const { data: row, error } = await supabase
    .from("wearable_tokens")
    .select("access_token, refresh_token, token_expires_at, granted_scopes")
    .eq("client_id", clientId)
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (error) throw new Error(`Could not read connection: ${error.message}`);
  if (!row) throw new ReconnectRequiredError();

  const permissions = parseGrantedPermissions(row.granted_scopes);
  const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
  if (expiresAt - Date.now() > 2 * 60 * 1000) return { token: row.access_token, permissions };

  if (!row.refresh_token) {
    await markReconnectRequired(supabase, clientId);
    throw new ReconnectRequiredError();
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: row.refresh_token,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data.access_token) {
    console.error("[google-health] token refresh failed:", res.status, data?.error);
    // invalid_grant: the client revoked access or the grant expired. Anything else may be temporary.
    if (data?.error === "invalid_grant") {
      await markReconnectRequired(supabase, clientId);
      throw new ReconnectRequiredError();
    }
    throw new Error("Could not refresh the Fitbit connection. Try again shortly.");
  }

  const { error: saveErr } = await supabase
    .from("wearable_tokens")
    .update({
      access_token: data.access_token,
      refresh_token: data.refresh_token || row.refresh_token,
      token_expires_at: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("client_id", clientId)
    .eq("provider", PROVIDER);
  if (saveErr) console.error("[google-health] could not save refreshed token:", saveErr.message);

  return { token: data.access_token, permissions };
}

/* ───────────── Data fetches ───────────── */

async function googleJson(token: string, url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data?.error?.status || String(res.status);
    const message = data?.error?.message || `Google Health request failed (${res.status})`;
    console.error("[google-health] API error:", res.status, code, message);
    throw new GoogleHealthApiError(res.status, code, message);
  }
  return data;
}

export async function fetchSteps(token: string, start: string, end: string) {
  const all: Array<{ date: string; steps: number }> = [];
  for (const chunk of chunkDateRange(start, end, 90)) {
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const data = await googleJson(token, `${API_BASE}/steps/dataPoints:dailyRollUp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildStepsRollupBody(chunk.start, chunk.end, pageToken)),
      });
      all.push(...mapDailySteps(data));
      pageToken = data.nextPageToken || undefined;
      pages++;
    } while (pageToken && pages < 10);
  }
  return all;
}

export async function fetchSleep(token: string, start: string, end: string): Promise<SleepNight[]> {
  const points: any[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const params = new URLSearchParams({ filter: buildSleepFilter(start, end), pageSize: "25" });
    if (pageToken) params.set("pageToken", pageToken);
    const data = await googleJson(token, `${API_BASE}/sleep/dataPoints:reconcile?${params.toString()}`);
    points.push(...(data.dataPoints ?? []));
    pageToken = data.nextPageToken || undefined;
    pages++;
  } while (pageToken && pages < 20);
  return mapSleepNights({ dataPoints: points });
}

/* ───────────── Saves ───────────── */

export async function saveSteps(supabase: any, clientId: string, metrics: Array<{ date: string; steps: number }>) {
  if (metrics.length === 0) return;
  const now = new Date().toISOString();

  const { error } = await supabase.from("client_health_metrics").upsert(
    metrics.map((m) => ({
      client_id: clientId,
      metric_type: "steps",
      value: m.steps,
      recorded_date: m.date,
      provider: PROVIDER,
      created_at: now,
    })),
    { onConflict: "client_id,metric_type,recorded_date,provider" },
  );
  if (error) throw new Error(`Could not save steps: ${error.message}`);

  const { error: dhmErr } = await supabase.from("daily_health_metrics").upsert(
    metrics.map((m) => ({
      user_id: clientId,
      metric_date: m.date,
      steps: m.steps,
      source: PROVIDER,
      synced_at: now,
    })),
    { onConflict: "user_id,metric_date" },
  );
  if (dhmErr) throw new Error(`Could not save daily steps: ${dhmErr.message}`);
}

/** Saves nights without overwriting a night that came from a higher-priority source (Apple Health). */
export async function saveSleepNights(supabase: any, clientId: string, nights: SleepNight[]): Promise<number> {
  if (nights.length === 0) return 0;

  const { data: existing, error: readErr } = await supabase
    .from("sleep_logs")
    .select("sleep_date, source_priority")
    .eq("client_id", clientId)
    .in("sleep_date", nights.map((n) => n.date));
  if (readErr) throw new Error(`Could not read sleep: ${readErr.message}`);

  const blocked = new Set(
    (existing ?? [])
      .filter((r: any) => (r.source_priority ?? 0) > SLEEP_PRIORITY)
      .map((r: any) => r.sleep_date),
  );
  const rows = nights
    .filter((n) => !blocked.has(n.date))
    .map((n) => ({
      client_id: clientId,
      sleep_date: n.date,
      total_minutes: n.total_minutes,
      in_bed_minutes: n.in_bed_minutes ?? null,
      asleep_minutes: n.asleep_minutes ?? n.total_minutes,
      deep_minutes: n.deep_minutes ?? null,
      rem_minutes: n.rem_minutes ?? null,
      light_minutes: n.light_minutes ?? null,
      awake_minutes: n.awake_minutes ?? null,
      bedtime_at: n.bedtime_at ?? null,
      wake_at: n.wake_at ?? null,
      source: PROVIDER,
      source_priority: SLEEP_PRIORITY,
      synced_at: new Date().toISOString(),
    }));
  if (rows.length === 0) return 0;

  const { error } = await supabase.from("sleep_logs").upsert(rows, { onConflict: "client_id,sleep_date" });
  if (error) throw new Error(`Could not save sleep: ${error.message}`);
  return rows.length;
}

/* ───────────── Sync ───────────── */

export interface SyncBody {
  success: boolean;
  records_synced?: number;
  nights_synced?: number;
  /** Data the client did not allow when connecting: "steps" and/or "sleep". */
  missing?: string[];
  reconnect_required?: boolean;
  error?: string;
}

/**
 * Syncs Fitbit steps and/or sleep for an inclusive local-date range.
 * Always answers 200 for outcomes the app should explain to the client
 * (reconnect needed, a permission that was not granted).
 */
export async function runGoogleHealthSync(
  supabase: any,
  clientId: string,
  start: unknown,
  end: unknown,
  what: { steps: boolean; sleep: boolean },
): Promise<{ status: number; body: SyncBody }> {
  if (!isDateString(start) || !isDateString(end) || start > end) {
    return { status: 400, body: { success: false, error: "start_date and end_date must be YYYY-MM-DD" } };
  }

  let token: string;
  let permissions: GrantedPermissions;
  try {
    ({ token, permissions } = await getAccessToken(supabase, clientId));
  } catch (err) {
    if (err instanceof ReconnectRequiredError) {
      return { status: 200, body: { success: false, reconnect_required: true, error: RECONNECT_MESSAGE } };
    }
    throw err;
  }

  const missing: string[] = [];
  let records = 0;
  let nights = 0;

  const run = async (kind: "steps" | "sleep", fn: () => Promise<void>) => {
    if (!permissions[kind]) {
      missing.push(kind);
      return;
    }
    try {
      await fn();
    } catch (err) {
      // Google says this data was not shared with us: report it instead of failing the whole sync.
      if (err instanceof GoogleHealthApiError && err.status === 403) {
        missing.push(kind);
        return;
      }
      throw err;
    }
  };

  try {
    if (what.steps) {
      await run("steps", async () => {
        const metrics = await fetchSteps(token, start, end);
        await saveSteps(supabase, clientId, metrics);
        records = metrics.length;
      });
    }
    if (what.sleep) {
      await run("sleep", async () => {
        nights = await saveSleepNights(supabase, clientId, await fetchSleep(token, start, end));
      });
    }
  } catch (err) {
    if (err instanceof GoogleHealthApiError && err.status === 401) {
      await markReconnectRequired(supabase, clientId);
      return { status: 200, body: { success: false, reconnect_required: true, error: RECONNECT_MESSAGE } };
    }
    const message = (err as Error).message || "Sync failed";
    await supabase
      .from("wearable_connections")
      .update({ error_message: message, updated_at: new Date().toISOString() })
      .eq("client_id", clientId)
      .eq("provider", PROVIDER);
    throw err;
  }

  const { error: statusErr } = await supabase
    .from("wearable_connections")
    .update({ last_synced_at: new Date().toISOString(), sync_status: "connected", error_message: null })
    .eq("client_id", clientId)
    .eq("provider", PROVIDER);
  if (statusErr) console.error("[google-health] could not update sync status:", statusErr.message);

  return { status: 200, body: { success: true, records_synced: records, nights_synced: nights, missing } };
}
