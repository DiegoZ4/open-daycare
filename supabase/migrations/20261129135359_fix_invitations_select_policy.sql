-- SPEC 11 · fix_invitations_select_policy
-- Postgres exige que la fila NUEVA de un UPDATE siga siendo visible por la
-- SELECT policy. El padre invitado solo veía su invitación 'pending', así
-- que al pasarla a 'accepted' el UPDATE fallaba (42501: new row violates
-- row-level security policy). El padre ahora también ve su invitación
-- aceptada (staff ya la veía).

drop policy "invitations_select_visible" on public.invitations;

create policy "invitations_select_visible" on public.invitations
  for select to authenticated
  using (
    public.is_staff_of_child(child_id)
    or (
      lower(email) = lower((select auth.email()))
      and status in ('pending', 'accepted')
    )
  );
