CREATE TABLE IF NOT EXISTS public.wearable_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  provider text NOT NULL,
  access_token text NOT NULL,
  refresh_token text,
  token_expires_at timestamptz,
  granted_scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wearable_tokens_client_provider_key UNIQUE (client_id, provider)
);

REVOKE ALL ON public.wearable_tokens FROM anon, authenticated;
GRANT ALL ON public.wearable_tokens TO service_role;

ALTER TABLE public.wearable_tokens ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.wearable_tokens IS 'OAuth tokens for wearable providers. Backend (service role) only: no policies for signed-in users on purpose.';