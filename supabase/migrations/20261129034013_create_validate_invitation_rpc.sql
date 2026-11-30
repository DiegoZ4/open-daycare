-- SPEC 11 · create_validate_invitation_rpc
-- Validación del código de invitación para el registro anónimo del padre
-- (/activate-account). SECURITY DEFINER porque invitations es deny-all para
-- anon/authenticated: la función expone solo el contexto de la invitación
-- pendiente y vigente. Convierte en 'expired' las pendientes vencidas.
--
-- Ejecutable por PUBLIC (default): la usa el anon en el registro.
create or replace function public.validate_invitation_by_code(p_code text)
returns table (
  invitation_id uuid,
  child_id uuid,
  child_full_name text,
  room_name text,
  daycare_id uuid,
  invited_name text,
  invited_email text,
  relationship public.relationship_type,
  expires_at timestamptz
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
    returning 1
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
    i.expires_at
  from public.invitations i
  join public.children c on c.id = i.child_id
  left join public.rooms r on r.id = c.room_id
  where i.code = upper(trim(p_code))
    and i.status = 'pending'
    and i.expires_at > now();
$$;
