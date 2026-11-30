-- SPEC 11 · update_validate_invitation_rpc
-- El registro necesita distinguir código inválido de vencido. La RPC ahora
-- devuelve 'valid' para la invitación pendiente vigente y 'expired' para las
-- vencidas (marcándolas en el pasaje). (drop primero: cambia el retorno)
-- Suma set_child_photo_consent: el checkbox del registro actualiza
-- children.photo_consent del niño vinculado; el padre no tiene policies de
-- UPDATE sobre children (decisión del spec), así que la escritura va por
-- acá, restringida a padres con vínculo existente.

drop function public.validate_invitation_by_code(text);

create function public.validate_invitation_by_code(p_code text)
returns table (
  invitation_id uuid,
  child_id uuid,
  child_full_name text,
  room_name text,
  daycare_id uuid,
  invited_name text,
  invited_email text,
  relationship public.relationship_type,
  expires_at timestamptz,
  invitation_state text
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with marked_expired as (
    update public.invitations
    set status = 'expired'
    where code = upper(trim(p_code))
      and status = 'pending'
      and expires_at <= now()
    returning id
  )
  select
    i.id,
    c.id,
    c.full_name,
    r.name,
    r.daycare_id,
    i.full_name,
    i.email,
    i.relationship,
    i.expires_at,
    'valid'::text
  from public.invitations i
  join public.children c on c.id = i.child_id
  left join public.rooms r on r.id = c.room_id
  where i.code = upper(trim(p_code))
    and i.status = 'pending'
    and i.expires_at > now()

  union all

  select
    i.id,
    c.id,
    c.full_name,
    r.name,
    r.daycare_id,
    i.full_name,
    i.email,
    i.relationship,
    i.expires_at,
    'expired'::text
  from public.invitations i
  join public.children c on c.id = i.child_id
  left join public.rooms r on r.id = c.room_id
  where i.code = upper(trim(p_code))
    and i.status = 'expired';
$$;

create or replace function public.set_child_photo_consent(p_child_id uuid, p_value boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.parent_children
    where parent_id = (select auth.uid())
      and child_id = p_child_id
  ) then
    raise exception 'parent is not linked to this child';
  end if;

  update public.children
  set photo_consent = p_value
  where id = p_child_id;
end;
$$;

revoke execute on function public.set_child_photo_consent(uuid, boolean) from anon;
