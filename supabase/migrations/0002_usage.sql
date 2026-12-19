-- Day 4: answer timing and daily usage counting.
-- Run in the Supabase SQL editor. Keep this file identical to what was run.

alter table public.answers
  add column if not exists device_id      uuid references public.devices(id) on delete set null,
  add column if not exists mode           text not null default 'code',
  add column if not exists status         text not null default 'ok',
  add column if not exists error          text,
  add column if not exists first_token_ms int,
  add column if not exists image_bytes    int;

-- one row per licence per UTC day
create table if not exists public.usage_daily (
  license_id    uuid not null references public.licenses(id) on delete cascade,
  day           date not null default (now() at time zone 'utc')::date,
  requests      int not null default 0,
  input_tokens  bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd      numeric(12,6) not null default 0,
  primary key (license_id, day)
);

alter table public.usage_daily enable row level security;
revoke all on public.usage_daily from anon, authenticated;
grant select, insert, update, delete on public.usage_daily to service_role;

-- Takes one answer from today's allowance: returns how many are used, or -1 at the cap.
-- The update locks the row, so parallel requests queue up and cannot pass the cap together.
create or replace function public.consume_quota(p_license uuid, p_cap int)
returns int language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  used int;
begin
  insert into public.usage_daily (license_id, day) values (p_license, today)
  on conflict (license_id, day) do nothing;

  update public.usage_daily set requests = requests + 1
  where license_id = p_license and day = today and requests < p_cap
  returning requests into used;

  return coalesce(used, -1);
end;
$$;

-- An upsert, because an answer that starts before midnight can finish on a day with no row yet.
create or replace function public.add_usage(p_license uuid, p_in bigint, p_out bigint, p_cost numeric)
returns void language sql set search_path = '' as $$
  insert into public.usage_daily as u (license_id, input_tokens, output_tokens, cost_usd)
  values (p_license, p_in, p_out, p_cost)
  on conflict (license_id, day) do update set
    input_tokens  = u.input_tokens  + excluded.input_tokens,
    output_tokens = u.output_tokens + excluded.output_tokens,
    cost_usd      = u.cost_usd      + excluded.cost_usd;
$$;

-- New functions are open to everyone by default; only the server may call these.
revoke execute on function public.consume_quota(uuid, int) from public, anon, authenticated;
revoke execute on function public.add_usage(uuid, bigint, bigint, numeric) from public, anon, authenticated;
grant execute on function public.consume_quota(uuid, int) to service_role;
grant execute on function public.add_usage(uuid, bigint, bigint, numeric) to service_role;
