create table public.planner_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.planner_spaces(id) on delete cascade,
  token_hash text not null unique,
  invited_email text,
  space_label text not null default 'Espacio familiar',
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  check (invited_email is null or invited_email = lower(btrim(invited_email))),
  check (char_length(btrim(space_label)) between 1 and 60)
);

create index planner_invites_space_idx on public.planner_invites (space_id);
create index planner_invites_email_idx on public.planner_invites (invited_email) where invited_email is not null;

alter table public.planner_invites enable row level security;
revoke all on public.planner_invites from public, anon, authenticated;
grant select (id, space_id, invited_email, space_label, created_at, expires_at, used_at, revoked_at)
  on public.planner_invites to authenticated;

create policy planner_invites_owner_read on public.planner_invites
  for select to authenticated
  using (
    exists (
      select 1 from public.planner_spaces s
      where s.id = space_id and s.owner_id = (select auth.uid())
    )
  );

create policy planner_invites_invitee_read on public.planner_invites
  for select to authenticated
  using (
    invited_email is not null
    and used_at is null
    and revoked_at is null
    and expires_at > now()
    and invited_email = lower(coalesce((select auth.jwt()) ->> 'email', ''))
  );

create or replace function planner_internal.save_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  leaving boolean := current_setting('planner.leaving', true) = 'on';
  joining boolean := current_setting('planner.joining', true) = 'on';
begin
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

create or replace function public.create_family_invite(
  target_space_id uuid,
  target_email text default null,
  label text default 'Espacio familiar'
) returns table (
  id uuid,
  token text,
  invited_email text,
  space_label text,
  expires_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  sp public.planner_spaces;
  clean_email text := nullif(lower(btrim(coalesce(target_email, ''))), '');
  clean_label text := coalesce(nullif(btrim(coalesce(label, '')), ''), 'Espacio familiar');
  active_count integer;
  raw_token text;
  hashed text;
  inv public.planner_invites;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;
  select * into sp from public.planner_spaces
    where planner_spaces.id = target_space_id
      and planner_spaces.owner_id = me
      and planner_spaces.kind = 'family';
  if not found then
    raise exception 'Espacio familiar no disponible';
  end if;
  if cardinality(sp.members) >= 12 then
    raise exception 'Se alcanzó el límite de 12 integrantes';
  end if;
  select count(*) into active_count from public.planner_invites i
    where i.space_id = target_space_id
      and i.used_at is null
      and i.revoked_at is null
      and i.expires_at > now();
  if active_count >= 20 then
    raise exception 'Hay demasiadas invitaciones pendientes. Revocá alguna antes de crear otra.';
  end if;
  if char_length(clean_label) > 60 then
    raise exception 'El nombre del espacio debe tener hasta 60 caracteres';
  end if;
  if clean_email is not null then
    if clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'El correo ingresado no es válido';
    end if;
    if my_email <> '' and clean_email = my_email then
      raise exception 'No podés invitarte a tu propio espacio';
    end if;
  end if;
  raw_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  hashed := encode(sha256(convert_to(raw_token, 'UTF8')), 'hex');
  insert into public.planner_invites (space_id, token_hash, invited_email, space_label, created_by)
    values (target_space_id, hashed, clean_email, clean_label, me)
    returning * into inv;
  return query select inv.id, raw_token, inv.invited_email, inv.space_label, inv.expires_at;
end
$$;
revoke all on function public.create_family_invite(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_family_invite(uuid, text, text) to authenticated;

create or replace function public.accept_family_invite(
  invite_token text default null,
  invite_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  inv public.planner_invites;
  sp public.planner_spaces;
  clean_token text := nullif(btrim(coalesce(invite_token, '')), '');
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;
  if clean_token is not null then
    select * into inv from public.planner_invites
      where token_hash = encode(sha256(convert_to(clean_token, 'UTF8')), 'hex')
      for update;
  elsif invite_id is not null then
    select * into inv from public.planner_invites
      where id = invite_id
        and invited_email is not null
        and invited_email = my_email
      for update;
  else
    raise exception 'Invitación inválida';
  end if;

  if not found then
    raise exception 'Invitación no encontrada o sin permiso';
  end if;
  if inv.used_at is not null or inv.revoked_at is not null or inv.expires_at <= now() then
    raise exception 'La invitación venció o ya fue utilizada';
  end if;
  if inv.invited_email is not null and inv.invited_email <> my_email then
    raise exception 'Esta invitación está reservada para otra cuenta de correo';
  end if;

  select * into sp from public.planner_spaces where id = inv.space_id for update;
  if not found or sp.kind <> 'family' then
    raise exception 'El espacio familiar ya no está disponible';
  end if;
  if sp.owner_id = me then
    raise exception 'Ya sos el titular de este espacio';
  end if;
  if me = any(sp.members) then
    update public.planner_invites set used_at = now(), used_by = me where id = inv.id;
    return sp.id;
  end if;
  if cardinality(sp.members) >= 12 then
    raise exception 'El espacio ya alcanzó el límite de 12 integrantes';
  end if;

  perform set_config('planner.joining', 'on', true);
  update public.planner_spaces
    set members = array_append(members, me)
    where id = sp.id;
  update public.planner_invites
    set used_at = now(), used_by = me
    where id = inv.id;
  return sp.id;
end
$$;
revoke all on function public.accept_family_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_family_invite(text, uuid) to authenticated;

create or replace function public.revoke_family_invite(target_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  updated integer;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;
  update public.planner_invites i
    set revoked_at = now()
    from public.planner_spaces s
    where i.id = target_invite_id
      and i.space_id = s.id
      and s.owner_id = me
      and i.used_at is null
      and i.revoked_at is null;
  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'Invitación no disponible';
  end if;
end
$$;
revoke all on function public.revoke_family_invite(uuid) from public, anon, authenticated;
grant execute on function public.revoke_family_invite(uuid) to authenticated;

create or replace function public.decline_family_invite(target_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  updated integer;
begin
  if me is null then
    raise exception 'Acceso denegado';
  end if;
  update public.planner_invites
    set revoked_at = now()
    where id = target_invite_id
      and invited_email is not null
      and invited_email = my_email
      and used_at is null
      and revoked_at is null;
  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'Invitación no disponible';
  end if;
end
$$;
revoke all on function public.decline_family_invite(uuid) from public, anon, authenticated;
grant execute on function public.decline_family_invite(uuid) to authenticated;
