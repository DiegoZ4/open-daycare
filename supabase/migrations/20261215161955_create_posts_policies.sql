-- SPEC 12 · create_posts_policies
-- Policies RLS de posts, post_children y post_photos.
-- Las policies de posts necesitan leer post_children (y viceversa), así que
-- usan helpers SECURITY DEFINER que encapsulan las lecturas cruzadas y
-- bypasean RLS (mismo patrón que fix_invitation_policy_recursion, SPEC 11).
-- Sin auth.role() (deprecado): cada policy declara su rol con TO y los
-- predicados usan (select auth.uid()).

-- ============ helpers (los policy-only; anon no los necesita) ============

-- Guardería del autor del post (null si el post no existe).
create or replace function public.post_author_daycare_id(p_post_id uuid)
returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select u.daycare_id
  from public.posts p
  join public.users u on u.id = p.author_id
  where p.id = p_post_id
$$;

-- ¿El usuario actual es staff/admin de la guardería del autor del post?
create or replace function public.is_staff_of_post(p_post_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.current_user_role() in ('staff', 'admin')
    and public.post_author_daycare_id(p_post_id) = public.my_daycare_id()
$$;

-- ¿El post actual fue escrito por el usuario actual (que es staff/admin)?
create or replace function public.is_post_author(p_post_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.current_user_role() in ('staff', 'admin')
    and exists (
      select 1 from public.posts
      where id = p_post_id and author_id = (select auth.uid())
    )
$$;

-- ¿El post está etiquetado a algún hijo vinculado al padre actual?
create or replace function public.is_parent_of_tagged_child(p_post_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.current_user_role() = 'parent'
    and exists (
      select 1
      from public.post_children pc
      join public.parent_children pch on pch.child_id = pc.child_id
      where pc.post_id = p_post_id
        and pch.parent_id = (select auth.uid())
    )
$$;

-- Lectura de posts: staff/admin de la guardería del autor, o padre con un
-- hijo etiquetado. Un post sin etiquetas (anuncio general) lo ve todo el
-- staff de la guardería pero ningún padre (los anuncios reales etiquetan a
-- todos los niños activos desde la app).
create or replace function public.can_read_post(p_post_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.is_staff_of_post(p_post_id)
    or public.is_parent_of_tagged_child(p_post_id)
$$;

revoke execute on function public.post_author_daycare_id(uuid) from anon;
revoke execute on function public.is_staff_of_post(uuid) from anon;
revoke execute on function public.is_post_author(uuid) from anon;
revoke execute on function public.is_parent_of_tagged_child(uuid) from anon;
revoke execute on function public.can_read_post(uuid) from anon;

-- ============ posts ============

create policy "posts_select_staff_or_tagged_parent" on public.posts
  for select to authenticated
  using (public.can_read_post(id));

create policy "posts_insert_own_staff" on public.posts
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.current_user_role() in ('staff', 'admin')
  );

create policy "posts_update_author" on public.posts
  for update to authenticated
  using (public.is_post_author(id))
  with check (public.is_post_author(id));

-- Autor o admin de la misma guardería que el autor.
create policy "posts_delete_author_or_admin" on public.posts
  for delete to authenticated
  using (
    public.is_staff_of_post(id)
    and (
      public.is_post_author(id)
      or public.current_user_role() = 'admin'
    )
  );

-- ============ post_children (espeja el acceso al post padre) ============

create policy "post_children_select_staff_or_tagged_parent" on public.post_children
  for select to authenticated
  using (public.can_read_post(post_id));

create policy "post_children_insert_post_author" on public.post_children
  for insert to authenticated
  with check (public.is_post_author(post_id));

create policy "post_children_update_post_author" on public.post_children
  for update to authenticated
  using (public.is_post_author(post_id))
  with check (public.is_post_author(post_id));

create policy "post_children_delete_author_or_admin" on public.post_children
  for delete to authenticated
  using (
    public.is_staff_of_post(post_id)
    and (
      public.is_post_author(post_id)
      or public.current_user_role() = 'admin'
    )
  );

-- ============ post_photos (espeja el acceso al post padre) ============

create policy "post_photos_select_staff_or_tagged_parent" on public.post_photos
  for select to authenticated
  using (public.can_read_post(post_id));

create policy "post_photos_insert_post_author" on public.post_photos
  for insert to authenticated
  with check (public.is_post_author(post_id));

create policy "post_photos_update_post_author" on public.post_photos
  for update to authenticated
  using (public.is_post_author(post_id))
  with check (public.is_post_author(post_id));

create policy "post_photos_delete_author_or_admin" on public.post_photos
  for delete to authenticated
  using (
    public.is_staff_of_post(post_id)
    and (
      public.is_post_author(post_id)
      or public.current_user_role() = 'admin'
    )
  );
