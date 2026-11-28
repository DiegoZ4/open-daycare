-- SPEC 10: estados de un nino (borrado logico en children).
create type public.child_status as enum ('active', 'archived');
