-- SPEC 11 · fix_invitation_policy_recursion
-- Las policies de create_invitation_link_policies se referenciaban entre sí
-- (children ↔ rooms ↔ parent_children) y Postgres detecta recursión infinita
-- al evaluarlas (42P17). Fix estándar: helpers SECURITY DEFINER que
-- encapsulan las lecturas cruzadas (bypasean RLS porque el owner no está
-- sujeto a él) y policies que solo llaman helpers / leen su propia tabla.

-- ============ helpers ============

create or replace function public.current_user_role()
returns public.user_role
language sql stable security definer set search_path = public, pg_temp
as $$
  select role from public.users where id = (select auth.uid())
$$;

create or replace function public.my_daycare_id()
returns uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select daycare_id from public.users where id = (select auth.uid())
$$;

-- ¿Es el usuario actual staff/admin del daycare dueño del niño?
create or replace function public.is_staff_of_child(p_child_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.children ch
    join public.rooms rm on rm.id = ch.room_id
    where ch.id = p_child_id
      and rm.daycare_id = public.my_daycare_id()
      and public.current_user_role() in ('staff', 'admin')
  )
$$;

-- Niños vinculados al padre actual (para children_select_linked).
create or replace function public.linked_child_ids()
returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select child_id from public.parent_children where parent_id = (select auth.uid())
$$;

-- Rooms de los niños vinculados al padre actual (para rooms_select_linked).
create or replace function public.linked_room_ids()
returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select ch.room_id
  from public.parent_children pc
  join public.children ch on ch.id = pc.child_id
  where pc.parent_id = (select auth.uid())
$$;

-- Los helpers son para las policies (authenticated); anon no los necesita.
revoke execute on function public.current_user_role() from anon;
revoke execute on function public.my_daycare_id() from anon;
revoke execute on function public.is_staff_of_child(uuid) from anon;
revoke execute on function public.linked_child_ids() from anon;
revoke execute on function public.linked_room_ids() from anon;

-- ============ invitations ============

drop policy "invitations_select_visible" on public.invitations;
create policy "invitations_select_visible" on public.invitations
  for select to authenticated
  using (
    public.is_staff_of_child(child_id)
    or (
      status = 'pending'
      and lower(email) = lower((select auth.email()))
    )
  );

drop policy "invitations_insert_own_daycare" on public.invitations;
create policy "invitations_insert_own_daycare" on public.invitations
  for insert to authenticated
  with check (
    public.is_staff_of_child(child_id)
    and invited_by = (select auth.uid())
  );

drop policy "invitations_update_visible" on public.invitations;
create policy "invitations_update_visible" on public.invitations
  for update to authenticated
  using (
    public.is_staff_of_child(child_id)
    or (
      status = 'pending'
      and lower(email) = lower((select auth.email()))
    )
  )
  with check (
    public.is_staff_of_child(child_id)
    or (
      lower(email) = lower((select auth.email()))
      and status = 'accepted'
    )
  );

-- ============ parent_children ============

drop policy "parent_children_select_visible" on public.parent_children;
create policy "parent_children_select_visible" on public.parent_children
  for select to authenticated
  using (
    parent_id = (select auth.uid())
    or public.is_staff_of_child(child_id)
  );

drop policy "parent_children_insert_own" on public.parent_children;
create policy "parent_children_insert_own" on public.parent_children
  for insert to authenticated
  with check (parent_id = (select auth.uid()));

-- ============ children ============

drop policy "children_select_linked" on public.children;
create policy "children_select_linked" on public.children
  for select to authenticated
  using (id in (select public.linked_child_ids()));

drop policy "children_select_own_daycare" on public.children;
create policy "children_select_own_daycare" on public.children
  for select to authenticated
  using (
    public.current_user_role() in ('staff', 'admin')
    and room_id in (
      select id from public.rooms where daycare_id = public.my_daycare_id()
    )
  );

drop policy "children_insert_own_daycare" on public.children;
create policy "children_insert_own_daycare" on public.children
  for insert to authenticated
  with check (
    public.current_user_role() in ('staff', 'admin')
    and room_id in (
      select id from public.rooms where daycare_id = public.my_daycare_id()
    )
  );

drop policy "children_update_own_daycare" on public.children;
create policy "children_update_own_daycare" on public.children
  for update to authenticated
  using (
    public.current_user_role() in ('staff', 'admin')
    and room_id in (
      select id from public.rooms where daycare_id = public.my_daycare_id()
    )
  )
  with check (
    public.current_user_role() in ('staff', 'admin')
    and room_id in (
      select id from public.rooms where daycare_id = public.my_daycare_id()
    )
  );

-- ============ rooms ============

drop policy "rooms_select_linked" on public.rooms;
create policy "rooms_select_linked" on public.rooms
  for select to authenticated
  using (id in (select public.linked_room_ids()));

drop policy "rooms_select_own_daycare" on public.rooms;
create policy "rooms_select_own_daycare" on public.rooms
  for select to authenticated
  using (
    public.current_user_role() in ('staff', 'admin')
    and daycare_id = public.my_daycare_id()
  );
