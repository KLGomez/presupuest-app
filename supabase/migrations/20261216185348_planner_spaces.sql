create schema if not exists planner_internal;
revoke all on schema planner_internal from public, anon, authenticated;

create table public.planner_spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('personal','family')),
  members uuid[] not null default '{}',
  revision integer not null default 0,
  payload jsonb not null default '{"version":1,"entries":{}}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (owner_id,kind),
  check (kind = 'family' or cardinality(members) = 0),
  check (cardinality(members) <= 12 and array_position(members,null) is null),
  check ((payload->'version' = '1'::jsonb and jsonb_typeof(payload->'entries') = 'object') is true
         and octet_length(payload::text) <= 4000000)
);
create table public.planner_versions (
  space_id uuid not null references public.planner_spaces(id) on delete cascade,
  revision integer not null,
  saved_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (space_id,revision)
);

alter table public.planner_spaces enable row level security;
alter table public.planner_versions enable row level security;
revoke all on public.planner_spaces,public.planner_versions from public,anon,authenticated;
grant select, insert(kind), update(payload,members) on public.planner_spaces to authenticated;
grant select on public.planner_versions to authenticated;

create policy planner_read on public.planner_spaces for select to authenticated
using (owner_id = (select auth.uid()) or (select auth.uid()) = any(members));
create policy planner_create on public.planner_spaces for insert to authenticated
with check (owner_id = (select auth.uid()) and cardinality(members) = 0);
create policy planner_edit on public.planner_spaces for update to authenticated
using (owner_id = (select auth.uid()) or (select auth.uid()) = any(members))
with check (owner_id = (select auth.uid()) or (select auth.uid()) = any(members));
create policy planner_history on public.planner_versions for select to authenticated
using (exists (select 1 from public.planner_spaces s where s.id = space_id and s.owner_id = (select auth.uid())));

create function planner_internal.save_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or (auth.uid() <> old.owner_id and not (auth.uid() = any(old.members))) then
    raise exception 'Acceso denegado';
  end if;
  if new.members is distinct from old.members and auth.uid() <> old.owner_id then
    raise exception 'Solo el titular modifica integrantes';
  end if;
  if new.payload is distinct from old.payload then
    insert into public.planner_versions(space_id,revision,payload) values(old.id,old.revision,old.payload);
    delete from public.planner_versions where space_id = old.id and revision in (
      select revision from public.planner_versions where space_id = old.id order by revision desc offset 20
    );
  end if;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function planner_internal.save_version() from public, anon, authenticated;
create trigger planner_version before update on public.planner_spaces
for each row execute function planner_internal.save_version();
