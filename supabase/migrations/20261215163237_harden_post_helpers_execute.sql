-- SPEC 12 · harden_post_helpers_execute
-- Los helpers SECURITY DEFINER de posts heredaban EXECUTE de PUBLIC, así que
-- anon podía llamarlos por RPC (advisor 0028). Cierra el grant: solo
-- authenticated los necesita (las policies son TO authenticated).
-- Misma corrección que les falta a los helpers de la SPEC 11 (preexistentes,
-- fuera del alcance de este spec).

revoke execute on function public.author_daycare_id(uuid) from public;
grant execute on function public.author_daycare_id(uuid) to authenticated;

revoke execute on function public.can_read_post(uuid) from public;
grant execute on function public.can_read_post(uuid) to authenticated;

revoke execute on function public.is_parent_of_tagged_child(uuid) from public;
grant execute on function public.is_parent_of_tagged_child(uuid) to authenticated;

revoke execute on function public.is_parent_of_tagged_child_path(text) from public;
grant execute on function public.is_parent_of_tagged_child_path(text) to authenticated;

revoke execute on function public.is_post_author(uuid) from public;
grant execute on function public.is_post_author(uuid) to authenticated;

revoke execute on function public.is_staff_of_post(uuid) from public;
grant execute on function public.is_staff_of_post(uuid) to authenticated;

revoke execute on function public.post_author_daycare_id(uuid) from public;
grant execute on function public.post_author_daycare_id(uuid) to authenticated;

revoke execute on function public.post_in_daycare_path(text, uuid) from public;
grant execute on function public.post_in_daycare_path(text, uuid) to authenticated;
