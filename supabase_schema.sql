-- ============================================================================
-- ChimeCam — Production Supabase PostgreSQL Schema, Private Storage & RLS
-- ============================================================================
-- Run this entire script once in Supabase Dashboard -> SQL Editor.
-- Safe to re-run (idempotent where possible).
--
-- Security & Privacy Architecture:
--   1. Private `photos` Storage Bucket (`public = false`): raw public URLs are
--      disabled. Clients fetch 5-minute signed URLs governed by friend-only RLS
--      that also verifies active post existence (deleted photos cannot be
--      re-signed even if storage object removal transiently fails).
--   2. Strict Friend-Only RLS on `posts` and `storage.objects`: unfriending a
--      user immediately revokes their SELECT access to your photos and prevents
--      them from minting new signed URLs.
--   3. Zero Email Exposure & True Anti-Enumeration:
--      - `public.profiles` stores NO email column.
--      - `request_friend_by_email` creates an identical masked outgoing record
--        whether or not the email is registered, and NEVER exposes target
--        `recipient_id` or `display_name` to the requester before approval.
--      - `profiles` RLS only reveals non-friend profiles to recipients of
--        incoming pending requests (never to unapproved requesters).
--   4. Non-Exposed `private` Schema for Internal Security Helpers:
--      - Rate-limiting and RLS helpers live in `private` (not exposed via
--        PostgREST), and all RLS helpers bind strictly to `auth.uid()`.
--      - All public RPCs explicitly revoke EXECUTE from `public` and `anon`.
--   5. Dual-Channel Friendships:
--      - Dynamic Code (8-char, 10-minute TTL, atomic single-use via FOR UPDATE)
--      - Exact Email Search (rate-limited, creates pending request needing approval)
--   6. Rolling 60-Minute Cooldown enforced in Postgres with per-user advisory
--      transaction lock and server-authoritative `created_at := now()`;
--      deleting your own photo immediately allows retaking.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '新朋友'
    check (char_length(trim(display_name)) between 1 and 24),
  nickname_set boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Public-safe user profile. Deliberately omits email so user emails are never selectable via PostgREST.';

create table if not exists public.friendships (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);

create index if not exists friendships_user_high_idx
  on public.friendships (user_high);

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid references public.profiles (id) on delete cascade,
  target_email_mask text not null default '',
  target_email_hash text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (recipient_id is null or requester_id <> recipient_id)
);

-- Idempotent column migrations when re-running over an existing table
alter table public.friend_requests
  alter column recipient_id drop not null;
alter table public.friend_requests
  add column if not exists target_email_mask text not null default '';
alter table public.friend_requests
  add column if not exists target_email_hash text not null default '';

drop index if exists public.friend_requests_pending_pair_idx;
create unique index if not exists friend_requests_pending_pair_idx
  on public.friend_requests (least(requester_id, recipient_id), greatest(requester_id, recipient_id))
  where status = 'pending' and recipient_id is not null;

create unique index if not exists friend_requests_pending_target_hash_idx
  on public.friend_requests (requester_id, target_email_hash)
  where status = 'pending' and target_email_hash <> '';

create index if not exists friend_requests_recipient_pending_idx
  on public.friend_requests (recipient_id, created_at desc)
  where status = 'pending' and recipient_id is not null;

create index if not exists friend_requests_requester_pending_idx
  on public.friend_requests (requester_id, created_at desc)
  where status = 'pending';

create table if not exists public.friend_invite_codes (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  code text not null unique
    check (code ~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),
  expires_at timestamptz not null,
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists friend_invite_codes_creator_active_idx
  on public.friend_invite_codes (creator_id, expires_at desc)
  where used_at is null and revoked_at is null;

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  user_name text not null,
  storage_path text not null unique,
  caption text not null default ''
    check (char_length(caption) <= 60),
  sha256 text not null
    check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null
    check (size_bytes > 0 and size_bytes <= 512000),
  mime_type text not null
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  created_at timestamptz not null default now()
);

create index if not exists posts_created_at_desc_idx
  on public.posts (created_at desc);

create index if not exists posts_user_created_at_desc_idx
  on public.posts (user_id, created_at desc);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  user_name text not null default '',
  body text not null
    check (char_length(trim(body)) between 1 and 200),
  created_at timestamptz not null default now()
);

create index if not exists post_comments_post_created_idx
  on public.post_comments (post_id, created_at asc);

create table if not exists public.rpc_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  window_start timestamptz not null default now(),
  attempt_count integer not null default 1,
  primary key (user_id, action)
);

-- ----------------------------------------------------------------------------
-- 2. Auto-provision Profile on Auth Signup (+ Backfill Existing Users)
-- ----------------------------------------------------------------------------

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, nickname_set)
  values (new.id, '新朋友', false)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

insert into public.profiles (id, display_name, nickname_set)
select u.id, '新朋友', false
from auth.users u
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Internal Security Helpers in Non-Exposed `private` Schema
-- ----------------------------------------------------------------------------

create or replace function private.mask_email(p_email text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text := lower(trim(coalesce(p_email, '')));
  v_at integer := position('@' in v_clean);
  v_local text;
  v_domain text;
begin
  if v_at <= 1 then
    return '待确认邮箱';
  end if;
  v_local := left(v_clean, v_at - 1);
  v_domain := substring(v_clean from v_at + 1);
  return left(v_local, 1) || '***@' || v_domain;
end;
$$;

create or replace function private.is_friend_of_me(other_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null or other_id is null or auth.uid() = other_id then false
    else exists (
      select 1
      from public.friendships f
      where f.user_low = least(auth.uid(), other_id)
        and f.user_high = greatest(auth.uid(), other_id)
    )
  end;
$$;

create or replace function private.has_incoming_request_from(requester_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is null or requester_uid is null or auth.uid() = requester_uid then false
    else exists (
      select 1
      from public.friend_requests r
      where r.status = 'pending'
        and r.requester_id = requester_uid
        and r.recipient_id = auth.uid()
    )
  end;
$$;

create or replace function private.can_me_read_photo_path(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_folder text;
  v_owner_id uuid;
begin
  if v_uid is null or object_name is null then
    return false;
  end if;
  if position('..' in object_name) > 0
     or object_name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[A-Za-z0-9._-]+$' then
    return false;
  end if;

  v_folder := split_part(object_name, '/', 1);
  v_owner_id := v_folder::uuid;

  if v_owner_id = v_uid then
    return true;
  end if;

  -- Friends may read only while friendship is active AND the post still exists
  return private.is_friend_of_me(v_owner_id)
    and exists (
      select 1
      from public.posts p
      where p.storage_path = object_name
        and p.user_id = v_owner_id
    );
end;
$$;

create or replace function private.consume_rate_limit(
  p_user_id uuid,
  p_action text,
  p_max_attempts integer,
  p_window_minutes integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.rpc_rate_limits%rowtype;
  v_window interval := make_interval(mins => p_window_minutes);
begin
  perform pg_advisory_xact_lock(hashtext('chime_rl_' || p_user_id::text || '_' || p_action));

  select * into v_row
  from public.rpc_rate_limits
  where user_id = p_user_id and action = p_action
  for update;

  if not found then
    insert into public.rpc_rate_limits (user_id, action, window_start, attempt_count)
    values (p_user_id, p_action, now(), 1);
    return true;
  end if;

  if v_row.window_start + v_window <= now() then
    update public.rpc_rate_limits
    set window_start = now(), attempt_count = 1
    where user_id = p_user_id and action = p_action;
    return true;
  end if;

  if v_row.attempt_count >= p_max_attempts then
    return false;
  end if;

  update public.rpc_rate_limits
  set attempt_count = attempt_count + 1
  where user_id = p_user_id and action = p_action;
  return true;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Rolling 60-Minute Cooldown & Post Integrity Trigger
-- ----------------------------------------------------------------------------

create or replace function private.enforce_post_insert_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_display_name text;
  v_last_created timestamptz;
  v_remaining integer;
begin
  v_uid := coalesce(auth.uid(), new.user_id);
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  -- Enforce server-authoritative ownership & timestamp (prevents cooldown bypass and feed pinning)
  new.user_id := v_uid;
  new.created_at := now();

  -- Strictly single-level `<uid>/<filename>` path (prevents spoofing or traversal)
  if position('..' in new.storage_path) > 0
     or new.storage_path !~ ('^' || v_uid::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'INVALID_STORAGE_PATH' using errcode = '42501';
  end if;

  new.caption := left(trim(coalesce(new.caption, '')), 60);

  -- Populate canonical display_name from profiles
  select p.display_name into v_display_name
  from public.profiles p
  where p.id = v_uid;

  if v_display_name is null then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001';
  end if;
  new.user_name := v_display_name;

  -- Serialize concurrent uploads by the same user
  perform pg_advisory_xact_lock(hashtext('chime_post_' || v_uid::text));

  select created_at into v_last_created
  from public.posts
  where user_id = v_uid
    and created_at > now() - interval '60 minutes'
  order by created_at desc
  limit 1;

  if v_last_created is not null then
    v_remaining := greatest(
      1,
      ceil(extract(epoch from (v_last_created + interval '60 minutes' - now())))::integer
    );
    raise exception 'COOLDOWN_ACTIVE:%', v_remaining
      using errcode = 'P0001',
            hint = 'You may upload 1 photo per rolling 60 minutes. Delete your latest photo to retake.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_post_insert_rules on public.posts;
create trigger trg_enforce_post_insert_rules
  before insert on public.posts
  for each row execute function private.enforce_post_insert_rules();

create or replace function private.can_me_view_post(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.posts p
      where p.id = p_post_id
        and (
          p.user_id = auth.uid()
          or exists (
            select 1
            from public.friendships f
            where f.user_low = least(auth.uid(), p.user_id)
              and f.user_high = greatest(auth.uid(), p.user_id)
          )
        )
    );
$$;

create or replace function private.enforce_comment_insert_rules()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_display_name text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  new.user_id := auth.uid();
  new.created_at := now();
  new.body := trim(coalesce(new.body, ''));

  if char_length(new.body) < 1 or char_length(new.body) > 200 then
    raise exception 'INVALID_COMMENT_LENGTH';
  end if;

  if not private.can_me_view_post(new.post_id) then
    raise exception 'POST_NOT_ACCESSIBLE';
  end if;

  select p.display_name into v_display_name
  from public.profiles p
  where p.id = auth.uid();

  new.user_name := coalesce(nullif(trim(v_display_name), ''), '新朋友');
  return new;
end;
$$;

drop trigger if exists trg_enforce_comment_insert_rules on public.post_comments;
create trigger trg_enforce_comment_insert_rules
  before insert on public.post_comments
  for each row execute function private.enforce_comment_insert_rules();

-- ----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) Policies — Strict Friend-Only Access
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friend_invite_codes enable row level security;
alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.rpc_rate_limits enable row level security;

-- profiles (self, accepted friends, or senders of incoming pending requests ONLY)
drop policy if exists "profiles_select_self_or_friends_or_pending" on public.profiles;
drop policy if exists "profiles_select_self_friends_or_incoming_requesters" on public.profiles;
create policy "profiles_select_self_friends_or_incoming_requesters"
  on public.profiles for select
  to authenticated
  using (
    auth.uid() = id
    or private.is_friend_of_me(id)
    or private.has_incoming_request_from(id)
  );

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- friendships (INSERT/UPDATE disabled for clients; managed solely via SECURITY DEFINER RPCs)
drop policy if exists "friendships_select_participant" on public.friendships;
create policy "friendships_select_participant"
  on public.friendships for select
  to authenticated
  using (auth.uid() = user_low or auth.uid() = user_high);

drop policy if exists "friendships_delete_participant" on public.friendships;
create policy "friendships_delete_participant"
  on public.friendships for delete
  to authenticated
  using (auth.uid() = user_low or auth.uid() = user_high);

-- friend_requests (SELECT restricted to recipient ONLY so requesters cannot inspect raw recipient_id;
-- outgoing listing & cancellation are handled strictly via SECURITY DEFINER RPCs)
drop policy if exists "friend_requests_select_participant" on public.friend_requests;
drop policy if exists "friend_requests_select_recipient" on public.friend_requests;
create policy "friend_requests_select_recipient"
  on public.friend_requests for select
  to authenticated
  using (auth.uid() = recipient_id);

drop policy if exists "friend_requests_delete_outgoing_pending" on public.friend_requests;

-- friend_invite_codes (only creator can view own codes; generation/redemption via RPCs)
drop policy if exists "invite_codes_select_creator" on public.friend_invite_codes;
create policy "invite_codes_select_creator"
  on public.friend_invite_codes for select
  to authenticated
  using (auth.uid() = creator_id);

-- posts (strict self + accepted friends only; unfriending revokes access immediately)
drop policy if exists "posts_select_self_or_friends" on public.posts;
create policy "posts_select_self_or_friends"
  on public.posts for select
  to authenticated
  using (
    auth.uid() = user_id
    or private.is_friend_of_me(user_id)
  );

drop policy if exists "posts_insert_self" on public.posts;
create policy "posts_insert_self"
  on public.posts for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and position('..' in storage_path) = 0
    and storage_path ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
  );

drop policy if exists "posts_delete_self" on public.posts;
create policy "posts_delete_self"
  on public.posts for delete
  to authenticated
  using (auth.uid() = user_id);

-- post_comments (strict mutual-friend visibility: viewer must be able to view
-- the post AND must be either the comment author or a friend of the comment author,
-- so non-friends never see each other's comments under a mutual friend's photo)
drop policy if exists "post_comments_select_viewable" on public.post_comments;
create policy "post_comments_select_viewable"
  on public.post_comments for select
  to authenticated
  using (
    private.can_me_view_post(post_id)
    and (
      auth.uid() = user_id
      or private.is_friend_of_me(user_id)
    )
  );

drop policy if exists "post_comments_insert_viewable" on public.post_comments;
create policy "post_comments_insert_viewable"
  on public.post_comments for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and private.can_me_view_post(post_id)
  );

drop policy if exists "post_comments_delete_author_or_post_owner" on public.post_comments;
create policy "post_comments_delete_author_or_post_owner"
  on public.post_comments for delete
  to authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1
      from public.posts p
      where p.id = post_id
        and p.user_id = auth.uid()
    )
  );

-- rpc_rate_limits: RLS enabled with NO client policies (server RPCs only)

-- ----------------------------------------------------------------------------
-- 6. Private Storage Bucket `photos` + Friend-Only Storage RLS
-- ----------------------------------------------------------------------------
-- NOTE: `public = false` ensures raw object URLs cannot be accessed anonymously.
-- Short-lived Signed URLs (5-minute TTL) require passing the SELECT policy below.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'photos',
  'photos',
  false,
  512000,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 512000,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "photos_upload_own_folder" on storage.objects;
create policy "photos_upload_own_folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and name ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
  );

drop policy if exists "photos_select_self_or_friends" on storage.objects;
create policy "photos_select_self_or_friends"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'photos'
    and private.can_me_read_photo_path(name)
  );

drop policy if exists "photos_delete_own_folder" on storage.objects;
create policy "photos_delete_own_folder"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and name ~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
  );

-- Clean up any legacy public-schema helper functions from prior deployments
drop function if exists public.are_friends(uuid, uuid);
drop function if exists public.has_pending_request_with(uuid, uuid);
drop function if exists public.can_read_photo_path(text, uuid);
drop function if exists public.consume_rate_limit(uuid, text, integer, integer);
drop function if exists public.handle_new_auth_user();
drop function if exists public.enforce_post_insert_rules();

-- ----------------------------------------------------------------------------
-- 7. SECURITY DEFINER RPCs (Dynamic Codes, Email Requests, Friends, Cooldown)
-- ----------------------------------------------------------------------------

-- Update own nickname & sync existing posts' display snapshot
create or replace function public.update_my_nickname(p_display_name text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_display_name, ''));
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;
  if char_length(v_clean) < 1 or char_length(v_clean) > 24 then
    raise exception 'INVALID_NICKNAME' using errcode = '22023';
  end if;

  insert into public.profiles (id, display_name, nickname_set, updated_at)
  values (v_uid, v_clean, true, now())
  on conflict (id) do update
    set display_name = excluded.display_name,
        nickname_set = true,
        updated_at = now()
  returning * into v_profile;

  update public.posts
  set user_name = v_clean
  where user_id = v_uid;

  return v_profile;
end;
$$;

-- Server-authoritative rolling 60-minute cooldown check
create or replace function public.get_upload_cooldown()
returns table (
  can_upload boolean,
  last_post_at timestamptz,
  next_allowed_at timestamptz,
  remaining_seconds integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_last timestamptz;
  v_next timestamptz;
  v_rem integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select p.created_at into v_last
  from public.posts p
  where p.user_id = v_uid
    and p.created_at > now() - interval '60 minutes'
  order by p.created_at desc
  limit 1;

  if v_last is null then
    return query select true, null::timestamptz, null::timestamptz, 0;
  else
    v_next := v_last + interval '60 minutes';
    v_rem := greatest(1, ceil(extract(epoch from (v_next - now())))::integer);
    return query select false, v_last, v_next, v_rem;
  end if;
end;
$$;

-- Create a new 8-char, 10-minute, single-use dynamic code (revokes previous active codes)
create or replace function public.create_invite_code()
returns table (
  id uuid,
  code text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text;
  v_idx integer;
  v_attempt integer := 0;
  v_row public.friend_invite_codes;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not private.consume_rate_limit(v_uid, 'create_code', 30, 15) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  -- Revoke any currently active codes for this user
  update public.friend_invite_codes
  set revoked_at = now()
  where creator_id = v_uid
    and used_at is null
    and revoked_at is null;

  loop
    v_attempt := v_attempt + 1;
    if v_attempt > 10 then
      raise exception 'CODE_GENERATION_FAILED' using errcode = 'P0001';
    end if;

    v_bytes := gen_random_bytes(8);
    v_code := '';
    for v_idx in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_idx) % length(v_alphabet)) + 1, 1);
    end loop;

    begin
      insert into public.friend_invite_codes (creator_id, code, expires_at)
      values (v_uid, v_code, now() + interval '10 minutes')
      returning * into v_row;
      exit;
    exception when unique_violation then
      -- Retry on rare collision
    end;
  end loop;

  return query select v_row.id, v_row.code, v_row.expires_at;
end;
$$;

create or replace function public.revoke_invite_codes()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  update public.friend_invite_codes
  set revoked_at = now()
  where creator_id = v_uid
    and used_at is null
    and revoked_at is null;
end;
$$;

-- Atomic single-use redemption of a dynamic code -> immediate mutual friendship
create or replace function public.redeem_invite_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_norm text := upper(regexp_replace(trim(coalesce(p_code, '')), '[^A-Za-z0-9]', '', 'g'));
  v_code_row public.friend_invite_codes;
  v_creator_name text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if not private.consume_rate_limit(v_uid, 'redeem_code', 10, 15) then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', '尝试过于频繁，请 15 分钟后再试');
  end if;

  if char_length(v_norm) <> 8 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_CODE', 'message', '请输入有效的 8 位动态码');
  end if;

  -- Lock matching code row atomically to enforce single-use under concurrency
  select * into v_code_row
  from public.friend_invite_codes
  where code = v_norm
  for update;

  if not found or v_code_row.revoked_at is not null or v_code_row.used_at is not null or v_code_row.expires_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'CODE_UNAVAILABLE', 'message', '动态码无效、已被使用或已过期');
  end if;

  if v_code_row.creator_id = v_uid then
    return jsonb_build_object('ok', false, 'code', 'CANNOT_REDEEM_OWN', 'message', '不能使用自己生成的动态码');
  end if;

  if private.is_friend_of_me(v_code_row.creator_id) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_FRIENDS', 'message', '你们已经是好友了');
  end if;

  update public.friend_invite_codes
  set used_by = v_uid,
      used_at = now()
  where id = v_code_row.id;

  insert into public.friendships (user_low, user_high)
  values (least(v_uid, v_code_row.creator_id), greatest(v_uid, v_code_row.creator_id))
  on conflict do nothing;

  -- Clean up any pending email request between the pair
  update public.friend_requests
  set status = 'accepted', updated_at = now()
  where status = 'pending'
    and recipient_id is not null
    and least(requester_id, recipient_id) = least(v_uid, v_code_row.creator_id)
    and greatest(requester_id, recipient_id) = greatest(v_uid, v_code_row.creator_id);

  select display_name into v_creator_name
  from public.profiles
  where id = v_code_row.creator_id;

  return jsonb_build_object(
    'ok', true,
    'friendId', v_code_row.creator_id,
    'friendName', coalesce(v_creator_name, '好友'),
    'message', '已成功添加好友，现在可以实时互看照片'
  );
end;
$$;

-- Exact email search with rate-limiting & true anti-enumeration -> creates pending request
create or replace function public.request_friend_by_email(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, auth, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_self_email text;
  v_target_id uuid;
  v_incoming_exists boolean;
  v_mask text;
  v_hash text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_EMAIL', 'message', '请输入有效的邮箱地址');
  end if;

  if not private.consume_rate_limit(v_uid, 'email_search', 8, 15) then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', '邮箱搜索频率过高，请 15 分钟后再试');
  end if;

  select lower(u.email) into v_self_email
  from auth.users u
  where u.id = v_uid;

  if v_self_email = v_email then
    return jsonb_build_object('ok', false, 'code', 'CANNOT_ADD_SELF', 'message', '不能向自己的邮箱发送好友申请');
  end if;

  select u.id into v_target_id
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_target_id is not null and private.is_friend_of_me(v_target_id) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_FRIENDS', 'message', '你们已经是好友了');
  end if;

  if v_target_id is not null then
    select exists (
      select 1 from public.friend_requests
      where requester_id = v_target_id
        and recipient_id = v_uid
        and status = 'pending'
    ) into v_incoming_exists;

    if v_incoming_exists then
      return jsonb_build_object('ok', false, 'code', 'INCOMING_EXISTS', 'message', '对方已向你发送好友申请，请在下方收件箱中直接同意');
    end if;

    -- Ensure target has a profile row before inserting FK
    insert into public.profiles (id, display_name, nickname_set)
    values (v_target_id, '新朋友', false)
    on conflict (id) do nothing;
  end if;

  v_mask := private.mask_email(v_email);
  v_hash := encode(extensions.digest(v_email, 'sha256'), 'hex');

  -- Insert a pending outgoing record whether or not the target email is registered
  -- so outgoing request lists NEVER act as an account-existence or nickname oracle.
  insert into public.friend_requests (
    requester_id,
    recipient_id,
    target_email_mask,
    target_email_hash,
    status
  )
  values (v_uid, v_target_id, v_mask, v_hash, 'pending')
  on conflict do nothing;

  return jsonb_build_object(
    'ok', true,
    'code', 'SUBMITTED',
    'message', '若该邮箱已注册 ChimeCam，好友申请已发出，请等待对方同意'
  );
end;
$$;

-- Recipient accepts or rejects a pending friend request
create or replace function public.respond_friend_request(
  p_request_id uuid,
  p_accept boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.friend_requests;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_req
  from public.friend_requests
  where id = p_request_id
    and recipient_id = v_uid
    and status = 'pending'
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '好友申请不存在或已处理');
  end if;

  update public.friend_requests
  set status = case when p_accept then 'accepted' else 'rejected' end,
      updated_at = now()
  where id = v_req.id;

  if p_accept then
    insert into public.friendships (user_low, user_high)
    values (least(v_req.requester_id, v_req.recipient_id), greatest(v_req.requester_id, v_req.recipient_id))
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'accepted', p_accept,
    'message', case when p_accept then '已同意好友申请' else '已拒绝好友申请' end
  );
end;
$$;

-- Requester cancels their own pending outgoing friend request without exposing recipient_id
create or replace function public.cancel_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  delete from public.friend_requests
  where id = p_request_id
    and requester_id = v_uid
    and status = 'pending';
end;
$$;

create or replace function public.get_my_friends()
returns table (
  friend_id uuid,
  display_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  return query
  select
    case when f.user_low = v_uid then f.user_high else f.user_low end as friend_id,
    p.display_name,
    f.created_at
  from public.friendships f
  join public.profiles p
    on p.id = case when f.user_low = v_uid then f.user_high else f.user_low end
  where f.user_low = v_uid or f.user_high = v_uid
  order by f.created_at desc;
end;
$$;

create or replace function public.get_friend_requests()
returns table (
  id uuid,
  direction text,
  other_user_id uuid,
  other_display_name text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  return query
  select
    combined.req_id,
    combined.req_direction,
    combined.req_other_user_id,
    combined.req_other_display_name,
    combined.req_created_at
  from (
    select
      r.id as req_id,
      'incoming'::text as req_direction,
      r.requester_id as req_other_user_id,
      p.display_name as req_other_display_name,
      r.created_at as req_created_at
    from public.friend_requests r
    join public.profiles p on p.id = r.requester_id
    where r.status = 'pending'
      and r.recipient_id = v_uid

    union all

    -- Outgoing requests deliberately withhold recipient_id & profile display_name
    -- until the recipient accepts, preventing email enumeration and profile scraping.
    select
      r.id as req_id,
      'outgoing'::text as req_direction,
      null::uuid as req_other_user_id,
      coalesce(nullif(r.target_email_mask, ''), '待确认好友') as req_other_display_name,
      r.created_at as req_created_at
    from public.friend_requests r
    where r.status = 'pending'
      and r.requester_id = v_uid
  ) as combined
  order by combined.req_created_at desc;
end;
$$;

create or replace function public.unfriend_user(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  delete from public.friendships
  where user_low = least(v_uid, p_friend_id)
    and user_high = greatest(v_uid, p_friend_id);
end;
$$;

-- Restrict helper/RPC execution strictly: revoke from public, anon, AND authenticated first
-- (Supabase default privileges grant EXECUTE in public to anon/authenticated explicitly).
revoke all on function private.mask_email(text) from public, anon, authenticated;
revoke all on function private.consume_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function private.handle_new_auth_user() from public, anon, authenticated;
revoke all on function private.enforce_post_insert_rules() from public, anon, authenticated;
revoke all on function private.enforce_comment_insert_rules() from public, anon, authenticated;

revoke all on function private.is_friend_of_me(uuid) from public, anon, authenticated;
revoke all on function private.has_incoming_request_from(uuid) from public, anon, authenticated;
revoke all on function private.can_me_read_photo_path(text) from public, anon, authenticated;
revoke all on function private.can_me_view_post(uuid) from public, anon, authenticated;
grant execute on function private.is_friend_of_me(uuid) to authenticated;
grant execute on function private.has_incoming_request_from(uuid) to authenticated;
grant execute on function private.can_me_read_photo_path(text) to authenticated;
grant execute on function private.can_me_view_post(uuid) to authenticated;

-- Explicit minimal table privileges for authenticated users (RLS still enforces row isolation)
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, delete on table public.posts to authenticated;
grant select, insert, delete on table public.post_comments to authenticated;
grant select on table public.friend_invite_codes to authenticated;
grant select on table public.friendships to authenticated;
grant select on table public.friend_requests to authenticated;

revoke all on function public.update_my_nickname(text) from public, anon, authenticated;
revoke all on function public.get_upload_cooldown() from public, anon, authenticated;
revoke all on function public.create_invite_code() from public, anon, authenticated;
revoke all on function public.revoke_invite_codes() from public, anon, authenticated;
revoke all on function public.redeem_invite_code(text) from public, anon, authenticated;
revoke all on function public.request_friend_by_email(text) from public, anon, authenticated;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon, authenticated;
revoke all on function public.cancel_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.get_my_friends() from public, anon, authenticated;
revoke all on function public.get_friend_requests() from public, anon, authenticated;
revoke all on function public.unfriend_user(uuid) from public, anon, authenticated;

grant execute on function public.update_my_nickname(text) to authenticated;
grant execute on function public.get_upload_cooldown() to authenticated;
grant execute on function public.create_invite_code() to authenticated;
grant execute on function public.revoke_invite_codes() to authenticated;
grant execute on function public.redeem_invite_code(text) to authenticated;
grant execute on function public.request_friend_by_email(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;
grant execute on function public.get_my_friends() to authenticated;
grant execute on function public.get_friend_requests() to authenticated;
grant execute on function public.unfriend_user(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Supabase Realtime Publication (Posts, Friendships & Friend Requests)
-- ----------------------------------------------------------------------------

alter table public.posts replica identity full;
alter table public.post_comments replica identity full;
alter table public.friendships replica identity full;
alter table public.friend_requests replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts'
  ) then
    alter publication supabase_realtime add table public.posts;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_comments'
  ) then
    alter publication supabase_realtime add table public.post_comments;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friend_requests'
  ) then
    alter publication supabase_realtime add table public.friend_requests;
  end if;
end $$;
