# Pixelpress
Smaller files. Bigger canvas.

## Screen sharing setup

Screen sharing uses PeerJS Cloud for WebRTC signaling and Supabase Auth/Postgres to authorize meeting hosts and guest invites. Guests enter their name, email, and mobile number before joining; these details are shown to the host during that live session and are not stored. Each guest must consent to recording before joining.

The host must start meetings in a browser that supports screen capture. Guests can join from phones using the meeting invite. A replay link is for watching a past recording and is not a meeting invite.

When the host shares a screen, the browser records the shared screen and available audio, then uploads a WebM replay to Supabase Storage when recording ends. Manage the replay library at [`/admin.html`](./admin.html) using the same designated admin login; only that admin can list, copy replay and direct-download links, download, or delete recordings. Replay links remain unlisted and are watchable by anyone who has a link the admin chooses to share. Replays remain until the admin deletes them. The upload limit is 50 MB per replay; short sessions are recommended on the Supabase Free plan.

Before deploying:

1. In the Vercel project, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as environment variables for each deployment environment. Use the Supabase project URL and its public anon/publishable key. Never use a Supabase `service_role` or secret key here.
2. Run [`supabase/migrations/20261230120000_screen_share_meetings.sql`](./supabase/migrations/20261230120000_screen_share_meetings.sql) and [`supabase/migrations/20261230160000_guest-registration-and-replays.sql`](./supabase/migrations/20261230160000_guest-registration-and-replays.sql) in the Supabase SQL Editor. The latter refreshes PostgREST's schema cache; if the app still reports a missing guest-registration RPC, run this in SQL Editor:

   ```sql
   notify pgrst, 'reload schema';
   ```
3. Disable public sign-ups in Supabase Auth settings. Create the one admin user for `makwana@gmail.com` from the Supabase dashboard, set a strong unique password there, then mark that user as an admin in the SQL Editor:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
   where lower(email) = 'makwana@gmail.com';
   ```

   Sign out and back in after changing the role so the new role is included in the session token.
4. Redeploy the Vercel project after setting its environment variables.

Only the authenticated `makwana@gmail.com` account with server-managed `app_metadata.role` set to `admin` can create meetings or manage replay metadata. Guests do not need accounts: the restricted `register_screen_share_guest` database function requires valid contact details, recording consent, and an active invite before returning a presenter connection. Guest contact details are relayed to the host for that session but are not persisted. Row-level security prevents guests from listing meeting codes or replay metadata. Replay files are served from a public bucket using unguessable links, so treat replay links as private.

Screen capture requires a supported browser and HTTPS (or localhost). Some networks require a TURN relay, which is not configured here.
