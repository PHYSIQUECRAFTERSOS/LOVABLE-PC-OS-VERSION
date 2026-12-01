# Restore Fitbit syncing through Google Health

## Why this is needed

Google switched off the old Fitbit connection service on November 2, 2026. The app still sends clients to the old Fitbit sign-in page, which now answers "403 Forbidden", so nobody can connect. Google's replacement is the Google Health service, which reads the same Fitbit data but uses Google sign-in and a new Google account setup.

What I confirmed in the app today:

- Both Fitbit sign-in functions and both sync functions (steps and sleep) still call the retired Fitbit addresses.
- 6 clients have a saved Fitbit connection. 4 last synced on June 28 and 2 failed on October 30. None can sync again with their old connection, so every Fitbit client has to reconnect once.
- Steps only sync when a client taps "Sync" on the Connected Devices card. There is no automatic schedule, and the sleep sync is not triggered from any screen.
- The saved connection keys are readable by the client's browser and by the assigned coach. Google's review will not accept that for health data.
- The connection step trusts an unsigned client ID, so it does not prove who is connecting.

## What you will need to do (about 20 minutes, in Google Cloud)

I will give you click-by-click instructions at the start of the build. In short:

1. Create (or reuse) a Google Cloud project and switch on "Google Health API".
2. Fill in the sign-in consent screen: app name Physique Crafters, your support email, the privacy policy and terms links on app.physiquecrafters.com, and the domain physiquecrafters.com.
3. Add two read-only permissions: activity (steps) and sleep.
4. Create a "Web application" sign-in client with the return address `https://app.physiquecrafters.com/health-connect/callback`.
5. Paste the client ID and client secret into the secure form I will open for you.
6. Set the Google app to "In production".

## Google approval

- Without Google's verification the connection works for up to 100 people, and clients may see a "Google hasn't verified this app" notice before continuing. With 6 Fitbit users out of 120 clients, this is enough to get Zane and the others reconnected right away.
- Full verification removes the notice and the 100-person cap. It has two parts: Google reviews the app and its privacy disclosures, and an outside firm does a paid security assessment that repeats yearly. This plan gets the app ready for that review, but submitting it and paying for the assessment is your decision and can wait.

## What changes in the app

1. Connect flow
   - The Fitbit card on Connected Devices keeps its name and place. Tapping Connect first shows a short notice of what is read (steps and sleep, read-only) and why, then opens Google sign-in.
   - On the phone app, sign-in opens in the phone's browser rather than inside the app, because Google blocks sign-in inside embedded app screens. After approving, the client sees "Fitbit connected — return to the app".
   - If a client approves only steps or only sleep, the app syncs what was allowed and says what is missing, instead of failing.

2. Reconnect prompt for existing Fitbit clients
   - The 6 existing connections are marked "Reconnect needed" and their dead keys are cleared.
   - Those clients see a clear "Fitbit changed how it connects — tap to reconnect" message on the card instead of a generic error.
   - The coach's client summary shows "Reconnect needed" for them.

3. Syncing
   - Steps and sleep are read from Google Health and saved in the same place and under the same "Fitbit" label as before, so history, charts and the Apple Health > Fitbit > manual priority keep working.
   - The first sync after connecting brings in the last 30 days.
   - Days are grouped by the client's local calendar day, not UTC.
   - Sleep now syncs together with steps when the client taps Sync.

4. Safer handling of connection keys
   - New Google connection keys are stored where only the backend can read them. The browser and coaches see status and last sync time only.
   - The connect step is tied to the signed-in client with a signed, short-lived token, so nobody can attach their Fitbit to another client's account.

5. Wording
   - Privacy Policy section 12 and the Terms mention of Fitbit are updated to describe Google Health data access, the limited use of that data, and how to revoke access, as Google's policy requires.

6. Checks before calling it done
   - Tests for: day grouping by local date, sleep night totals, partial permission handling, rejected or expired connect tokens.
   - A live test with a real Fitbit-linked Google account (yours or Zane's) to confirm steps and sleep arrive correctly. I cannot complete this step without someone connecting a real account.

## Technical details

- New secrets: `GOOGLE_HEALTH_CLIENT_ID`, `GOOGLE_HEALTH_CLIENT_SECRET`, plus a generated `HEALTH_OAUTH_STATE_SECRET` for signing the connect token. Existing `FITBIT_*` secrets are left in place, unused.
- Edge functions
  - `fitbit-auth-start`: require the signed-in user, build the Google authorization URL (`accounts.google.com/o/oauth2/v2/auth`, `access_type=offline`, `prompt=consent`, scopes `googlehealth.activity_and_fitness.readonly` and `googlehealth.sleep.readonly`), with an HMAC-signed state carrying user ID, nonce and 10-minute expiry.
  - `fitbit-auth-callback`: verify the signed state (no session needed, so it works from the system browser), exchange the code at `oauth2.googleapis.com/token`, record granted scopes, run the initial sync. Never returns token details to the caller.
  - `sync-wearable-steps`: for provider `fitbit`, read tokens server-side, refresh via Google, call `POST health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp` with a civil-date range. Stop accepting an access token from the request body; verify the caller is the client or their coach/admin.
  - `sync-wearable-sleep`: `GET .../dataTypes/sleep/dataPoints` filtered by date, map each session to the existing night shape (wake-date key, stage minutes, bedtime, wake time).
  - `sync-wearable-steps-batch`: switch its Fitbit refresh to the shared Google refresh helper so it does not call the retired address if it is ever scheduled.
  - Shared helper `_shared/google-health.ts` for token refresh, state signing and response mapping. Exact response field names are confirmed against a live account in the first build step before the mapping is finalised.
- Database (additive only)
  - New table `wearable_tokens` (client_id, provider, access_token, refresh_token, token_expires_at, granted_scopes, unique on client_id + provider). RLS on, no policies for signed-in users, grants to `service_role` only.
  - `wearable_connections` keeps its columns. For Fitbit rows the token columns are set to null and no longer written; `sync_status` gains the value `reconnect_required` (text column, no type change).
  - Existing RLS policies on `wearable_connections` are left untouched.
- Frontend
  - `HealthIntegrations.tsx`: disclosure dialog before connect, system-browser open on native, status-based "connected" check instead of reading the token, reconnect state, sync calls without a token.
  - New public route `/health-connect/callback` that forwards `code` and `state` to the callback function and shows success or a friendly error with a retry.
  - `SummaryTab.tsx`: show the reconnect state.
  - `PrivacyPolicy.tsx`, `TermsOfService.tsx`: wording.
- Sources: Google's migration guide (developers.google.com/health/migration), scopes (developers.google.com/health/scopes), aggregation endpoints (developers.google.com/health/aggregate-data), app verification (developers.google.com/health/app-verification).

## Optional ideas (not included unless you ask)

- Sync Fitbit automatically each time a client opens the app, so they never need to tap Sync.
- Remove the leftover Google Fit code, which Google retired in 2025 and is no longer shown to clients.
- Also read resting heart rate from Google Health (needs a third permission to justify in Google's review).
