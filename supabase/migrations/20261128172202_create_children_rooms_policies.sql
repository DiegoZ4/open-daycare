-- SPEC 10: policies de rooms y children.
-- Staff/admin operan solo sobre SU daycare. El daycare propio sale de
-- public.users (policy users_select_own del SPEC 09); el de un room sale
-- de rooms (policy rooms_select_own_daycare). Los usuarios parent quedan
-- sin acceso hasta que exista parent_children para filtrar.
-- UPDATE lleva USING + WITH CHECK (best practice RLS: sin WITH CHECK se
-- podria reasignar room_id a otra daycare).

create policy "rooms_select_own_daycare"
  on public.rooms
  for select
  to authenticated
  using (
    daycare_id in (
      select daycare_id from public.users where id = (select auth.uid())
    )
  );

create policy "children_select_own_daycare"
  on public.children
  for select
  to authenticated
  using (
    room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

create policy "children_insert_own_daycare"
  on public.children
  for insert
  to authenticated
  with check (
    room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

create policy "children_update_own_daycare"
  on public.children
  for update
  to authenticated
  using (
    room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  )
  with check (
    room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );
