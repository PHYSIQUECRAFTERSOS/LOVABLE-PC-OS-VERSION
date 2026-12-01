import { requireAuthenticatedUser } from "./auth-utils.ts";

type AccessResult = { ok: true } | { ok: false; status: number; error: string };

/**
 * Who may sync or read a client's wearable data: the backend itself (scheduled
 * jobs), the client, their assigned coach, or an admin.
 */
export async function authorizeClientAccess(req: Request, supabase: any, clientId: string): Promise<AccessResult> {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authHeader = req.headers.get("Authorization");
  if (serviceKey && authHeader === `Bearer ${serviceKey}`) return { ok: true };

  const auth = await requireAuthenticatedUser(req);
  if ("error" in auth) return { ok: false, status: auth.status, error: auth.error };
  const userId = auth.user.id as string;
  if (userId === clientId) return { ok: true };

  const [{ data: adminRole }, { data: coachLink }] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    supabase.from("coach_clients").select("id").eq("coach_id", userId).eq("client_id", clientId).limit(1).maybeSingle(),
  ]);
  if (adminRole || coachLink) return { ok: true };

  return { ok: false, status: 403, error: "Forbidden" };
}
