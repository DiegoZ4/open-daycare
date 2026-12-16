-- SPEC 12 · allow_parent_read_daycare_staff_profiles
-- El feed embebe el autor del post via users!posts_author_id_fkey. Para un
-- parent, ese embed volvia NULL: las policies de users solo cubrian la fila
-- propia y el staff/admin de su daycare. Un parent necesita leer los perfiles
-- staff/admin de SU daycare para ver el nombre/avatar del autor de un post.
-- Least privilege: solo perfiles staff/admin de su daycare, nunca otros parents.
-- Reusa los helpers SECURITY DEFINER preexistentes current_user_role() y
-- my_daycare_id().

create policy "users_select_daycare_staff_for_parents"
  on public.users
  for select to authenticated
  using (
    public.current_user_role() = 'parent'
    and public.users.role in ('staff', 'admin')
    and public.users.daycare_id = public.my_daycare_id()
  );
