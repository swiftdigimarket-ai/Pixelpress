# Pixelpress
Smaller files. Bigger canvas.

## Screen sharing setup

Screen sharing uses PeerJS Cloud for WebRTC signaling and Supabase Auth/Postgres to authorize meeting hosts and guest invites. Screen and voice media are sent peer-to-peer; meeting codes are private links and expire after eight hours.

Before deploying:

1. In the Vercel project, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as environment variables for each deployment environment. Use the Supabase project URL and its public anon/publishable key. Never use a Supabase `service_role` or secret key here.
2. Run [`supabase/migrations/20261230120000_screen_share_meetings.sql`](./supabase/migrations/20261230120000_screen_share_meetings.sql) in the Supabase SQL Editor.
3. Disable public sign-ups in Supabase Auth settings. Create the one admin user for `makwana@gmail.com` from the Supabase dashboard, set a strong unique password there, then mark that user as an admin in the SQL Editor:

   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
   where lower(email) = 'makwana@gmail.com';
   ```

   Sign out and back in after changing the role so the new role is included in the session token.
4. Redeploy the Vercel project after setting its environment variables.

Only the authenticated `makwana@gmail.com` account with server-managed `app_metadata.role` set to `admin` can create or close meeting records. Guests do not need accounts: the app resolves an unguessable invite code through a restricted database function before connecting to the presenter. Row-level security prevents guests from listing meeting codes or creating sessions.

Screen capture requires a supported browser and HTTPS (or localhost). Some networks require a TURN relay, which is not configured here.
