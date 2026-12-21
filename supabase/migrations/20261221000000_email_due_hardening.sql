-- Endurecimiento de avisos por correo:
-- 1. Rate limit para correos de prueba (columna solo modificable por service_role).
-- 2. Optimización initPlan en políticas RLS de notification_preferences.
-- 3. Parseo seguro de fechas en JSONB para evitar que una fecha imposible aborte el cron.

alter table public.notification_preferences
  add column if not exists last_test_email_at timestamptz;

-- Mantenemos privilegios mínimos explícitos: authenticated incluye user_id en UPDATE
-- para permitir el ON CONFLICT (user_id) DO UPDATE generado por PostgREST .upsert()
-- (protegido por RLS with check user_id = auth.uid()), sin acceso a last_test_email_at.
revoke all on public.notification_preferences from public, anon, authenticated;
grant select,
  insert (user_id, email_due_alerts, days_before, timezone),
  update (user_id, email_due_alerts, days_before, timezone)
  on public.notification_preferences to authenticated;

drop policy if exists notification_preferences_select on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists notification_preferences_insert on public.notification_preferences;
create policy notification_preferences_insert on public.notification_preferences
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists notification_preferences_update on public.notification_preferences;
create policy notification_preferences_update on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function planner_internal.safe_date(raw text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  parsed date;
begin
  if raw is null or raw !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  parsed := raw::date;
  if to_char(parsed, 'YYYY-MM-DD') <> raw then
    return null;
  end if;
  return parsed;
exception when others then
  return null;
end;
$$;
revoke all on function planner_internal.safe_date(text) from public, anon, authenticated;

create or replace function public.due_maturities_to_notify(target_now timestamptz default now())
returns table (
  user_id uuid,
  email text,
  display_name text,
  timezone text,
  days_before integer,
  space_id uuid,
  space_kind text,
  maturity_id text,
  service text,
  amount numeric,
  due_date date,
  card text,
  sequence text
)
language sql
stable
security definer
set search_path = ''
as $$
  with prefs as (
    select
      p.user_id,
      u.email,
      coalesce(
        nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
        nullif(btrim(u.raw_user_meta_data->>'name'), ''),
        nullif(btrim(split_part(coalesce(u.email, ''), '@', 1)), ''),
        'Hola'
      ) as display_name,
      p.timezone,
      p.days_before,
      (target_now at time zone p.timezone)::date as local_today,
      ((target_now at time zone p.timezone)::date + p.days_before) as window_end
    from public.notification_preferences p
    join auth.users u on u.id = p.user_id
    where p.email_due_alerts = true
      and u.email is not null
      and btrim(u.email) <> ''
  ),
  candidate_months as (
    select
      pr.*,
      sp.id as space_id,
      sp.kind as space_kind,
      sp.payload,
      mk.month_key
    from prefs pr
    join public.planner_spaces sp
      on sp.owner_id = pr.user_id or pr.user_id = any(sp.members)
    cross join lateral (
      select distinct mkey as month_key
      from unnest(array[
        'planner-' || to_char(pr.local_today, 'YYYY-MM'),
        'planner-' || to_char(pr.window_end, 'YYYY-MM')
      ]) as mkey
    ) mk
    where jsonb_typeof(sp.payload->'entries'->mk.month_key->'maturities') = 'array'
  ),
  expanded as (
    select
      cm.user_id,
      cm.email,
      cm.display_name,
      cm.timezone,
      cm.days_before,
      cm.local_today,
      cm.window_end,
      cm.space_id,
      cm.space_kind,
      coalesce(nullif(btrim(m->>'id'), ''), '') as maturity_id,
      coalesce(nullif(btrim(m->>'service'), ''), 'Vencimiento') as service,
      case
        when coalesce(m->>'amount', '') ~ '^\d+(\.\d+)?$' then (m->>'amount')::numeric
        else 0::numeric
      end as amount,
      planner_internal.safe_date(m->>'date') as due_date,
      coalesce(nullif(btrim(m->>'card'), ''), '') as card,
      coalesce(nullif(btrim(m->>'sequence'), ''), '') as sequence
    from candidate_months cm
    cross join lateral jsonb_array_elements(cm.payload->'entries'->cm.month_key->'maturities') as m
    where coalesce(m->>'status', '') = 'pending'
  )
  select
    e.user_id,
    e.email,
    e.display_name,
    e.timezone,
    e.days_before,
    e.space_id,
    e.space_kind,
    e.maturity_id,
    e.service,
    e.amount,
    e.due_date,
    e.card,
    e.sequence
  from expanded e
  where e.due_date is not null
    and e.due_date between e.local_today and e.window_end
    and e.maturity_id <> ''
    and not exists (
      select 1
      from public.maturity_email_logs l
      where l.user_id = e.user_id
        and l.space_id = e.space_id
        and l.maturity_id = e.maturity_id
        and l.due_date = e.due_date
    )
  order by e.user_id, e.due_date asc, e.service asc;
$$;
revoke all on function public.due_maturities_to_notify(timestamptz) from public, anon, authenticated;

-- Reserva atómicamente el envío de un correo de prueba respetando el cooldown (solo service_role).
create or replace function public.claim_test_email_slot(
  target_user_id uuid,
  cooldown_seconds integer default 300
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  wait_seconds integer := greatest(0, coalesce(cooldown_seconds, 300));
  claimed integer := 0;
begin
  if target_user_id is null then
    return false;
  end if;

  insert into public.notification_preferences (user_id, last_test_email_at)
  values (target_user_id, now())
  on conflict (user_id) do update
    set last_test_email_at = now()
    where public.notification_preferences.last_test_email_at is null
       or public.notification_preferences.last_test_email_at <= now() - make_interval(secs => wait_seconds);

  get diagnostics claimed = row_count;
  return claimed > 0;
end;
$$;
revoke all on function public.claim_test_email_slot(uuid, integer) from public, anon, authenticated;
