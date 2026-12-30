insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'screen-share-replays',
  'screen-share-replays',
  true,
  52428800,
  array['video/webm']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

revoke all on function public.resolve_screen_share_meeting(text) from public, anon, authenticated;

create or replace function public.register_screen_share_guest(
  p_code text,
  p_name text,
  p_email text,
  p_mobile text,
  p_recording_consent boolean
)
returns table (peer_id text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_recording_consent is distinct from true
    or p_name is null or length(trim(p_name)) not between 1 and 100
    or p_email is null or length(trim(p_email)) > 254
    or trim(p_email) !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
    or p_mobile is null or p_mobile !~ '^[0-9+() -]{7,20}$'
    or length(regexp_replace(p_mobile, '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Valid guest details and recording consent are required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.screen_share_meetings as meeting
    where meeting.code = p_code and meeting.expires_at > now()
  ) then
    raise exception 'Meeting not found or its invite has expired' using errcode = 'P0002';
  end if;
  return query
    select meeting.peer_id
    from public.screen_share_meetings as meeting
    where meeting.code = p_code and meeting.expires_at > now()
    limit 1;
end;
$$;

drop policy if exists "designated admin can upload replays" on storage.objects;
create policy "designated admin can upload replays"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'screen-share-replays'
    and name ~ '^[0-9a-f]{48}\.webm$'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and lower(auth.jwt() ->> 'email') = 'makwana@gmail.com'
  );

drop policy if exists "designated admin can delete replays" on storage.objects;
create policy "designated admin can delete replays"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'screen-share-replays'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and lower(auth.jwt() ->> 'email') = 'makwana@gmail.com'
  );

create table if not exists public.screen_share_replays (
  replay_code text primary key check (replay_code ~ '^[0-9a-f]{48}$'),
  object_path text not null unique check (object_path = replay_code || '.webm'),
  title text not null check (length(title) between 1 and 160),
  host_id uuid not null references auth.users(id) on delete cascade,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  created_at timestamptz not null default now()
);

alter table public.screen_share_replays enable row level security;
revoke all on table public.screen_share_replays from public, anon, authenticated;

create or replace function public.save_screen_share_replay(
  p_replay_code text,
  p_title text,
  p_size_bytes bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or (auth.jwt() -> 'app_metadata' ->> 'role') is distinct from 'admin'
    or lower(auth.jwt() ->> 'email') is distinct from 'makwana@gmail.com' then
    raise exception 'Admin authorization required' using errcode = '42501';
  end if;
  if p_replay_code !~ '^[0-9a-f]{48}$'
    or p_title is null or length(p_title) not between 1 and 160
    or p_size_bytes is null or p_size_bytes not between 1 and 52428800 then
    raise exception 'Invalid replay metadata' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'screen-share-replays'
      and name = p_replay_code || '.webm'
  ) then
    raise exception 'Uploaded replay file was not found' using errcode = 'P0002';
  end if;
  insert into public.screen_share_replays (replay_code, object_path, title, host_id, size_bytes)
  values (p_replay_code, p_replay_code || '.webm', p_title, auth.uid(), p_size_bytes);
end;
$$;

create or replace function public.list_screen_share_replays()
returns table (
  replay_code text,
  object_path text,
  title text,
  created_at timestamptz,
  size_bytes bigint
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or (auth.jwt() -> 'app_metadata' ->> 'role') is distinct from 'admin'
    or lower(auth.jwt() ->> 'email') is distinct from 'makwana@gmail.com' then
    raise exception 'Admin authorization required' using errcode = '42501';
  end if;
  return query
    select replay.replay_code, replay.object_path, replay.title, replay.created_at, replay.size_bytes
    from public.screen_share_replays as replay
    where replay.host_id = auth.uid()
    order by replay.created_at desc;
end;
$$;

create or replace function public.delete_screen_share_replay(p_replay_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or (auth.jwt() -> 'app_metadata' ->> 'role') is distinct from 'admin'
    or lower(auth.jwt() ->> 'email') is distinct from 'makwana@gmail.com' then
    raise exception 'Admin authorization required' using errcode = '42501';
  end if;
  delete from public.screen_share_replays
  where replay_code = p_replay_code and host_id = auth.uid();
end;
$$;

revoke all on function public.save_screen_share_replay(text, text, bigint) from public, anon, authenticated;
revoke all on function public.list_screen_share_replays() from public, anon, authenticated;
revoke all on function public.delete_screen_share_replay(text) from public, anon, authenticated;
revoke all on function public.register_screen_share_guest(text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.save_screen_share_replay(text, text, bigint) to authenticated;
grant execute on function public.list_screen_share_replays() to authenticated;
grant execute on function public.delete_screen_share_replay(text) to authenticated;
grant execute on function public.register_screen_share_guest(text, text, text, text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
