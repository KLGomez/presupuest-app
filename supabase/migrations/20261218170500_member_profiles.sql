-- Devuelve solo el nombre legible (sin correo completo) de las personas
-- que pertenecen a un espacio al que el usuario actual tiene acceso.
create or replace function public.space_member_profiles(target_space_id uuid)
returns table (
  id uuid,
  display_name text,
  is_owner boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  sp public.planner_spaces;
begin
  if caller is null then
    raise exception 'Iniciá sesión para ver los integrantes.';
  end if;

  select * into sp
  from public.planner_spaces
  where public.planner_spaces.id = target_space_id
    and (public.planner_spaces.owner_id = caller or caller = any(public.planner_spaces.members));

  if not found then
    raise exception 'No tenés acceso a este espacio.';
  end if;

  return query
  select
    u.id,
    coalesce(
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'name'), ''),
      nullif(btrim(split_part(coalesce(u.email, ''), '@', 1)), ''),
      'Integrante'
    ) as display_name,
    (u.id = sp.owner_id) as is_owner
  from auth.users u
  where u.id = sp.owner_id or u.id = any(sp.members)
  order by (u.id = sp.owner_id) desc, display_name asc;
end;
$$;

revoke all on function public.space_member_profiles(uuid) from public, anon, authenticated;
grant execute on function public.space_member_profiles(uuid) to authenticated;
