// Disconnects Fitbit: withdraws the Google grant and removes the stored keys.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { requireAuthenticatedUser } from "../_shared/auth-utils.ts";
import { PROVIDER, revokeGoogleToken } from "../_shared/google-health.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = await requireAuthenticatedUser(req);
    if ("error" in auth) return json({ error: auth.error }, auth.status);
    const userId = auth.user.id as string;

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: row, error: readErr } = await supabase
      .from("wearable_tokens")
      .select("access_token, refresh_token")
      .eq("client_id", userId)
      .eq("provider", PROVIDER)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);

    if (row) await revokeGoogleToken(row.refresh_token || row.access_token);

    const { error: tokenErr } = await supabase
      .from("wearable_tokens")
      .delete()
      .eq("client_id", userId)
      .eq("provider", PROVIDER);
    if (tokenErr) throw new Error(tokenErr.message);

    const { error: connErr } = await supabase
      .from("wearable_connections")
      .delete()
      .eq("client_id", userId)
      .eq("provider", PROVIDER);
    if (connErr) throw new Error(connErr.message);

    return json({ success: true });
  } catch (err) {
    console.error("[fitbit-disconnect]", (err as Error).message);
    return json({ error: "Could not disconnect Fitbit" }, 500);
  }
});
