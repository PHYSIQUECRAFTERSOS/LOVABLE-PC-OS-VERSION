// Starts the Fitbit connection. Fitbit data is read through the Google Health
// API (Google retired the Fitbit Web API on 2026-11-02), so this sends the
// client to Google sign-in.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { requireAuthenticatedUser } from "../_shared/auth-utils.ts";
import {
  getGoogleHealthConfig,
  GOOGLE_HEALTH_REDIRECT_URI,
  GOOGLE_HEALTH_SCOPE_SLEEP,
  GOOGLE_HEALTH_SCOPE_STEPS,
  signState,
} from "../_shared/google-health.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = await requireAuthenticatedUser(req);
    if ("error" in auth) return json({ error: auth.error }, auth.status);

    const config = getGoogleHealthConfig();
    // 200 so the app can show a friendly "not available yet" message.
    if (!config) return json({ error: "not_configured" });

    const state = await signState(auth.user.id, config.stateSecret);
    const params = new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: GOOGLE_HEALTH_REDIRECT_URI,
      scope: `${GOOGLE_HEALTH_SCOPE_STEPS} ${GOOGLE_HEALTH_SCOPE_SLEEP}`,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
      state,
    });

    return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  } catch (err) {
    console.error("[fitbit-auth-start]", (err as Error).message);
    return json({ error: "Could not start the Fitbit connection" }, 500);
  }
});
