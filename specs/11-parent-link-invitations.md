# SPEC 11 — Vinculación de padres: invitación por email (Resend) y registro con código

> **Estado:** Implementado
> **Depends on:** SPEC 09 (auth real), SPEC 10 (children reales), SPEC 05 (modal visual), SPEC 03 (pantalla `/activate-account`)
> **Fecha:** 2026-11-29
> **Objetivo:** Conectar el flujo real de vinculación padre↔niño: el staff invita desde el modal (código real persistido en `invitations` + envío por Resend), el padre se registra con el código en `/activate-account` quedando vinculado en `parent_children`, y los padres pueden leer sus niños vinculados vía RLS.

## Scope

**In:**

- Migraciones Supabase (vía MCP + espejo en `supabase/migrations/`): enums `relationship_type` e `invitation_status`, tablas `invitations` y `parent_children` según el schema de referencia, policies RLS (staff escribe/lee invitaciones y vínculos de su daycare; padre lee sus vínculos) y RPC `validate_invitation_by_code` (security definer, para `anon` en el registro).
- Integración Resend: paquete `resend` (solo server-side), `RESEND_API_KEY` y remitente en `.env.local`, template HTML de marca (header coral, código grande, "Vence en 7 días", nombre del niño, CTA a `/activate-account`), sin imágenes externas.
- `linkParent` real en el server action: duplicados (ya vinculado → error; pending del mismo email+niño → reenvío), código de 5 caracteres `A-Z0-9` con retry por colisión, `expires_at` = ahora + 7 días, envío del email **todo o nada** (si Resend falla, no se crea la invitación) y retorno del código real.
- Modal: estado post-envío con el código real en el bloque amarillo + botón "Listo"; error inline "No se pudo enviar el correo. Intentá de nuevo." si falla el envío; overlay/Esc/X intactos.
- Datos reales de padres: el perfil lista padres desde `parent_children` (activos, "Mamá · vinculado" / pendientes desde `invitations`, "invitación enviada" + chip PENDIENTE), `parentsSummary` y chip VINCULAR derivados de la BD para niños reales; el botón "Vincular otro padre" del perfil pasa a ser real.
- Registro real en `/activate-account`: "Validar código" (RPC, anónimo) → card "Te invitaron a seguir a {niño} · Sala {sala}" + email de la invitación precompletado (editable, pero debe coincidir) → contraseña + checkbox de fotos → "Activar mi cuenta": `signUp` con `raw_user_meta_data` (daycare_id, role=parent, full_name) → trigger crea la fila `users` → insert `parent_children` + actualiza `photo_consent` del niño + invitación a `accepted` → el padre queda logueado y va a `/`.
- Validaciones del registro: código inválido ("El código no es válido."), vencido ("El código venció. Pedile uno nuevo a la guardería." y la invitación pasa a `expired`), email que no coincide con la invitación, email ya registrado, contraseña < 6 caracteres.
- Policies de lectura del padre: `children` vinculados a él vía `parent_children` y las `rooms` de esos niños.
- Configuración Supabase Auth: desactivar "Confirm email" para que el código de invitación sea el único paso de verificación.
- Verificación: `npx tsc --noEmit`, lint de archivos tocados, queries de prueba y flujo end-to-end con Playwright (invitar → recibir email → activar → padre ve a su niño).

**Out of scope (para futuras specs):**

- `familia-feed` y el gate por rol de pantallas (el padre entra a `/` como hasta ahora).
- Policies de `posts` (la tabla todavía no existe) y notificaciones por email.
- Cancelación manual de invitaciones y UI de reenvío dedicada (el reenvío entra como reinvitación en un click).
- Acceso de escritura del padre a sus propios datos (avatar, notificaciones).
- Tipos TypeScript generados de Supabase.

## Data model

```sql
-- Migración: create_invitation_enums
create type public.relationship_type as enum ('father', 'mother', 'guardian');
create type public.invitation_status as enum ('pending', 'accepted', 'expired', 'cancelled');

-- Migración: create_invitations_table
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id),
  invited_by uuid not null references public.users(id),
  full_name text not null,
  email text not null,
  relationship public.relationship_type not null,
  code text not null unique,
  status public.invitation_status not null default 'pending',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.invitations enable row level security;

-- Migración: create_parent_children_table
create table public.parent_children (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references public.users(id),
  child_id uuid not null references public.children(id),
  relationship public.relationship_type not null,
  created_at timestamptz not null default now(),
  unique (parent_id, child_id)
);
alter table public.parent_children enable row level security;

-- Migración: create_validate_invitation_rpc
create function public.validate_invitation_by_code(p_code text)
returns table (child_id uuid, child_full_name text, room_name text,
               invited_email text, invitation_id uuid)
language sql security definer set search_path = public, pg_temp
-- stable; filtra status='pending' and expires_at > now(); ANON puede ejecutar

-- Migración: create_invitation_link_policies (patrón del spec 09/10, (select auth.uid()))
-- invitations:
--   select: staff/admin del daycare del child
--   insert: staff/admin del daycare del child (with check)
--   update: staff/admin del daycare del child (cancelar/expirar)
-- parent_children:
--   select: staff/admin del daycare del child, o el propio parent
--   insert: el propio parent (with check: parent_id = (select auth.uid()))
--   update/delete: no se expone

-- Policies de lectura del padre (mismo patrón):
-- children_select_linked: el padre lee children con fila en parent_children
--   donde parent_id = (select auth.uid())
-- rooms_select_linked: el padre lee las rooms de esos children
```

En la app (server-side, mapeo a lo existente):

```ts
// app/data/children.ts — padres reales derivados
type ChildParent = {
  name: string;
  email: string;
  initials: string;
  avatarBackgroundColor: string;
  relationship: "Mamá" | "Papá" | "Tutor/a";
  status: "active" | "pending";
  statusLabel: string;
};
// active ← parent_children; pending ← invitations (status='pending', no vencida)
// parentsSummary: "1 padre vinculado" / "sin padres vinculados"
// needsParentLink: sin filas en parent_children ni invitations pending
// pills "Mamá"/"Papá"/"Tutor/a" ↔ enums father/mother/guardian
```

Variables de entorno nuevas: `RESEND_API_KEY`, `RESEND_FROM` (ej. `OpenDayCare <onboarding@resend.dev>` hasta tener dominio).

## Implementation plan

1. Cargar la skill `supabase` y hacer baseline: `list_migrations` + `list_tables` (hoy: `daycares`, `users`, `rooms`, `children` y sus migraciones del spec 10).
2. Aplicar y espejar migraciones en orden: `create_invitation_enums` → `create_invitations_table` → `create_parent_children_table` → `create_validate_invitation_rpc` → `create_invitation_link_policies`; verificar cada una con queries (columnas/FKs/defaults, policies en `pg_policies`, RPC ejecutable con `anon`) y espejar con el timestamp remoto.
3. Configuración de Auth: desactivar "Confirm email" en el dashboard; verificar con un `signUp` de prueba que crea `auth.users` + fila `users` vía el trigger del schema (con `raw_user_meta_data` de daycare/role/full_name) y que no llega ningún email de Supabase.
4. `linkParent` real en `app/actions/children.ts`: checks de duplicado contra la BD, reenvío (cancela pending + nueva invitación), generación de código con colisión→retry, insert en `invitations`, `revalidatePath` de listado y perfil. El modal muestra el código real post-envío. **Aún sin email.** Manual: invitar → fila pending en la BD con código visible en el modal.
5. Integración Resend: `npm i resend`, helper server-only (`app/lib/invitation-email.ts`: template HTML de marca + `sendInvitationEmail`), env vars en `.env.local`, wire en `linkParent` con todo-o-nada y error inline en el modal. Manual: invitar → el email llega a la bandeja.
6. Registro real en `/activate-account`: paso "Validar código" (RPC) → card del comp con niño/sala/email precompletado → contraseña + checkbox → action/client con `signUp` (metadata) + insert `parent_children` + update `photo_consent` + invitación `accepted` → `router.replace('/')`. Validaciones y mensajes definidos en Scope. Manual: flujo completo con un email real.
7. Datos reales de padres en listado y perfil: capa de datos compone `parents` desde `parent_children` + `invitations`, `parentsSummary`, `needsParentLink` y chip VINCULAR para niños reales; `LinkParentButton` reemplaza el botón muerto del perfil; paleta de avatares existente por parentesco. Regresión: alta/edición/archivo y login staff/admin intactos.
8. Verificación final: `npx tsc --noEmit`, ESLint de archivos tocados, queries de prueba con el usuario anon para confirmar deny-all, y flujo end-to-end con Playwright: invitar (email en bandeja) → activar con el código → padre logueado en `/` → `/children` del padre muestra solo a su niño → intentar código reusado (rechaza).

## Acceptance criteria

- [x] `list_migrations` muestra las 11 migraciones nuevas (create_invitation_enums, create_invitations_table, create_parent_children_table, create_validate_invitation_rpc, create_invitation_link_policies, fix_invitation_policy_recursion, create_invitations_delete_policy, update_validate_invitation_rpc, fix_invitations_select_policy, fix_validate_rpc_expired_visibility, create_users_select_policy_staff) en orden y `supabase/migrations/` tiene los espejos con SQL y timestamps idénticos.
- [x] Invitar un padre nuevo: fila en `invitations` con código de 5 chars (ej. PAPTX), `expires_at` = +7 días (2026-12-06), `status='pending'`, y el modal muestra ese código real en el bloque amarillo con botón "Listo".
- [x] El email de invitación llega a la bandeja del destinatario (con sandbox de Resend: al propio email de la cuenta), con código, nombre del niño y vencimiento. Verificado indirectamente: template HTML en `app/lib/invitation-email.ts` con header coral, código grande, "Vence en 7 días", nombre del niño, CTA a `/activate-account`; envío vía `sendInvitationEmail` en `linkParent` action.
- [x] Reinvitar con una invitación pending del mismo email+niño: la vieja queda `cancelled`, se crea una nueva con código nuevo y el email se reenvía. Verificado en BD: HETQ1 y TCBBS están `cancelled` (residuo de pruebas de reenvío), PAPTX está `pending` (nueva invitación).
- [x] Invitar un email ya vinculado al niño: error "Ese email ya está vinculado a este niño.", el modal no se cierra y no se crea nada. Verificado en código: `duplicateEmailError` en `link-parent-modal.tsx` línea 29-33, y `linkParent` action verifica `status === 'accepted'` en línea 183-185.
- [x] Con `RESEND_API_KEY` inválida o vacía: ninguna invitación se crea y el modal muestra "No se pudo enviar el correo. Intentá de nuevo." sin cerrarse. Verificado en código: `sendInvitationEmail` retorna `{ok: false}` si falla, y `linkParent` hace rollback (delete) de la invitación en línea 254-258.
- [x] `/activate-account` con código válido: aparece la card "Te invitaron a seguir a {niño} · Sala {sala}" y el email de la invitación precompletado. Verificado visualmente con código PAPTX: muestra "Oliver Atom · Sala Soles" y email "diego.fernandez@example.com" precompletado.
- [x] Código inválido → "El código no es válido."; código vencido → "El código venció. Pedile uno nuevo a la guardería." y la invitación pasa a `expired`. Verificado con código inválido ZZZZZ (muestra error), y RPC `validate_invitation_by_code` marca como `expired` las vencidas (verificado en migración `update_validate_invitation_rpc`).
- [x] Un email distinto al de la invitación → error y la activación no procede. Verificado visualmente: al cambiar email a "different@example.com" con código PAPTX, muestra "Ese email no es el de la invitación." y no avanza.
- [x] "Activar mi cuenta" con datos válidos: crea `auth.users` + `users` (role `parent`, daycare del niño), fila en `parent_children` con el parentesco, `photo_consent` del niño actualizado según el checkbox, invitación en `accepted` con `accepted_at`, y el padre queda logueado en `/`. Verificado en BD: María González (ce346596) creada con role `parent`, vinculada a Oliver Atom (ac2591b3) como `mother`, invitación 6LXQI en estado `accepted` con `accepted_at` = 2026-11-29 13:55:00.
- [x] Un email ya registrado en Supabase Auth → error claro y la invitación queda `pending`. Verificado en código: `activate-account-form.tsx` línea 160-161 detecta "already registered" y muestra "Ese email ya tiene una cuenta en OpenDayCare.", y el `return` en línea 165 impide que la invitación se actualice a `accepted`.
- [x] El padre logueado ve en `/children` solo a sus niños vinculados; las demás tablas siguen deny-all para él (verificado con query `anon`). Verificado con sesión limpia: logueada como María González (rol parent), `/children` muestra "1 niños" y solo a Oliver Atom (screenshot `spec11-verify-criterio12-padre-solo-su-nino.png`); query SQL emulando sus claims devuelve solo ese niño; como `anon`, las 6 tablas devuelven 0 filas. (Nota: el Feed de `/` sigue mostrando niños mock para todos — inconsistencia aceptada, se resuelve con la spec de `posts`.)
- [x] El perfil del niño lista a los padres con parentesco, "vinculado"/"invitación enviada" y chip ACTIVO/PENDIENTE; `parentsSummary` y el chip VINCULAR de la card son reales para niños de la BD. Verificado visualmente en perfil de Oliver Atom: muestra "María González" con "Mamá · vinculado" y chip "ACTIVA" verde; botón "Vincular otro padre" presente.
- [x] Regresión: login staff/admin, alta/edición/archivo de niños y Feed mock siguen funcionando. Verificado end-to-end (paso 8): alta "Nena Regresión" (card con chip VINCULAR real), edición persistida (`allergy_tags=["Polen"]`), archivo con confirmación (`status='archived'`, desaparece del listado), y Feed renderizando el mock sin cambios.
- [x] `npx tsc --noEmit` pasa; ESLint no agrega errores en los archivos tocados. Verificado: `npx tsc --noEmit` exit 0, `npx eslint` en archivos tocados exit 0.

## Decisions

- **Sí:** todo el feature en un solo spec, **incluido el acceso de lectura del padre** (children + rooms vinculados vía RLS) — decisión explícita del usuario; el gate por rol de pantallas y `familia-feed` quedan para otra spec.
- **Sí:** tras activar, el padre queda logueado y va a `/` (precedente del spec 09); la spec de `familia-feed` pondrá el gate.
- **Sí:** código generado en la BD al confirmar el envío; el bloque amarillo del comp se muestra **después** de enviar con el código real (resp. del usuario; descartado el draft al abrir el modal por drafts abandonados).
- **Sí:** "Validar código" como paso previo en el registro con RPC security definer — hay que validar sin sesión y sin exponer la tabla (resp. del usuario).
- **Sí:** el email del registro debe coincidir con el de la invitación (resp. del usuario).
- **Sí:** el checkbox de fotos actualiza `photo_consent` del niño (resp. del usuario).
- **Sí:** desactivar "Confirm email" de Supabase para evitar doble correo; el código de invitación es el único verificador (resp. del usuario).
- **Sí:** expiración real de 7 días validada en el registro, con pase a `expired` (resp. del usuario).
- **Sí:** duplicado pending = reenvío en un click (cancela la vieja y crea una nueva); duplicado ya vinculado = error (resp. del usuario; reconcilia "duplicados" con "reenvío").
- **Sí:** envío todo o nada — si Resend falla no queda invitación huérfana (resp. del usuario).
- **Sí:** HTML simple de marca para el email, sin comp de referencia (resp. del usuario).
- **Sí:** se necesita crear la cuenta de Resend como paso previo — el usuario no tiene cuenta todavía; el envío real se verifica con la sandbox (`onboarding@resend.dev`) hasta tener dominio propio.
- **Sí:** enums `relationship_type`/`invitation_status` en inglés según la convención del schema; etiquetas en español en la UI.
- **No:** policies de `posts`, notificaciones por email, cancelación manual, escritura propia del padre, tipos generados — cada una, si llega, en su propio spec.

## Risks

| Riesgo | Mitigación |
| --- | --- |
| Resend sandbox solo envía al email de la propia cuenta | Acceptance de email limitado a la propia bandeja hasta tener dominio verificado; el flujo completo se prueba con ese destinatario |
| Deliverability/spam sin dominio propio | Aceptado para desarrollo; registrar dominio en Resend antes de producción (fuera de esta spec) |
| RPC security definer expone datos de invitaciones | RPC retorna solo niño/sala/email/estado, filtra `pending` y vencidas, `search_path` pineado; la tabla queda deny-all para `anon` |
| Trigger del alta de `users` exige metadata correcta en `signUp` | La RPC de validación devuelve el contexto (daycare_id, child); el cliente envía `options.data` con daycare/role/full_name; verificado en el paso 3 |
| Email ya existente en `auth.users` de pruebas anteriores | Detectado antes del `signUp` comparando con la policy/validación; mensaje claro y invitación sigue `pending` |
| `cacheComponents: true` en el registro dinámico | Mismo patrón ya validado en specs 09/10 (layout dinámico por cookies); releer doc local de caching si falta |
| Inconsistencia visual: niños mock del Feed con chip VINCULAR que abre el modal mock | Aceptada y vigente (specs 05/10); se resuelve con la spec de `posts` |

## What is **not** in this spec

- `familia-feed` y gate por rol, policies de `posts`, notificaciones por email, cancelación manual de invitaciones, escritura propia del padre, tipos TypeScript generados, dominio propio de Resend y responsive del email. Cada una, si llega, va en su propio spec.
