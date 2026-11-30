-- SPEC 11 · fix_validate_rpc_expired_visibility
-- El SELECT principal de una SQL function ve el snapshot PREVIO al CTE
-- data-modifying: las filas recién marcadas 'expired' no aparecían en la
-- rama expired, así que la PRIMERA validación de un código vencido
-- devolvía vacío (→ "El código no es válido."). Fix: la rama expired se
-- alimenta del RETURNING del CTE (recién marcadas) y de la tabla (ya
-- vencidas antes del snapshot).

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
    and i.status = 'expired'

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
  from marked_expired me
  join public.invitations i on i.id = me.id
  join public.children c on c.id = i.child_id
  left join public.rooms r on r.id = c.room_id;
$$;
