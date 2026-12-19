-- Day 5: devices, their tokens, and a record of activations.
-- Run in the Supabase SQL editor. Keep this file identical to what was run.

-- revoked_at is set by hand to block a device for good. A customer who removes their own
-- device deletes its row instead, which frees the place and lets it come back later.
alter table public.devices
  add column if not exists app_version text,
  add column if not exists revoked_at  timestamptz;

-- Only SHA-256 hashes are kept, so a copy of this table lets nobody in.
create table if not exists public.device_tokens (
  token_hash text primary key,
  device_id  uuid not null references public.devices(id) on delete cascade,
  kind       text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Many new devices on one licence in a short time suggests a shared key.
create table if not exists public.activation_attempts (
  id          bigserial primary key,
  license_id  uuid not null references public.licenses(id) on delete cascade,
  fingerprint text not null,
  outcome     text not null,
  created_at  timestamptz not null default now()
);

create index if not exists device_tokens_device_idx        on public.device_tokens (device_id);
create index if not exists activation_attempts_license_idx on public.activation_attempts (license_id, created_at desc);

alter table public.device_tokens       enable row level security;
alter table public.activation_attempts enable row level security;
revoke all on public.device_tokens, public.activation_attempts from anon, authenticated;
grant select, insert, update, delete on public.device_tokens, public.activation_attempts to service_role;
grant usage, select on sequence public.activation_attempts_id_seq to service_role;

-- Gives a computer one of the licence's places. Outcome: new, existing, full or revoked.
create or replace function public.activate_device(
  p_license uuid, p_fingerprint text, p_platform text, p_app_version text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  places  int;
  used    int;
  device  public.devices;
  outcome text;
begin
  -- Locks the licence, so two computers activating together cannot both take the last place.
  select seats into strict places from public.licenses where id = p_license for update;

  select * into device from public.devices
  where license_id = p_license and fingerprint = p_fingerprint;

  select count(*) into used from public.devices
  where license_id = p_license and revoked_at is null;

  if device.revoked_at is not null then
    outcome := 'revoked';
  elsif device.id is not null then
    outcome := 'existing';
    update public.devices set last_seen = now(), app_version = p_app_version where id = device.id;
  elsif used >= places then
    outcome := 'full';
  else
    outcome := 'new';
    used := used + 1;
    insert into public.devices (license_id, fingerprint, platform, app_version)
    values (p_license, p_fingerprint, p_platform, p_app_version)
    returning * into device;
  end if;

  insert into public.activation_attempts (license_id, fingerprint, outcome)
  values (p_license, p_fingerprint, outcome);

  return jsonb_build_object('outcome', outcome, 'device_id', device.id, 'used', used, 'seats', places);
end;
$$;

-- Replaces all of a device's tokens with a new pair. When p_spent is given, that refresh
-- token must still exist: it is used up here, so it works once even if sent twice at once.
create or replace function public.issue_tokens(
  p_device uuid, p_access text, p_access_expires timestamptz,
  p_refresh text, p_refresh_expires timestamptz, p_spent text default null
) returns boolean language plpgsql set search_path = '' as $$
begin
  if p_spent is not null then
    delete from public.device_tokens
    where token_hash = p_spent and device_id = p_device and kind = 'refresh';
    if not found then return false; end if;
  end if;

  delete from public.device_tokens where device_id = p_device;
  insert into public.device_tokens (token_hash, device_id, kind, expires_at) values
    (p_access,  p_device, 'access',  p_access_expires),
    (p_refresh, p_device, 'refresh', p_refresh_expires);
  return true;
end;
$$;

-- New functions are open to everyone by default; only the server may call these.
revoke execute on function public.activate_device(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.issue_tokens(uuid, text, timestamptz, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.activate_device(uuid, text, text, text) to service_role;
grant execute on function public.issue_tokens(uuid, text, timestamptz, text, timestamptz, text) to service_role;
