-- Cuota diaria por usuario para proteger el uso de la capa de IA (Python + LangChain + Gemini).
-- Solo modificable mediante RPC SECURITY DEFINER ejecutada por service_role.

create table if not exists public.ai_usage_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default (now() at time zone 'UTC')::date,
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.ai_usage_daily enable row level security;

revoke all on public.ai_usage_daily from public, anon, authenticated;

create or replace function public.claim_ai_quota(
  target_user_id uuid,
  daily_limit integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := greatest(1, least(200, coalesce(daily_limit, 20)));
  today_utc date := (now() at time zone 'UTC')::date;
  current_count integer;
begin
  if target_user_id is null then
    return jsonb_build_object(
      'allowed', false,
      'used', 0,
      'limit', lim,
      'remaining', 0
    );
  end if;

  insert into public.ai_usage_daily (user_id, usage_date, count, updated_at)
  values (target_user_id, today_utc, 1, now())
  on conflict (user_id, usage_date) do update
    set count = public.ai_usage_daily.count + 1,
        updated_at = now()
    where public.ai_usage_daily.count < lim
  returning count into current_count;

  if found then
    return jsonb_build_object(
      'allowed', true,
      'used', current_count,
      'limit', lim,
      'remaining', greatest(0, lim - current_count)
    );
  end if;

  select count into current_count
  from public.ai_usage_daily
  where user_id = target_user_id
    and usage_date = today_utc;

  current_count := coalesce(current_count, lim);
  return jsonb_build_object(
    'allowed', false,
    'used', current_count,
    'limit', lim,
    'remaining', 0
  );
end;
$$;

revoke all on function public.claim_ai_quota(uuid, integer) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_ai_quota(uuid, integer) to service_role;
  end if;
end $$;
