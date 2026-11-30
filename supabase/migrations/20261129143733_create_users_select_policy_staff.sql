-- SPEC 11 · create_users_select_policy_staff
-- El perfil del niño lista a los padres (nombre desde users via
-- parent_children). Hoy users_select_own solo permite la fila propia;
-- staff/admin necesitan leer los usuarios de su daycare. Los padres
-- conservan el acceso self-only.
create policy "users_select_own_daycare_staff" on public.users
  for select to authenticated
  using (
    public.current_user_role() in ('staff', 'admin')
    and daycare_id = public.my_daycare_id()
  );
