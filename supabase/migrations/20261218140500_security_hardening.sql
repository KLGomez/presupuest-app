create or replace function planner_internal.valid_payload_entries(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v jsonb;
begin
  if p is null or p->'version' <> '1'::jsonb or jsonb_typeof(p->'entries') <> 'object' then
    return false;
  end if;
  for k, v in select key, value from jsonb_each(p->'entries') loop
    if k in ('planner-cards', 'planner-categories') then
      if jsonb_typeof(v) <> 'array' then
        return false;
      end if;
    elsif k ~ '^planner-\d{4}-(0[1-9]|1[0-2])$' then
      if jsonb_typeof(v) <> 'object' then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end
$$;
revoke all on function planner_internal.valid_payload_entries(jsonb) from public, anon, authenticated;

create or replace function planner_internal.save_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  leaving boolean := current_setting('planner.leaving', true) = 'on';
begin
  if auth.uid() is null or (auth.uid() <> old.owner_id and not (auth.uid() = any(old.members))) then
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

create or replace function public.leave_family_space(target_space_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  updated integer;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;
  perform set_config('planner.leaving', 'on', true);
  update public.planner_spaces
    set members = array_remove(members, me)
    where id = target_space_id
      and kind = 'family'
      and owner_id <> me
      and me = any(members);
  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'Espacio compartido no disponible';
  end if;
end
$$;
revoke all on function public.leave_family_space(uuid) from public, anon, authenticated;
grant execute on function public.leave_family_space(uuid) to authenticated;
