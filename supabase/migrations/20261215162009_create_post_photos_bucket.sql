-- SPEC 12 · create_post_photos_bucket
-- Bucket privado post-photos: subida directa del cliente con la sesión del
-- usuario, sin service role. Paths: {daycare_id}/{post_id}/{position}.{ext}
-- (la guardería del prefijo es la del autor del post).
-- Tope de 5 MB por archivo (la validación de cantidad/type es del modal).

insert into storage.buckets (id, name, public, file_size_limit)
values ('post-photos', 'post-photos', false, 5242880)
on conflict (id) do nothing;

-- ============ helpers de path (text, sin casts que rompan con basura) ============

-- ¿Existe un post con ese id (texto del segmento 2 del path) en esa guardería?
create or replace function public.post_in_daycare_path(p_post_id text, p_daycare_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.posts p
    join public.users u on u.id = p.author_id
    where p.id::text = p_post_id
      and u.daycare_id = p_daycare_id
  )
$$;

-- ¿Ese post está etiquetado a algún hijo vinculado al padre actual?
create or replace function public.is_parent_of_tagged_child_path(p_post_id text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.current_user_role() = 'parent'
    and exists (
      select 1
      from public.post_children pc
      join public.parent_children pch on pch.child_id = pc.child_id
      where pc.post_id::text = p_post_id
        and pch.parent_id = (select auth.uid())
    )
$$;

revoke execute on function public.post_in_daycare_path(text, uuid) from anon;
revoke execute on function public.is_parent_of_tagged_child_path(text) from anon;

-- ============ policies de storage.objects (bucket post-photos) ============
-- Escrituras: staff/admin de la guardería del prefijo, y el post del
-- segmento 2 debe existir en esa guardería.
-- Lectura: staff/admin de la guardería del prefijo, o padres de la guardería
-- con un hijo etiquetado en el post del path (necesitan signed URLs).

create policy "post_photos_objects_staff_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'post-photos'
    and public.current_user_role() in ('staff', 'admin')
    and split_part(name, '/', 1) = public.my_daycare_id()::text
    and public.post_in_daycare_path(split_part(name, '/', 2), public.my_daycare_id())
  );

create policy "post_photos_objects_staff_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'post-photos'
    and public.current_user_role() in ('staff', 'admin')
    and split_part(name, '/', 1) = public.my_daycare_id()::text
    and public.post_in_daycare_path(split_part(name, '/', 2), public.my_daycare_id())
  )
  with check (
    bucket_id = 'post-photos'
    and public.current_user_role() in ('staff', 'admin')
    and split_part(name, '/', 1) = public.my_daycare_id()::text
    and public.post_in_daycare_path(split_part(name, '/', 2), public.my_daycare_id())
  );

create policy "post_photos_objects_staff_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'post-photos'
    and public.current_user_role() in ('staff', 'admin')
    and split_part(name, '/', 1) = public.my_daycare_id()::text
    and public.post_in_daycare_path(split_part(name, '/', 2), public.my_daycare_id())
  );

create policy "post_photos_objects_members_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'post-photos'
    and split_part(name, '/', 1) = public.my_daycare_id()::text
    and (
      public.current_user_role() in ('staff', 'admin')
      or (
        public.current_user_role() = 'parent'
        and public.is_parent_of_tagged_child_path(split_part(name, '/', 2))
      )
    )
  );
