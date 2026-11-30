-- SPEC 11 · create_invitations_delete_policy
-- El rollback todo-o-nada del linkParent borra la invitación si Resend no
-- pudo enviar el email. Sin policy de DELETE el borrado no hace nada (RLS
-- la bloquea silenciosamente).
create policy "invitations_delete_own_daycare" on public.invitations
  for delete to authenticated
  using (public.is_staff_of_child(child_id));
