-- SPEC 12 · fix_posts_select_policy
-- La policy SELECT de posts usaba can_read_post(id), que busca el post en
-- public.posts para resolver la guardería del autor. Para un INSERT con
-- RETURNING (flujo real del action createPost de la app) la fila nueva aún
-- no es visible para ese lookup y la policy SELECT la rechaza aunque el
-- WITH CHECK de INSERT pase. Fix: la ruta staff lee la guardería del autor
-- directo de la fila (author_daycare_id(author_id)), sin autoreferencia a
-- posts. La ruta padre sigue usando el helper (los padres no insertan).
-- El resto de policies no cambia: sus USING operan sobre filas existentes.

create or replace function public.author_daycare_id(p_author_id uuid)
returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select daycare_id from public.users where id = p_author_id
$$;

revoke execute on function public.author_daycare_id(uuid) from anon;

drop policy "posts_select_staff_or_tagged_parent" on public.posts;
create policy "posts_select_staff_or_tagged_parent" on public.posts
  for select to authenticated
  using (
    (
      public.current_user_role() in ('staff', 'admin')
      and public.author_daycare_id(author_id) = public.my_daycare_id()
    )
    or public.is_parent_of_tagged_child(id)
  );
