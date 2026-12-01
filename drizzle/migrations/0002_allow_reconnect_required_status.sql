ALTER TABLE public.wearable_connections DROP CONSTRAINT IF EXISTS wearable_connections_sync_status_check;
ALTER TABLE public.wearable_connections ADD CONSTRAINT wearable_connections_sync_status_check
  CHECK (sync_status = ANY (ARRAY['idle'::text, 'syncing'::text, 'error'::text, 'connected'::text, 'reconnect_required'::text]));