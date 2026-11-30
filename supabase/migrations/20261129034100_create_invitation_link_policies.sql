-- SPEC 11 · create_invitation_link_policies
-- Policies RLS del flujo de vinculación + refuerzo de las policies por daycare
-- (specs 09/10) para que los padres no hereden el acceso del staff.
-- Patrón: (select auth.uid()) con initplan, TO authenticated, ownership predicate.

-- ============ invitations ============
-- Staff/admin del daycare del niño: ven, crean y modifican (cancelar/expirar).
-- Padre invitado: ve su invitación pendiente y solo puede pasarla a 'accepted'.

create policy "invitations_select_visible" on public.invitations
  for select to authenticated
  using (
    (
      (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
      and child_id in (
        select ch.id
        from public.children ch
        join public.rooms rm on rm.id = ch.room_id
        where rm.daycare_id in (
          select daycare_id from public.users where id = (select auth.uid())
        )
      )
    )
    or (
      status = 'pending'
      and lower(email) = lower((select auth.email()))
    )
  );

create policy "invitations_insert_own_daycare" on public.invitations
  for insert to authenticated
  with check (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and invited_by = (select auth.uid())
    and child_id in (
      select ch.id
      from public.children ch
      join public.rooms rm on rm.id = ch.room_id
      where rm.daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

create policy "invitations_update_visible" on public.invitations
  for update to authenticated
  using (
    (
      (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
      and child_id in (
        select ch.id
        from public.children ch
        join public.rooms rm on rm.id = ch.room_id
        where rm.daycare_id in (
          select daycare_id from public.users where id = (select auth.uid())
        )
      )
    )
    or (
      status = 'pending'
      and lower(email) = lower((select auth.email()))
    )
  )
  with check (
    (
      (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
      and child_id in (
        select ch.id
        from public.children ch
        join public.rooms rm on rm.id = ch.room_id
        where rm.daycare_id in (
          select daycare_id from public.users where id = (select auth.uid())
        )
      )
    )
    or (
      lower(email) = lower((select auth.email()))
      and status = 'accepted'
    )
  );

-- ============ parent_children ============
-- El propio padre ve sus vínculos; el staff los ve por daycare del niño.
create policy "parent_children_select_visible" on public.parent_children
  for select to authenticated
  using (
    parent_id = (select auth.uid())
    or (
      (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
      and child_id in (
        select ch.id
        from public.children ch
        join public.rooms rm on rm.id = ch.room_id
        where rm.daycare_id in (
          select daycare_id from public.users where id = (select auth.uid())
        )
      )
    )
  );

-- El padre se vincula a sí mismo al aceptar la invitación (la app valida
-- antes que exista una invitación pending aceptable para su email).
create policy "parent_children_insert_own" on public.parent_children
  for insert to authenticated
  with check (parent_id = (select auth.uid()));

-- ============ lectura del padre ============
-- El padre lee solo los children vinculados a él y las rooms de esos niños.
create policy "children_select_linked" on public.children
  for select to authenticated
  using (
    id in (
      select pc.child_id from public.parent_children pc
      where pc.parent_id = (select auth.uid())
    )
  );

create policy "rooms_select_linked" on public.rooms
  for select to authenticated
  using (
    id in (
      select ch.room_id
      from public.parent_children pc
      join public.children ch on ch.id = pc.child_id
      where pc.parent_id = (select auth.uid())
    )
  );

-- ============ refuerzo de policies existentes (specs 09/10) ============
-- Con padres en users del mismo daycare, las policies por-only-daycare les
-- darían acceso a todo el daycare. Se recrean exigiendo rol staff/admin.

drop policy "children_select_own_daycare" on public.children;
create policy "children_select_own_daycare" on public.children
  for select to authenticated
  using (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

drop policy "children_insert_own_daycare" on public.children;
create policy "children_insert_own_daycare" on public.children
  for insert to authenticated
  with check (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

drop policy "children_update_own_daycare" on public.children;
create policy "children_update_own_daycare" on public.children
  for update to authenticated
  using (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  )
  with check (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and room_id in (
      select id from public.rooms
      where daycare_id in (
        select daycare_id from public.users where id = (select auth.uid())
      )
    )
  );

drop policy "rooms_select_own_daycare" on public.rooms;
create policy "rooms_select_own_daycare" on public.rooms
  for select to authenticated
  using (
    (select role from public.users where id = (select auth.uid())) in ('staff', 'admin')
    and daycare_id in (
      select daycare_id from public.users where id = (select auth.uid())
    )
  );
