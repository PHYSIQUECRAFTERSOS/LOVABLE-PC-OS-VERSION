# Project rules

## Wearables

- Fitbit data is read through the Google Health API (Google OAuth), never `api.fitbit.com`. Why: Google shut the Fitbit Web API down on 2026-11-02.
- The stored provider value stays `fitbit` for Google Health data. Why: step and sleep history, labels and source priority key on it.
- OAuth tokens for wearables live only in `wearable_tokens` (service role only, no user policies) and are never sent to or accepted from the browser. Why: Google's restricted-scope review requires health tokens to stay server-side.
- The OAuth return address is the fixed `GOOGLE_HEALTH_REDIRECT_URI` in `supabase/functions/_shared/google-health-core.ts`; it must match the Google sign-in client exactly. Why: Google rejects any other address.
- The connect flow is authenticated by the HMAC-signed state from `fitbit-auth-start`, not a session. Why: on the phone app Google sign-in runs in the system browser, where the client is not signed in.
- Pure Google Health logic (state signing, date and response mapping) stays in `google-health-core.ts` with no Deno or npm imports. Why: Vitest imports it from `src/test/googleHealth.test.ts`.
- Wearable sync functions must call `authorizeClientAccess` before touching a client's data. Why: they run with the service role and take a client ID from the request.

## Ranked XP

- Nightly nutrition scoring rules live in `supabase/functions/_shared/xp-scoring-core.ts` (pure, no Deno or npm imports) and must match `src/utils/resolveDayType.ts`. Why: the tracker and the scorer must agree on training vs rest day, and Vitest imports the core from `src/test/xpScoring.test.ts`.
- Accessory workouts (`workouts.is_accessory`) never make a training day, earn no XP and cost none when missed. Why: they are vacuums and stretches, not training.
