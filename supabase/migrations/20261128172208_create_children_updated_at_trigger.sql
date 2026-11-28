-- SPEC 10: mantiene updated_at en todo update de children
-- (cierra la decision diferida en la SPEC 08: ahora hay edicion).
-- search_path fijado y EXECUTE revocado: mismos hards del advisor que en
-- la SPEC 08 (function_search_path_mutable / ejecucion por RPC).
create or replace function public.set_children_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_children_updated_at
  before update on public.children
  for each row
  execute function public.set_children_updated_at();

revoke execute on function public.set_children_updated_at()
  from anon, authenticated, public;
