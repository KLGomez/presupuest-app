-- Preferencias de avisos de vencimientos por correo y registro anti-duplicado.
create table if not exists public.notification_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  email_due_alerts boolean not null default false,
  days_before integer not null default 1 check (days_before in (0, 1, 3)),
  timezone text not null default 'America/Argentina/Buenos_Aires' check (char_length(timezone) between 3 and 64),
  updated_at timestamptz not null default now()
);

create or replace function planner_internal.validate_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from pg_catalog.pg_timezone_names where name = new.timezone
  ) then
    raise exception 'Zona horaria inválida.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists notification_preferences_validate on public.notification_preferences;
create trigger notification_preferences_validate
  before insert or update on public.notification_preferences
  for each row execute function planner_internal.validate_notification_preferences();

alter table public.notification_preferences enable row level security;

revoke all on public.notification_preferences from public, anon, authenticated;
grant select,
  insert (user_id, email_due_alerts, days_before, timezone),
  update (email_due_alerts, days_before, timezone)
  on public.notification_preferences to authenticated;

drop policy if exists notification_preferences_select on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists notification_preferences_insert on public.notification_preferences;
create policy notification_preferences_insert on public.notification_preferences
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists notification_preferences_update on public.notification_preferences;
create policy notification_preferences_update on public.notification_preferences
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Registro interno de correos enviados (solo accesible por backend con service_role).
create table if not exists public.maturity_email_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  space_id uuid not null references public.planner_spaces(id) on delete cascade,
  maturity_id text not null,
  due_date date not null,
  sent_at timestamptz not null default now(),
  unique (user_id, space_id, maturity_id, due_date)
);

alter table public.maturity_email_logs enable row level security;
revoke all on public.maturity_email_logs from public, anon, authenticated;

-- Consulta interna para el cron de Vercel (solo service_role).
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
      (m->>'date')::date as due_date,
      coalesce(nullif(btrim(m->>'card'), ''), '') as card,
      coalesce(nullif(btrim(m->>'sequence'), ''), '') as sequence
    from candidate_months cm
    cross join lateral jsonb_array_elements(cm.payload->'entries'->cm.month_key->'maturities') as m
    where coalesce(m->>'status', '') = 'pending'
      and coalesce(m->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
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
  where e.due_date between e.local_today and e.window_end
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
