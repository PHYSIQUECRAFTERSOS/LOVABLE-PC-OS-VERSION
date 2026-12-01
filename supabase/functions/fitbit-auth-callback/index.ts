// Finishes the Fitbit (Google Health) connection.
// Called by the public /health-connect/callback page, which may be open in the
// phone's browser where the client is not signed in to the app. The caller is
// identified by the signed, short-lived state token created in fitbit-auth-start.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import {
  addDays,
  exchangeCode,
  getGoogleHealthConfig,
  parseGrantedPermissions,
  PROVIDER,
  revokeGoogleToken,
  runGoogleHealthSync,
  verifyState,
} from "../_shared/google-health.ts";

const BodySchema = z.object({
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(2048),
});

const INITIAL_SYNC_DAYS = 30;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const { code, state } = parsed.data;

    const config = getGoogleHealthConfig();
    if (!config) return json({ success: false, error: "not_configured" });

    const verified = await verifyState(state, config.stateSecret);
    if (!verified.ok) {
      return json({ success: false, error: verified.reason === "expired" ? "link_expired" : "invalid_link" });
    }
    const userId = verified.userId;

    const exchange = await exchangeCode(code, config.clientId, config.clientSecret);
    if (!exchange.ok) {
      console.error("[fitbit-auth-callback] code exchange failed:", exchange.data?.error, exchange.data?.error_description);
      return json({ success: false, error: "exchange_failed" });
    }
    const tokenData = exchange.data;
    const scopes = String(tokenData.scope ?? "").split(/\s+/).filter(Boolean);
    const granted = parseGrantedPermissions(scopes);

    if (!granted.steps && !granted.sleep) {
      await revokeGoogleToken(tokenData.access_token);
      return json({ success: false, error: "no_permissions" });
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const now = new Date().toISOString();

    const tokenRow: Record<string, unknown> = {
      client_id: userId,
      provider: PROVIDER,
      access_token: tokenData.access_token,
      token_expires_at: new Date(Date.now() + (tokenData.expires_in ?? 3600) * 1000).toISOString(),
      granted_scopes: scopes,
      updated_at: now,
    };
    // Only overwrite the long-lived key when Google sends a new one.
    if (tokenData.refresh_token) tokenRow.refresh_token = tokenData.refresh_token;

    const { error: tokenErr } = await supabase
      .from("wearable_tokens")
      .upsert(tokenRow, { onConflict: "client_id,provider" });
    if (tokenErr) {
      console.error("[fitbit-auth-callback] could not store connection:", tokenErr.message);
      return json({ success: false, error: "store_failed" });
    }

    const { error: connErr } = await supabase.from("wearable_connections").upsert(
      {
        client_id: userId,
        provider: PROVIDER,
        access_token: null,
        refresh_token: null,
        token_expires_at: null,
        sync_status: "connected",
        error_message: null,
        updated_at: now,
      },
      { onConflict: "client_id,provider" },
    );
    if (connErr) {
      console.error("[fitbit-auth-callback] could not store status:", connErr.message);
      return json({ success: false, error: "store_failed" });
    }

    // First sync. The server does not know the client's time zone, so the range
    // ends tomorrow (UTC): Google groups by the client's own calendar day.
    let synced = { steps: 0, nights: 0 };
    try {
      const todayUtc = now.slice(0, 10);
      const result = await runGoogleHealthSync(
        supabase,
        userId,
        addDays(todayUtc, -INITIAL_SYNC_DAYS),
        addDays(todayUtc, 1),
        { steps: true, sleep: true },
      );
      synced = { steps: result.body.records_synced ?? 0, nights: result.body.nights_synced ?? 0 };
    } catch (err) {
      console.error("[fitbit-auth-callback] initial sync failed (connection kept):", (err as Error).message);
    }

    return json({ success: true, granted, synced });
  } catch (err) {
    console.error("[fitbit-auth-callback]", (err as Error).message);
    return json({ success: false, error: "unexpected" }, 500);
  }
});
