-- Particionado de entradas por espacio (Fase 5A):
-- 1. Tabla normalizada public.planner_space_entries con RLS por membresía e initPlan.
-- 2. Backfill idempotente desde planner_spaces.payload->'entries'.
-- 3. Trigger espejo para compatibilidad con escrituras legacy en planner_spaces.payload.
-- 4. RPCs SECURITY DEFINER para lectura delta, sincronización parcial y reemplazo total.
-- 5. Actualización de due_maturities_to_notify para leer directamente de planner_space_entries.

alter table public.planner_spaces
  add column if not exists entries_partitioned boolean not null default false;

create table if not exists public.planner_space_entries (
  space_id uuid not null references public.planner_spaces(id) on delete cascade,
  entry_key text not null,
  revision integer not null default 1 check (revision >= 1),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (space_id, entry_key),
  check (
    (entry_key in ('planner-cards', 'planner-categories') and jsonb_typeof(data) = 'array')
    or (entry_key ~ '^planner-\d{4}-(0[1-9]|1[0-2])$' and jsonb_typeof(data) = 'object')
  ),
  check (octet_length(data::text) <= 500000)
);

create index if not exists planner_space_entries_space_rev_idx
  on public.planner_space_entries (space_id, revision);

create index if not exists planner_space_entries_key_space_idx
  on public.planner_space_entries (entry_key, space_id);

alter table public.planner_space_entries enable row level security;

revoke all on public.planner_space_entries from public, anon, authenticated;
grant select on public.planner_space_entries to authenticated;

drop policy if exists planner_space_entries_read on public.planner_space_entries;
create policy planner_space_entries_read on public.planner_space_entries
  for select to authenticated
  using (
    exists (
      select 1
      from public.planner_spaces s
      where s.id = planner_space_entries.space_id
        and (
          s.owner_id = (select auth.uid())
          or (select auth.uid()) = any(s.members)
        )
    )
  );

-- Helpers internos (no expuestos a public, anon ni authenticated).

create or replace function planner_internal.valid_entry(k text, v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if k is null or v is null then
    return false;
  end if;
  if octet_length(v::text) > 500000 then
    return false;
  end if;
  if k in ('planner-cards', 'planner-categories') then
    return jsonb_typeof(v) = 'array';
  elsif k ~ '^planner-\d{4}-(0[1-9]|1[0-2])$' then
    return jsonb_typeof(v) = 'object';
  end if;
  return false;
end;
$$;
revoke all on function planner_internal.valid_entry(text, jsonb) from public, anon, authenticated;

create or replace function planner_internal.snapshot_space_entries(target_space_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'version', 1,
    'entries', coalesce(jsonb_object_agg(pe.entry_key, pe.data), '{}'::jsonb)
  )
  from public.planner_space_entries pe
  where pe.space_id = target_space_id;
$$;
revoke all on function planner_internal.snapshot_space_entries(uuid) from public, anon, authenticated;

-- Actualización de save_version: evita duplicar snapshots o incrementar revision dos veces
-- cuando el cambio proviene de las RPCs delta (planner.delta_sync = 'on').

create or replace function planner_internal.save_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  leaving boolean := current_setting('planner.leaving', true) = 'on';
  joining boolean := current_setting('planner.joining', true) = 'on';
begin
  if current_setting('planner.delta_sync', true) = 'on' then
    return new;
  end if;
  if auth.uid() is null or (
    auth.uid() <> old.owner_id
    and not (auth.uid() = any(old.members))
    and not (
      joining
      and new.members = array_append(old.members, auth.uid())
      and new.payload is not distinct from old.payload
    )
  ) then
    raise exception 'Acceso denegado';
  end if;
  if not planner_internal.valid_payload_entries(new.payload) then
    raise exception 'Formato de datos inválido';
  end if;
  if new.members is distinct from old.members then
    if not (
      auth.uid() = old.owner_id
      or (
        leaving
        and auth.uid() = any(old.members)
        and new.members = array_remove(old.members, auth.uid())
        and new.payload is not distinct from old.payload
      )
      or (
        joining
        and auth.uid() <> old.owner_id
        and not (auth.uid() = any(old.members))
        and new.members = array_append(old.members, auth.uid())
        and new.payload is not distinct from old.payload
      )
    ) then
      raise exception 'Solo el titular modifica integrantes';
    end if;
    if old.owner_id = any(new.members) then
      raise exception 'El titular no debe figurar en integrantes';
    end if;
    if (select count(distinct x) from unnest(new.members) as x) <> cardinality(new.members) then
      raise exception 'Integrantes duplicados';
    end if;
  end if;
  if new.payload is distinct from old.payload then
    if not exists (
      select 1 from public.planner_versions
      where space_id = old.id and saved_at > now() - interval '30 seconds'
    ) then
      insert into public.planner_versions(space_id,revision,payload) values(old.id,old.revision,old.payload);
      delete from public.planner_versions where space_id = old.id and revision in (
        select revision from public.planner_versions where space_id = old.id order by revision desc offset 20
      );
    end if;
  end if;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function planner_internal.save_version() from public, anon, authenticated;

-- Backfill idempotente desde planner_spaces.payload->'entries' hacia planner_space_entries.
-- Se ejecuta después de actualizar save_version() para poder usar el flag planner.delta_sync.

do $$
declare
  prev_delta text := current_setting('planner.delta_sync', true);
  prev_skip text := current_setting('planner.skip_payload_mirror', true);
begin
  perform set_config('planner.delta_sync', 'on', true);
  perform set_config('planner.skip_payload_mirror', 'on', true);

  insert into public.planner_space_entries (
    space_id,
    entry_key,
    revision,
    data,
    updated_at,
    updated_by
  )
  select
    sp.id,
    e.key,
    greatest(1, sp.revision),
    e.value,
    coalesce(sp.updated_at, now()),
    sp.owner_id
  from public.planner_spaces sp
  cross join lateral jsonb_each(sp.payload->'entries') as e(key, value)
  where sp.payload is not null
    and jsonb_typeof(sp.payload->'entries') = 'object'
    and planner_internal.valid_entry(e.key, e.value)
  on conflict (space_id, entry_key) do nothing;

  update public.planner_spaces
    set entries_partitioned = true
  where not entries_partitioned;

  perform set_config('planner.delta_sync', coalesce(prev_delta, ''), true);
  perform set_config('planner.skip_payload_mirror', coalesce(prev_skip, ''), true);
end $$;

-- Trigger espejo: mantiene sincronizada planner_space_entries ante escrituras legacy en payload.

create or replace function planner_internal.mirror_payload_to_entries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('planner.skip_payload_mirror', true) = 'on' then
    return new;
  end if;
  if new.payload is null or jsonb_typeof(new.payload->'entries') <> 'object' then
    return new;
  end if;

  delete from public.planner_space_entries pe
  where pe.space_id = new.id
    and not ((new.payload->'entries') ? pe.entry_key);

  insert into public.planner_space_entries (
    space_id,
    entry_key,
    revision,
    data,
    updated_at,
    updated_by
  )
  select
    new.id,
    e.key,
    greatest(1, new.revision),
    e.value,
    now(),
    auth.uid()
  from jsonb_each(new.payload->'entries') as e(key, value)
  where planner_internal.valid_entry(e.key, e.value)
  on conflict (space_id, entry_key) do update
    set data = excluded.data,
        revision = excluded.revision,
        updated_at = now(),
        updated_by = auth.uid()
    where public.planner_space_entries.data is distinct from excluded.data;

  return new;
end;
$$;
revoke all on function planner_internal.mirror_payload_to_entries() from public, anon, authenticated;

drop trigger if exists planner_spaces_mirror_entries on public.planner_spaces;
create trigger planner_spaces_mirror_entries
  after insert or update of payload on public.planner_spaces
  for each row
  execute function planner_internal.mirror_payload_to_entries();

-- RPCs públicas SECURITY DEFINER para lectura y escritura delta.

create or replace function public.read_space_delta(
  target_space_id uuid,
  since_revision integer default -1
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_since integer := coalesce(since_revision, -1);
  sp public.planner_spaces%rowtype;
  v_entries jsonb;
  v_all_keys jsonb;
begin
  if me is null then
    return null;
  end if;

  select * into sp
  from public.planner_spaces
  where id = target_space_id;

  if not found or (sp.owner_id <> me and not (me = any(sp.members))) then
    return null;
  end if;

  if v_since >= 0 and sp.revision = v_since then
    return jsonb_build_object(
      'id', sp.id,
      'owner_id', sp.owner_id,
      'kind', sp.kind,
      'revision', sp.revision,
      'members', sp.members,
      'unchanged', true
    );
  end if;

  if v_since < 0 or not sp.entries_partitioned then
    if sp.entries_partitioned then
      select coalesce(jsonb_object_agg(pe.entry_key, pe.data), '{}'::jsonb)
        into v_entries
      from public.planner_space_entries pe
      where pe.space_id = sp.id;
    elsif sp.payload is not null and jsonb_typeof(sp.payload->'entries') = 'object' then
      v_entries := sp.payload->'entries';
    else
      v_entries := '{}'::jsonb;
    end if;

    return jsonb_build_object(
      'id', sp.id,
      'owner_id', sp.owner_id,
      'kind', sp.kind,
      'revision', sp.revision,
      'members', sp.members,
      'unchanged', false,
      'full', true,
      'entries', v_entries
    );
  end if;

  select coalesce(jsonb_object_agg(pe.entry_key, pe.data), '{}'::jsonb)
    into v_entries
  from public.planner_space_entries pe
  where pe.space_id = sp.id
    and pe.revision > v_since;

  select coalesce(jsonb_agg(pe.entry_key order by pe.entry_key), '[]'::jsonb)
    into v_all_keys
  from public.planner_space_entries pe
  where pe.space_id = sp.id;

  return jsonb_build_object(
    'id', sp.id,
    'owner_id', sp.owner_id,
    'kind', sp.kind,
    'revision', sp.revision,
    'members', sp.members,
    'unchanged', false,
    'full', false,
    'entries', v_entries,
    'all_keys', v_all_keys
  );
end;
$$;
revoke all on function public.read_space_delta(uuid, integer) from public, anon, authenticated;
grant execute on function public.read_space_delta(uuid, integer) to authenticated;

create or replace function public.sync_space_entries(
  target_space_id uuid,
  expected_revision integer,
  upserts jsonb default '{}'::jsonb,
  deletes text[] default '{}'::text[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sp public.planner_spaces%rowtype;
  v_upserts jsonb := coalesce(upserts, '{}'::jsonb);
  v_deletes text[] := coalesce(deletes, '{}'::text[]);
  v_next_revision integer;
  v_has_changes boolean;
  v_snapshot jsonb;
  prev_delta text;
  prev_skip text;
  k text;
  v jsonb;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;

  select * into sp
  from public.planner_spaces
  where id = target_space_id
  for update;

  if not found or (sp.owner_id <> me and not (me = any(sp.members))) then
    raise exception 'Acceso denegado';
  end if;

  if sp.revision is distinct from expected_revision then
    return null;
  end if;

  if jsonb_typeof(v_upserts) <> 'object' then
    raise exception 'Formato de datos inválido';
  end if;

  for k, v in select key, value from jsonb_each(v_upserts) loop
    if not planner_internal.valid_entry(k, v) then
      raise exception 'Formato de datos inválido';
    end if;
  end loop;

  v_has_changes := (
    not sp.entries_partitioned
    and (v_upserts <> '{}'::jsonb or cardinality(v_deletes) > 0)
  )
  or exists (
    select 1
    from jsonb_each(v_upserts) as e(key, value)
    left join public.planner_space_entries pe
      on pe.space_id = sp.id and pe.entry_key = e.key
    where pe.entry_key is null or pe.data is distinct from e.value
  )
  or exists (
    select 1
    from public.planner_space_entries pe
    where pe.space_id = sp.id
      and pe.entry_key = any(v_deletes)
  );

  if v_has_changes then
    if not exists (
      select 1
      from public.planner_versions
      where space_id = sp.id
        and saved_at > now() - interval '30 seconds'
    ) then
      if sp.entries_partitioned then
        v_snapshot := planner_internal.snapshot_space_entries(sp.id);
      else
        v_snapshot := sp.payload;
      end if;

      insert into public.planner_versions (space_id, revision, payload)
      values (sp.id, sp.revision, v_snapshot);

      delete from public.planner_versions
      where space_id = sp.id
        and revision in (
          select revision
          from public.planner_versions
          where space_id = sp.id
          order by revision desc
          offset 20
        );
    end if;
  end if;

  v_next_revision := sp.revision + 1;

  delete from public.planner_space_entries
  where space_id = sp.id
    and entry_key = any(v_deletes);

  insert into public.planner_space_entries (
    space_id,
    entry_key,
    revision,
    data,
    updated_at,
    updated_by
  )
  select
    sp.id,
    e.key,
    v_next_revision,
    e.value,
    now(),
    me
  from jsonb_each(v_upserts) as e(key, value)
  on conflict (space_id, entry_key) do update
    set data = excluded.data,
        revision = excluded.revision,
        updated_at = now(),
        updated_by = me
    where public.planner_space_entries.data is distinct from excluded.data;

  prev_delta := current_setting('planner.delta_sync', true);
  prev_skip := current_setting('planner.skip_payload_mirror', true);
  perform set_config('planner.delta_sync', 'on', true);
  perform set_config('planner.skip_payload_mirror', 'on', true);

  update public.planner_spaces
    set revision = v_next_revision,
        entries_partitioned = true,
        payload = '{"version":1,"entries":{}}'::jsonb,
        updated_at = now()
  where id = sp.id;

  perform set_config('planner.delta_sync', coalesce(prev_delta, ''), true);
  perform set_config('planner.skip_payload_mirror', coalesce(prev_skip, ''), true);

  return v_next_revision;
end;
$$;
revoke all on function public.sync_space_entries(uuid, integer, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.sync_space_entries(uuid, integer, jsonb, text[]) to authenticated;

create or replace function public.replace_space_entries(
  target_space_id uuid,
  expected_revision integer,
  entries jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sp public.planner_spaces%rowtype;
  v_entries jsonb := coalesce(entries, '{}'::jsonb);
  v_next_revision integer;
  v_snapshot jsonb;
  prev_delta text;
  prev_skip text;
  k text;
  v jsonb;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;

  select * into sp
  from public.planner_spaces
  where id = target_space_id
  for update;

  if not found or (sp.owner_id <> me and not (me = any(sp.members))) then
    raise exception 'Acceso denegado';
  end if;

  if sp.revision is distinct from expected_revision then
    return null;
  end if;

  if jsonb_typeof(v_entries) <> 'object' then
    raise exception 'Formato de datos inválido';
  end if;

  for k, v in select key, value from jsonb_each(v_entries) loop
    if not planner_internal.valid_entry(k, v) then
      raise exception 'Formato de datos inválido';
    end if;
  end loop;

  if not exists (
    select 1
    from public.planner_versions
    where space_id = sp.id
      and saved_at > now() - interval '30 seconds'
  ) then
    if sp.entries_partitioned then
      v_snapshot := planner_internal.snapshot_space_entries(sp.id);
    else
      v_snapshot := sp.payload;
    end if;

    insert into public.planner_versions (space_id, revision, payload)
    values (sp.id, sp.revision, v_snapshot);

    delete from public.planner_versions
    where space_id = sp.id
      and revision in (
        select revision
        from public.planner_versions
        where space_id = sp.id
        order by revision desc
        offset 20
      );
  end if;

  v_next_revision := sp.revision + 1;

  delete from public.planner_space_entries
  where space_id = sp.id;

  insert into public.planner_space_entries (
    space_id,
    entry_key,
    revision,
    data,
    updated_at,
    updated_by
  )
  select
    sp.id,
    e.key,
    v_next_revision,
    e.value,
    now(),
    me
  from jsonb_each(v_entries) as e(key, value);

  prev_delta := current_setting('planner.delta_sync', true);
  prev_skip := current_setting('planner.skip_payload_mirror', true);
  perform set_config('planner.delta_sync', 'on', true);
  perform set_config('planner.skip_payload_mirror', 'on', true);

  update public.planner_spaces
    set revision = v_next_revision,
        entries_partitioned = true,
        payload = '{"version":1,"entries":{}}'::jsonb,
        updated_at = now()
  where id = sp.id;

  perform set_config('planner.delta_sync', coalesce(prev_delta, ''), true);
  perform set_config('planner.skip_payload_mirror', coalesce(prev_skip, ''), true);

  return v_next_revision;
end;
$$;
revoke all on function public.replace_space_entries(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.replace_space_entries(uuid, integer, jsonb) to authenticated;

-- Actualización de due_maturities_to_notify para consultar planner_space_entries.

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
      pe.data as month_data,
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
    join public.planner_space_entries pe
      on pe.space_id = sp.id
     and pe.entry_key = mk.month_key
    where jsonb_typeof(pe.data->'maturities') = 'array'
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
    cross join lateral jsonb_array_elements(cm.month_data->'maturities') as m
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

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.due_maturities_to_notify(timestamptz) to service_role;
  end if;
end $$;
