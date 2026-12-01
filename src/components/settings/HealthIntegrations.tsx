import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useHealthSync } from "@/hooks/useHealthSync";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Activity, RefreshCw, Unplug, Footprints, Watch, Smartphone, AlertCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { Capacitor } from "@capacitor/core";
import { getLocalDateString } from "@/utils/localDate";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — vite supports json imports
import pkg from "../../../package.json";

interface WearableConnection {
  id: string;
  provider: string;
  sync_status: string;
  last_synced_at: string | null;
  error_message: string | null;
}

/** Fitbit is the only sign-in based device left; it connects through Google Health. */
const FITBIT = "fitbit";

const HealthIntegrations = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [wearables, setWearables] = useState<WearableConnection[]>([]);
  const [syncingProvider, setSyncingProvider] = useState<string | null>(null);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  // Fitbit disclosure shown before Google sign-in. The sign-in link is fetched
  // while it is open so the Continue tap can open it directly (iOS blocks
  // pages opened after a wait).
  const [fitbitDialogOpen, setFitbitDialogOpen] = useState(false);
  const [fitbitAuthUrl, setFitbitAuthUrl] = useState<string | null>(null);

  // Hidden: tap version 5× within 3s to open Sync Activity Log
  const versionTapsRef = useRef<number[]>([]);
  const handleVersionTap = () => {
    const now = Date.now();
    versionTapsRef.current = [...versionTapsRef.current, now].filter((t) => now - t <= 3000);
    if (versionTapsRef.current.length >= 5) {
      versionTapsRef.current = [];
      navigate("/debug/sync-log");
    }
  };

  const isNativeIOS = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const isNativeHealth = isNativeIOS || isNativeAndroid;

  // Apple Health (iOS) / Health Connect (Android) hook
  const healthSync = useHealthSync();

  // Fetch wearable connections
  const fetchWearables = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("wearable_connections")
      .select("id, provider, sync_status, last_synced_at, error_message")
      .eq("client_id", user.id);
    setWearables((data as WearableConnection[]) || []);
  }, [user]);

  useEffect(() => { fetchWearables(); }, [fetchWearables]);

  // Coming back from Google sign-in (same tab or the phone's browser): refresh status.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") fetchWearables();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [fetchWearables]);

  const getWearable = (prov: string) => wearables.find((w) => w.provider === prov);
  const isReallyConnected = (prov: string) =>
    prov === FITBIT && getWearable(prov)?.sync_status === "connected";
  const needsReconnect = (prov: string) =>
    prov === FITBIT && getWearable(prov)?.sync_status === "reconnect_required";

  // Step 1: show what will be shared and fetch the Google sign-in link.
  const handleConnectOAuth = async (provider: string) => {
    if (!user || provider !== FITBIT) return;
    setFitbitAuthUrl(null);
    setFitbitDialogOpen(true);
    try {
      const { data, error } = await supabase.functions.invoke("fitbit-auth-start", { body: {} });
      if (error) throw error;
      if (data?.error === "not_configured") {
        setFitbitDialogOpen(false);
        toast({
          title: "Fitbit isn't available yet",
          description: "We're finishing an update to the Fitbit connection. Please try again soon.",
        });
        return;
      }
      if (data?.error || !data?.url) throw new Error(data?.error || "No sign-in link returned");
      setFitbitAuthUrl(data.url);
    } catch (err: any) {
      console.error("Fitbit connect start failed:", err);
      setFitbitDialogOpen(false);
      toast({
        title: "Connection failed",
        description: "We couldn't start the Fitbit connection. Please try again.",
        variant: "destructive",
      });
    }
  };

  // Step 2: open Google sign-in. In the phone app it opens in the phone's
  // browser, because Google does not allow sign-in inside an app screen.
  const handleContinueToGoogle = () => {
    if (!fitbitAuthUrl) return;
    const url = fitbitAuthUrl;
    setFitbitDialogOpen(false);
    if (Capacitor.isNativePlatform()) {
      const opened = window.open(url, "_blank");
      if (opened === null) window.location.href = url;
      toast({ title: "Finish in your browser", description: "Approve access, then come back to the app." });
    } else {
      setConnectingProvider(FITBIT);
      window.location.href = url;
    }
  };

  const handleDisconnectWearable = async (prov: string) => {
    if (!user) return;
    const { data, error } = await supabase.functions.invoke("fitbit-disconnect", { body: {} });
    if (error || data?.error) {
      console.error("Fitbit disconnect failed:", error || data?.error);
      toast({ title: "Couldn't disconnect", description: "Please try again.", variant: "destructive" });
      return;
    }
    setWearables((prev) => prev.filter((w) => w.provider !== prov));
    toast({ title: "Disconnected" });
  };

  const handleSyncProvider = async (prov: string) => {
    if (!user || prov !== FITBIT) return;
    setSyncingProvider(prov);
    try {
      const body = {
        client_id: user.id,
        provider: prov,
        start_date: new Date(Date.now() - 7 * 86400000).toLocaleDateString("en-CA"),
        end_date: getLocalDateString(),
      };
      const [steps, sleep] = await Promise.allSettled([
        supabase.functions.invoke("sync-wearable-steps", { body }),
        supabase.functions.invoke("sync-wearable-sleep", { body }),
      ]);
      const stepsData = steps.status === "fulfilled" && !steps.value.error ? steps.value.data : null;
      const sleepData = sleep.status === "fulfilled" && !sleep.value.error ? sleep.value.data : null;

      if (stepsData?.reconnect_required || sleepData?.reconnect_required) {
        toast({
          title: "Reconnect Fitbit",
          description: "Your Fitbit connection expired. Tap Reconnect to keep syncing.",
          variant: "destructive",
        });
      } else if (!stepsData?.success && !sleepData?.success) {
        throw new Error("We couldn't reach Fitbit. Please try again.");
      } else {
        const missing: string[] = [...(stepsData?.missing ?? []), ...(sleepData?.missing ?? [])];
        const parts = [
          stepsData?.success && !missing.includes("steps") ? `${stepsData.records_synced || 0} days of steps` : null,
          sleepData?.success && !missing.includes("sleep") ? `${sleepData.nights_synced || 0} nights of sleep` : null,
        ].filter(Boolean);
        toast({
          title: "Sync complete",
          description:
            (parts.length ? `${parts.join(" and ")} synced.` : "Nothing new to sync.") +
            (missing.length ? ` ${missing.join(" and ")} not shared — reconnect to add.` : ""),
        });
      }
      await fetchWearables();
    } catch (err: any) {
      console.error(`Sync failed for ${prov}:`, err);
      toast({ title: "Sync failed", description: err.message, variant: "destructive" });
    } finally {
      setSyncingProvider(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingProvider("all");

    // Sync Apple Health if connected on native iOS
    if (isNativeHealth && healthSync.connection?.is_connected) {
      await healthSync.syncNow();
    }

    for (const w of wearables) {
      if (isReallyConnected(w.provider)) {
        await handleSyncProvider(w.provider);
      }
    }
    setSyncingProvider(null);
  };

  // Apple Health connect/disconnect/sync handlers
  const handleConnectAppleHealth = async () => {
    setConnectingProvider("apple_health");
    try {
      // connect() now returns the connection record and THROWS on failure
      const conn = await healthSync.connect();
      toast({ title: "Apple Health connected!", description: "Syncing your health data now." });

      // Pass connection directly to avoid React state race condition
      try {
        await healthSync.syncNow(conn, "connect");
      } catch (syncErr: any) {
        console.warn("[HealthIntegrations] Initial sync failed (connection succeeded):", syncErr);
        toast({ title: "Sync warning", description: "Connected, but initial sync failed. Try syncing again.", variant: "destructive" });
      }
    } catch (err: any) {
      console.error("[HealthIntegrations] Apple Health connect failed:", err);
      toast({ title: "Connection failed", description: err.message || "Unable to connect to Apple Health.", variant: "destructive" });
    } finally {
      setConnectingProvider(null);
    }
  };

  const handleDisconnectAppleHealth = async () => {
    await healthSync.disconnect();
    toast({ title: "Apple Health disconnected" });
  };

  const handleSyncAppleHealth = async () => {
    setSyncingProvider("apple_health");
    try {
      await healthSync.syncNow();
      toast({ title: "Sync complete", description: "Apple Health data synced" });
    } catch (err: any) {
      // Auto-retry once after 3s before showing error
      console.warn("[HealthIntegrations] First sync attempt failed, retrying…", err);
      try {
        await new Promise(resolve => setTimeout(resolve, 3000));
        await healthSync.syncNow();
        toast({ title: "Sync complete", description: "Apple Health data synced" });
      } catch (retryErr: any) {
        toast({ title: "Sync failed", description: retryErr.message, variant: "destructive" });
      }
    } finally {
      setSyncingProvider(null);
    }
  };

  const renderOAuthProvider = (
    label: string,
    prov: string,
    icon: React.ReactNode,
    description: string,
  ) => {
    const connected = isReallyConnected(prov);
    const reconnect = needsReconnect(prov);
    const wearable = getWearable(prov);
    const connecting = connectingProvider === prov;
    const syncing = syncingProvider === prov || syncingProvider === "all";

    return (
      <div className={`flex items-center justify-between gap-3 rounded-lg border p-4 ${reconnect ? "border-destructive/50" : "border-border"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
            {icon}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{label}</p>
            <p className={`text-xs ${reconnect ? "text-destructive" : "text-muted-foreground"}`}>
              {reconnect
                ? "Fitbit changed how it connects. Tap Reconnect to keep syncing."
                : connected
                ? wearable?.last_synced_at
                  ? `Last synced ${formatDistanceToNow(new Date(wearable.last_synced_at), { addSuffix: true })}`
                  : "Connected — awaiting first sync"
                : description}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {connected ? (
            <>
              <Badge variant="outline" className="text-xs border-primary/30 text-primary">Connected</Badge>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleSyncProvider(prov)} disabled={syncing}>
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDisconnectWearable(prov)}>
                <Unplug className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <Button size="sm" className="shrink-0" onClick={() => handleConnectOAuth(prov)} disabled={connecting}>
              {connecting ? "Connecting..." : reconnect ? "Reconnect" : "Connect"}
            </Button>
          )}
        </div>
      </div>
    );
  };

  // Renders Apple Health (iOS) or Health Connect (Android) tile.
  // Same Connect / Sync / Disconnect handlers — useHealthSync picks the right plugin.
  const renderNativeHealth = () => {
    const label = isNativeIOS ? "Apple Health" : "Health Connect";
    const tagline = isNativeIOS
      ? "Sync steps, calories & weight via Apple Health"
      : "Sync steps, calories & sleep via Health Connect";

    if (!isNativeHealth) {
      // PWA / desktop: explain that native app is required for either.
      return (
        <div className="flex items-center justify-between rounded-lg border border-border p-4 opacity-60">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
              <Smartphone className="h-5 w-5 text-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Apple Health / Health Connect</p>
              <p className="text-xs text-muted-foreground">Requires the iOS or Android app (not available in PWA)</p>
            </div>
          </div>
          <Badge variant="secondary" className="text-xs">Native App Only</Badge>
        </div>
      );
    }

    const connected = healthSync.connection?.is_connected;
    const connecting = connectingProvider === "apple_health";
    const syncing = syncingProvider === "apple_health" || syncingProvider === "all" || healthSync.syncing;

    return (
      <div className="flex items-center justify-between rounded-lg border border-border p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
            {isNativeIOS ? (
              <Smartphone className="h-5 w-5 text-foreground" />
            ) : (
              <Activity className="h-5 w-5 text-foreground" />
            )}
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">{label}</p>
            <p className="text-xs text-muted-foreground">
              {connected
                ? healthSync.connection?.last_sync_at
                  ? `Last synced ${formatDistanceToNow(new Date(healthSync.connection.last_sync_at), { addSuffix: true })}`
                  : "Connected — awaiting first sync"
                : tagline}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {connected ? (
            <>
              <Badge variant="outline" className="text-xs border-primary/30 text-primary">Connected</Badge>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleSyncAppleHealth} disabled={syncing}>
                <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={handleDisconnectAppleHealth}>
                <Unplug className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={handleConnectAppleHealth} disabled={connecting}>
              {connecting ? "Connecting..." : "Connect"}
            </Button>
          )}
        </div>
      </div>
    );
  };

  const hasAnyConnection = wearables.some((w) => isReallyConnected(w.provider)) || (isNativeHealth && healthSync.connection?.is_connected);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Connected Devices</CardTitle>
        <CardDescription>
          Connect your health app or wearable to sync steps, sleep, and more.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Apple Health (iOS) / Health Connect (Android) — full UI on native, info card on PWA */}
        {renderNativeHealth()}

        {/* OAuth-based integrations (Fitbit only — Google Fit REST API was retired by Google on June 30, 2025) */}
        {renderOAuthProvider("Fitbit", "fitbit", <Watch className="h-5 w-5 text-foreground" />, "Sync steps & sleep via Fitbit")}

        <AlertDialog open={fitbitDialogOpen} onOpenChange={setFitbitDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Connect Fitbit</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3 text-left text-sm text-muted-foreground">
                  <p>Fitbit now connects through your Google account. Physique Crafters will only read:</p>
                  <ul className="list-disc space-y-1 pl-5">
                    <li>Your daily step counts</li>
                    <li>Your sleep duration and sleep stages</li>
                  </ul>
                  <p>
                    This is used only to show your progress to you and your coach. It is never sold or used for
                    advertising, we never change anything in your Fitbit account, and you can disconnect here at
                    any time.
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={!fitbitAuthUrl}
                onClick={(e) => {
                  e.preventDefault();
                  handleContinueToGoogle();
                }}
              >
                {fitbitAuthUrl ? "Continue to Google" : "Preparing…"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {!isNativeHealth && (
          <div className="flex items-start gap-2 rounded-lg bg-secondary/50 p-3">
            <AlertCircle className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
            <p className="text-xs text-muted-foreground">
              Automatic step &amp; sleep sync requires the native iOS or Android app.
              On Android, install Health Connect from the Play Store, then tap Connect inside the app.
              In a browser/PWA, use Fitbit or log steps manually below.
            </p>
          </div>
        )}


        {/* Sync All */}
        {hasAnyConnection && (
          <Button className="w-full gap-2" onClick={handleSyncAll} disabled={syncingProvider === "all"}>
            <RefreshCw className={`h-4 w-4 ${syncingProvider === "all" ? "animate-spin" : ""}`} />
            {syncingProvider === "all" ? "Syncing..." : "Sync All Devices"}
          </Button>
        )}

        {/* Manual Steps Entry */}
        <div className="flex items-center justify-between rounded-lg border border-border p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
              <Footprints className="h-5 w-5 text-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Manual Steps Entry</p>
              <p className="text-xs text-muted-foreground">Log steps manually if no device connected</p>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={() => navigate("/progress?tab=steps")}>
            Open Steps Log
          </Button>
        </div>

        {/* Version footer — tap 5× within 3s to open the hidden Sync Activity Log */}
        <p
          onClick={handleVersionTap}
          className="select-none pt-2 text-center text-[10px] text-muted-foreground/60"
        >
          Version {(pkg as any).version ?? "0.0.0"}
        </p>
      </CardContent>
    </Card>
  );
};

export default HealthIntegrations;
