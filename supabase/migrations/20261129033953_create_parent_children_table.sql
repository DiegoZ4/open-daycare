-- SPEC 11 · create_parent_children_table
-- Vínculo padre ↔ niño (tabla intermedia, según schema de referencia).
-- Un padre puede tener varios hijos y un niño varios tutores.

create table public.parent_children (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references public.users(id),
  child_id uuid not null references public.children(id),
  relationship public.relationship_type not null,
  created_at timestamptz not null default now(),
  unique (parent_id, child_id)
);

alter table public.parent_children enable row level security;

-- Listados por niño (perfil, parentsSummary) y por padre (feed de familia)
create index parent_children_child_id_idx on public.parent_children (child_id);
create index parent_children_parent_id_idx on public.parent_children (parent_id);
