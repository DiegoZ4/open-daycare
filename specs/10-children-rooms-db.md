# SPEC 10 — Mantenimiento de niños con datos reales (rooms + children en Supabase)

> **Nota (2026-12-17):** tras el change de OpenSpec `separate-staff-family-panels`, las URLs de este spec viven hoy con prefijo de staff: listado `/staff/children` y perfil `/staff/children/[id]`; `/children` ya no sirve páginas (404). El contrato vigente de routing está en `openspec/specs/role-based-routing/spec.md`.

> **Estado:** Implementado
> **Depends on:** SPEC 07, SPEC 08 (daycares + users seed), SPEC 09 (auth real y guard de rutas), SPEC 04 (modal de alta/edición)
> **Fecha:** 2026-11-28
> **Objetivo:** Convertir el mantenimiento de niños a datos reales: crear las tablas `rooms` y `children` en Supabase (con 3 salas seed en Guardería Sala Soles y **sin niños**) y conectar el listado `/children`, el modal de alta/edición, el archivado y el perfil `/children/[id]` a la base.

## Scope

**In:**

- Migraciones Supabase (vía MCP + espejo en `supabase/migrations/`): enum `child_status`, tablas `rooms` y `children` según el schema de referencia, policies RLS, seed de 3 salas y trigger de `updated_at`.
- `/children` lee de la base los niños del daycare del usuario logueado con `status = active`, ordenados por `created_at`; estado vacío nuevo (mensaje "Todavía no hay niños" + invitación a usar "Agregar niño"); contador del divider derivado de la BD.
- Modal de alta/edición: el select de salas se carga desde la tabla `rooms` (Soles default); `addChild`/`updateChild` pasan de mutar el mock a insert/update en Supabase. `enrolled_at` = hoy al crear; `photo_consent` default `true` sin UI.
- Archivado: botón **"Archivar"** junto a "Editar" en el perfil, con confirmación → `status = archived` (borrado lógico); el niño desaparece del listado. Sin UI para desarchivar.
- Perfil `/children/[id]` lee por UUID de la BD (se elimina `generateStaticParams` y el mock); sección de padres en estado vacío (solo el botón "Vincular otro padre", muerto).
- Campos derivados calculados en la capa de datos: iniciales, paleta de avatar (determinística por id), edad, fechas en español, `parentsSummary` ("sin padres vinculados"), chip de primera alergia.

**Out of scope (para futuras specs):**

- Tabla `posts` y feed real: el Feed y el modal de publicación siguen usando el mock de 8 niños (inconsistencia conocida y aceptada).
- Vinculación real de padres (`invitations`, `parent_children`), acceso de usuarios `parent` a children.
- Normalización de alergias (tabla `allergies`) y convención inglés-en-DB para `allergy_tags`: se guarda el texto tal cual.
- Gestión de salas por UI, desarchivar, borrado físico, buscador funcional, tipos TypeScript generados, toast post-guardado.

## Data model

```sql
-- Migración: create_child_status_enum
create type public.child_status as enum ('active', 'archived');

-- Migración: create_rooms_table
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  daycare_id uuid not null references public.daycares(id),
  name text not null,
  created_at timestamptz not null default now()
);
alter table public.rooms enable row level security;

-- Migración: create_children_table
create table public.children (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.rooms(id),
  full_name text not null,
  birth_date date not null,
  enrolled_at date not null,
  medical_notes text,
  allergy_tags text[] not null default '{}',
  photo_consent boolean not null default true,
  status public.child_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.children enable row level security;

-- Migración: create_children_rooms_policies (patrón del spec 09)
create policy "rooms_select_own_daycare" on public.rooms
  for select to authenticated
  using (daycare_id in (
    select daycare_id from public.users where id = (select auth.uid())
  ));

create policy "children_select_own_daycare" on public.children
  for select to authenticated
  using (room_id in (
    select id from public.rooms where daycare_id in (
      select daycare_id from public.users where id = (select auth.uid())
    )
  ));

create policy "children_insert_own_daycare" on public.children
  for insert to authenticated
  with check (room_id in ( ...same subquery... ));

create policy "children_update_own_daycare" on public.children
  for update to authenticated
  using (room_id in ( ...same subquery... ))
  with check (room_id in ( ...same subquery... ));

-- Migración: seed_default_rooms (datos, separada del DDL)
-- 3 filas en "Guardería Sala Soles": Soles, Lunas, Estrellas

-- Migración: create_children_updated_at_trigger
-- set updated_at = now() en todo update de children
```

En la app: mapeo fila → `Child` existente (los componentes no cambian de forma); `id` pasa a ser el UUID real. `allergy_tags` se guarda dividiendo el texto libre por comas, tal cual se tipea.

## Implementation plan

1. Cargar la skill `supabase` y hacer baseline: `list_migrations` + `list_tables` (deben existir solo `daycares`, `users` y sus migraciones).
2. Aplicar migraciones en orden: `create_child_status_enum` → `create_rooms_table` → `create_children_table` → `create_children_rooms_policies` → `seed_default_rooms` → `create_children_updated_at_trigger`; verificar cada una con queries (columnas/FKs/defaults, policies en `pg_policies`, 3 rooms, `children` vacía) y espejar en `supabase/migrations/` con el timestamp remoto.
3. Leer la doc local de caching (`node_modules/next/dist/docs/.../08-caching.md`) y definir el patrón del listado dinámico (mismo enfoque que el guard del spec 09).
4. Crear la capa de datos de niños: query server-side (children de mi daycare, `active`, join rooms) + mapeo a `Child` (iniciales, paleta determinística por id, edad con `computeAgeES`, fechas con `formatDateES`, `parentsSummary` vacío).
5. `/children`: reemplazar el mock por la query real, estado vacío y contador real; `ChildCard` sin cambios de forma. Regresión: sin sesión sigue yendo a `/login`.
6. Modal: select de salas desde la BD (prop `rooms`), `addChild`/`updateChild` → insert/update Supabase + `revalidatePath`. El archivo `app/data/children.ts` conserva el mock solo para el Feed.
7. Perfil: fetch por UUID + `notFound()`; botón "Archivar" (client) con confirmación → action `archiveChild` (`status: 'archived'`) → redirect a `/children`.
8. Verificación final: `npx tsc --noEmit`, lint de archivos tocados, y pruebas manuales con Playwright: login staff → alta → editar → archivar → estado vacío; flujos de los acceptance criteria.

> **Durante la implementación** (Paso 8) se corrigió además `utils/supabase/proxy.ts` — ver Decisions.

## Acceptance criteria

- [x] `list_migrations` muestra las 6 migraciones nuevas en orden y `supabase/migrations/` tiene los espejos con SQL y timestamps idénticos.
- [x] `rooms` tiene exactamente 3 filas (Soles, Lunas, Estrellas), todas en Guardería Sala Soles; `children` está vacía.
- [x] `pg_policies` muestra las policies nuevas de `rooms` y `children`; el patrón usa `(select auth.uid())` y restringe por daycare.
- [x] `/children` sin niños muestra el estado vacío (mensaje + hint) y sin cards.
- [x] Alta válida desde el modal: inserta en la BD, la grilla muestra la card con datos derivados correctos y el contador pasa a "1 niño"; el niño **persiste tras recargar y reiniciar el server**.
- [x] El select de salas del modal muestra las 3 salas de la BD, con Soles preseleccionado.
- [x] Editar desde el perfil guarda en la BD (nombre, fecha, sala, alergias, notas) y persiste tras recargar.
- [x] "Archivar" pide confirmación; al confirmar, el niño desaparece del listado y la fila queda `status = 'archived'` en la BD.
- [x] El perfil por UUID muestra datos reales; un UUID inexistente da 404; los slugs viejos del mock ya no resuelven.
- [x] El listado y el modal solo muestran/guardan niños del daycare del usuario (verificado con la cuenta demo staff/admin).
- [x] El Feed y "crear publicación" siguen funcionando con el mock (regresión).
- [x] `npx tsc --noEmit` pasa; ESLint no agrega errores en los archivos tocados.

## Decisions

- **Sí:** rooms seed solo en Guardería Sala Soles, con los nombres Soles/Lunas/Estrellas que ya estaban hardcodeados en la spec 04 (resp. del usuario).
- **Sí:** `children` sin seed — arranca vacía para probar la carga desde cero (resp. del usuario).
- **Sí:** policies staff/admin sobre el propio daycare; parents sin acceso hasta que exista `parent_children` (resp. del usuario).
- **No:** alergias en inglés en la BD — se guarda el texto tal cual (resp. del usuario); la normalización queda documentada para el futuro.
- **Sí:** archivado desde el perfil con confirmación (resp. del usuario); sin UI de desarchivar.
- **Sí:** estado vacío del listado — no existe en el comp; diseño nuevo mínimo (resp. del usuario).
- **Sí:** `enrolled_at` = hoy al crear y `photo_consent` default sin UI — el form no los pide y el comp no los muestra.
- **Sí:** trigger de `updated_at` ahora — cierra la decisión diferida en la spec 08 ("se suma cuando exista flujo de edición").
- **Sí:** mock de niños queda solo para Feed/publicación — la tabla `posts` no existe y ese wiring va en su propia spec.
- **Sí:** paleta de avatar determinística por id (hash) en vez de por posición — el color del niño no cambia si el orden del listado cambia.
- **No:** divider con nombre dinámico de sala — queda "SALA SOLES · N niños" como el comp (el listado no filtra por sala, decisión de la spec 04), solo N es real.
- **Sí:** fix de `utils/supabase/proxy.ts` durante la verificación (resp. del usuario) — con una sesión muerta pero cookies presentes, el bounce de `/login` → `/` decidido solo por presencia de cookie formaba un bucle infinito con el guard del layout (`/` → `/login` → `/` → …). El proxy ya corría `getUser()` para refrescar tokens; ahora los redirects usan ese resultado real (`user !== null`) en vez de la presencia de cookie. Mantiene los criterios del spec 09 (con sesión válida, `/login` sigue yendo a `/`) y el guard del layout queda como segunda línea de defensa. Verificado con curl (cookie muerta: `/login` responde 200 y `/` redirige una sola vez) y con login real end-to-end.

## Risks

| Riesgo | Mitigación |
| --- | --- |
| `cacheComponents: true` + lectura de cookies en el listado | Paso 3: mismo patrón ya validado en el guard del spec 09 |
| Las queries llegan como `anon` y RLS las bloquea (deny-all previo) | Usar siempre el server client con la sesión (`utils/supabase/server.ts`); verificado en el flujo del paso 8 |
| Inconsistencia visual: el picker de publicación lista niños mock que ya no están en `/children` | Aceptada y documentada; se resuelve con la spec de `posts` |
| MCP aplica migraciones directo al remoto | DDL mínimo y reversible; verificación inmediata post-aplicación; espejo local |
| El perfil dejará de prerenderizar (se elimina `generateStaticParams`) | Lectura dinámica por cookies ya asumida en el route group; verificar 404 y render |

## What is **not** in this spec

- Tabla `posts` y feed real, vinculación de padres, acceso de parents, normalización de alergias, gestión de salas por UI, desarchivar, tipos generados, toast y buscador funcional. Cada uno, si llega, va en su propia spec.
