-- SPEC 10: salas de la guarderia (Soles, Lunas, Estrellas...).
-- Cada sala pertenece a un daycare (schema de referencia, seccion 3).
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  daycare_id uuid not null references public.daycares(id),
  name text not null,
  created_at timestamptz not null default now()
);

alter table public.rooms enable row level security;
