create table if not exists public.screen_share_meetings (
  code text primary key check (code ~ '^[0-9a-f]{48}$'),
  peer_id text not null unique check (length(peer_id) between 1 and 128),
  host_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '8 hours'),
  check (expires_at > created_at and expires_at <= created_at + interval '8 hours')
);

alter table public.screen_share_meetings enable row level security;
revoke all on table public.screen_share_meetings from public, anon, authenticated;

create or replace function public.create_screen_share_meeting(p_code text, p_peer_id text)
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

  insert into public.screen_share_meetings (code, peer_id, host_id)
  values (p_code, p_peer_id, auth.uid());
end;
$$;

create or replace function public.close_screen_share_meeting(p_code text)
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

  delete from public.screen_share_meetings
  where code = p_code and host_id = auth.uid();
end;
$$;

create or replace function public.resolve_screen_share_meeting(p_code text)
returns table (peer_id text)
language sql
security definer
set search_path = ''
as $$
  select meeting.peer_id
  from public.screen_share_meetings as meeting
  where meeting.code = p_code
    and meeting.expires_at > now()
  limit 1;
$$;

revoke all on function public.create_screen_share_meeting(text, text) from public, anon, authenticated;
revoke all on function public.close_screen_share_meeting(text) from public, anon, authenticated;
revoke all on function public.resolve_screen_share_meeting(text) from public, anon, authenticated;
grant execute on function public.create_screen_share_meeting(text, text) to authenticated;
grant execute on function public.close_screen_share_meeting(text) to authenticated;
grant execute on function public.resolve_screen_share_meeting(text) to anon, authenticated;
