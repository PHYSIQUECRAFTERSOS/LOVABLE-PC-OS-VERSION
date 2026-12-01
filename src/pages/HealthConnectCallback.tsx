import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

interface CallbackResult {
  success: boolean;
  error?: string;
  granted?: { steps: boolean; sleep: boolean };
}

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "You cancelled the Fitbit connection. Nothing was shared.",
  link_expired: "This connection link expired. Go back to the app and tap Connect again.",
  no_permissions:
    "Nothing was shared, so there is nothing to sync. Tap Connect again and leave steps or sleep ticked.",
  not_configured: "Fitbit isn't available yet. Please try again later.",
};
const GENERIC_ERROR = "We couldn't finish connecting Fitbit. Go back to the app and tap Connect again.";

/**
 * Public page Google sends the client back to after they approve Fitbit access.
 * It may open in the phone's browser, where the client is not signed in, so it
 * relies on the signed link from the app rather than on a session.
 */
const HealthConnectCallback = () => {
  const [params] = useSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const googleError = params.get("error");
  const started = useRef(false);

  const connect = useMutation({
    mutationFn: async (): Promise<CallbackResult> => {
      const { data, error } = await supabase.functions.invoke("fitbit-auth-callback", {
        body: { code, state },
      });
      if (error) throw error;
      return data as CallbackResult;
    },
  });

  useEffect(() => {
    // The code from Google works once, so never send it twice.
    if (started.current) return;
    started.current = true;
    if (code && state && !googleError) {
      connect.mutate();
      window.history.replaceState({}, "", "/health-connect/callback");
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const result = connect.data;
  const succeeded = result?.success === true;
  const missingLink = !googleError && (!code || !state) && connect.isIdle;

  let errorMessage: string | null = null;
  if (googleError) errorMessage = ERROR_MESSAGES[googleError] ?? GENERIC_ERROR;
  else if (connect.isError) errorMessage = GENERIC_ERROR;
  else if (result && !result.success) errorMessage = ERROR_MESSAGES[result.error ?? ""] ?? GENERIC_ERROR;

  const partial =
    succeeded && result?.granted
      ? !result.granted.sleep
        ? "Sleep wasn't shared, so only your steps will sync. Reconnect any time to add sleep."
        : !result.granted.steps
          ? "Steps weren't shared, so only your sleep will sync. Reconnect any time to add steps."
          : null
      : null;

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 text-center">
        {connect.isPending && (
          <>
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-primary" />
            <h1 className="mt-4 font-display text-lg font-bold text-foreground">Connecting Fitbit…</h1>
            <p className="mt-2 text-sm text-muted-foreground">Bringing in your recent steps and sleep.</p>
          </>
        )}

        {succeeded && (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
            <h1 className="mt-4 font-display text-lg font-bold text-foreground">Fitbit connected</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your steps and sleep will now show in Physique Crafters.
            </p>
            {partial && <p className="mt-3 rounded-lg bg-secondary/50 p-3 text-xs text-muted-foreground">{partial}</p>}
          </>
        )}

        {errorMessage && (
          <>
            <AlertCircle className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="mt-4 font-display text-lg font-bold text-foreground">Fitbit not connected</h1>
            <p className="mt-2 text-sm text-muted-foreground">{errorMessage}</p>
          </>
        )}

        {missingLink && (
          <>
            <AlertCircle className="mx-auto h-10 w-10 text-muted-foreground" />
            <h1 className="mt-4 font-display text-lg font-bold text-foreground">Nothing to finish here</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              To connect Fitbit, open your profile in the app and tap Connect.
            </p>
          </>
        )}

        {!connect.isPending && (
          <>
            <Button asChild className="mt-6 w-full">
              <Link to="/profile">Back to Physique Crafters</Link>
            </Button>
            <p className="mt-3 text-xs text-muted-foreground">
              Started in the phone app? You can close this page and go back to it.
            </p>
          </>
        )}
      </div>
    </div>
  );
};

export default HealthConnectCallback;
