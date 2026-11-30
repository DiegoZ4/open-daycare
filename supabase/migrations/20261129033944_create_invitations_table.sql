-- SPEC 11 · create_invitations_table
-- Invitaciones para vincular un padre con un niño. El staff genera un código
-- corto que se envía por email; el estado previo al signup se modela acá.

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id),
  invited_by uuid not null references public.users(id),
  full_name text not null,
  email text not null,
  relationship public.relationship_type not null,
  code text not null unique,
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.invitations enable row level security;

-- Búsquedas por niño (parentsSummary pendientes) y por código
create index invitations_child_id_idx on public.invitations (child_id);
