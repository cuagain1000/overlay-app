-- Day 3: licences, devices, answers, webhook idempotency.
-- Run in the Supabase SQL editor. Keep this file identical to what was run.

create table if not exists public.licenses (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid references auth.users(id) on delete set null,
  email                  text,
  stripe_customer_id     text not null unique,
  stripe_subscription_id text unique,
  -- 24 hex chars, no extension needed: gen_random_uuid() is core since PG13
  key                    text not null unique
                         default substr(replace(gen_random_uuid()::text, '-', ''), 1, 24),
  plan                   text not null default 'monthly',
  status                 text not null default 'active',
  seats                  int  not null default 2,
  current_period_end     timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create table if not exists public.devices (
  id          uuid primary key default gen_random_uuid(),
  license_id  uuid not null references public.licenses(id) on delete cascade,
  fingerprint text not null,
  platform    text,
  last_seen   timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  unique (license_id, fingerprint)
);

create table if not exists public.answers (
  id            bigserial primary key,
  license_id    uuid references public.licenses(id) on delete set null,
  user_id       uuid references auth.users(id) on delete set null,
  model         text,
  latency_ms    int,
  input_tokens  int,
  output_tokens int,
  cost_usd      numeric(10,6) not null default 0,
  created_at    timestamptz not null default now()
);

-- one row per Stripe event; the primary key makes webhook replays no-ops
create table if not exists public.stripe_events (
  id           text primary key,
  type         text not null,
  processed_at timestamptz not null default now()
);

create index if not exists devices_license_idx  on public.devices (license_id);
create index if not exists answers_license_idx  on public.answers (license_id, created_at desc);
create index if not exists licenses_email_idx   on public.licenses (lower(email));

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists licenses_touch on public.licenses;
create trigger licenses_touch before update on public.licenses
for each row execute function public.touch_updated_at();

alter table public.licenses      enable row level security;
alter table public.devices       enable row level security;
alter table public.answers       enable row level security;
alter table public.stripe_events enable row level security;

-- Supabase no longer exposes new tables to its API by default, so access is granted
-- here: full for the server, read-only for logged-in users, none for anonymous callers.
revoke all on public.licenses, public.devices, public.answers, public.stripe_events
  from anon, authenticated;
grant select, insert, update, delete
  on public.licenses, public.devices, public.answers, public.stripe_events
  to service_role;
grant usage, select on sequence public.answers_id_seq to service_role;
grant select on public.licenses, public.devices, public.answers to authenticated;

-- read-only for the logged-in owner; every write goes through the service role
create policy "own licence: select" on public.licenses
  for select to authenticated using (auth.uid() = user_id);

create policy "own devices: select" on public.devices
  for select to authenticated using (
    exists (select 1 from public.licenses l
            where l.id = devices.license_id and l.user_id = auth.uid())
  );

create policy "own answers: select" on public.answers
  for select to authenticated using (
    exists (select 1 from public.licenses l
            where l.id = answers.license_id and l.user_id = auth.uid())
  );

-- stripe_events has RLS on and no policies => service role only. Correct.
