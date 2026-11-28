-- SPEC 10: ninos inscriptos (schema de referencia, seccion 4).
-- room_id nullable por el modelo; allergy_tags se guarda tal cual se tipea
-- (decision del usuario: convencion ingles queda para normalizacion futura).
create table public.children (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.rooms(id),
  full_name text not null,
  birth_date date not null,
  enrolled_at date not null,
  medical_notes text,
  allergy_tags text[] not null default '{}',
  photo_consent boolean not null default true,
  status public.child_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.children enable row level security;
