# SPEC 12 — Publicaciones reales: CRUD de posts en Supabase con fotos en Storage

> **Nota (2026-12-17):** tras el change de OpenSpec `separate-staff-family-panels`, el feed vive en `/staff` (staff) y `/family` (familias, mismo `FeedView` con RLS), y las acciones de `app/actions/feed.ts` revalidan ambos paths; el estado intermedio "parent entra a `/`" que este spec describe fue reemplazado por el gate por rol. El contrato vigente de routing está en `openspec/specs/role-based-routing/spec.md`.

> **Status:** Implementado
> **Depends on:** SPEC 06, SPEC 09, tablas `daycares`, `users`, `rooms`, `children` ya migradas
> **Date:** 2026-12-15
> **Objective:** Reemplazar la persistencia en memoria del feed y del modal de nueva publicación (SPEC 06) por datos reales: tablas `posts`, `post_children`, `post_photos` con RLS completo, fotos en un bucket privado de Storage con subida directa desde el cliente, autoría del staff logueado, y edición y borrado de posts con sincronización de fotos.

## Scope

**In:**

- **Migraciones DB** (vía `db-migrator`, espejo en `supabase/migrations/`):
  - Enum `post_type` con **7** valores: `meal`, `nap`, `activity`, `achievement`, `mood`, `photo`, `announcement` (se agrega `mood` al set del schema de referencia, decisión del usuario).
  - Tabla `posts`: `id uuid PK`, `author_id uuid FK → users`, `room_id uuid FK → rooms` **nullable** (queda en null en esta spec), `type post_type`, `title text` nullable (siempre null: el modal no tiene título), `body text NOT NULL`, `published_at timestamptz`, `created_at/updated_at`.
  - Tabla `post_children`: PK compuesta (`post_id`, `child_id`), FKs a `posts` y `children` con `ON DELETE CASCADE`.
  - Tabla `post_photos`: `id uuid PK`, `post_id FK → posts` cascade, `url text`, `width/height int nullable`, `position int`, `created_at`.
  - **RLS en las tres tablas**:
    - `posts`: INSERT/UPDATE solo staff/admin de la guardería del autor; UPDATE solo el autor; DELETE autor **o** admin de la misma guardería; SELECT staff/admin de la guardería del autor **+** padres con un hijo etiquetado en el post (vía `post_children` ∩ `parent_children`).
    - `post_children` / `post_photos`: SELECT/INSERT/UPDATE/DELETE espejando el acceso al post padre (los padres solo leen).
  - **Bucket privado `post-photos`** con policies de Storage: INSERT/UPDATE/DELETE para staff/admin bajo el prefijo `{daycare_id}/{post_id}/...`; SELECT para miembros de la guardería (staff y padres — hacen falta signed URLs al renderizar).
  - **Seed** (`seed_posts`): los posts de demo actuales recreados en la base apuntando a usuarios y niños reales (anuncio general del admin, actividad y comida del staff), **sin fotos** y con texto de comentario fake eliminado.
- **Feed desde la base**: `app/(staff)/page.tsx` lee posts de la guardería del usuario logueado (`author.daycare_id = user.daycare_id`) ordenados por `published_at` desc, con children etiquetados, photos y autor (join `users`). Se **borran** `app/data/feed.ts` y `app/actions/feed.ts` en su versión en memoria (incluido el array de posts hardcodeado).
- **`PostCard` real**: author = **usuario staff** que publica (`full_name` + `avatar_url`, fallback iniciales como los chips). "Publicado por vos" solo si `author.id = usuario actual`. `audience`: "familias de X, Y y Z" según los niños etiquetados, "toda la guardería" si fueron todos. Fotos reales desde `post_photos` (grilla 1 ancha / 2–4 en 2×2); **el placeholder dashed desaparece** (no hay posts de tipo foto sin foto en la base). Hora: `HH:MM` si es de hoy, fecha si es de otro día. Hearts y comentarios muestran **0** (no hay tablas todavía; ceros honestos, decisión del usuario).
- **Subida de fotos**: al Publicar, el cliente sube cada archivo **directo a Storage** con la sesión del usuario (path `{daycare_id}/{post_id}/{position}.{ext}`), después el server action inserta las filas de `post_photos`. Máx **4 fotos** y **5 MB por archivo**, validado en el modal (error en español: "Podés agregar hasta 4 fotos." / "La foto supera los 5 MB."). Sin compresión/resize.
- **Fotos opcionales**: publicar **sin fotos es válido** (cualquier tipo). Con fotos: si algún niño etiquetado tiene `photo_consent = false`, Publicar **bloquea** con aviso en español ("No podés publicar fotos: [nombre] no tiene consentimiento de fotos.") — aplica también al editar.
- **Edición de posts** (nuevo): el "Editar" del card funciona **solo para el autor**; reabre el modal precargado (destinatarios, tipo, descripción, fotos existentes). Se pueden quitar fotos existentes y agregar nuevas respetando el tope global de 4. Al guardar se sincroniza: borra archivos de Storage de las fotos quitadas, sube las nuevas y reescribe `post_children` y `post_photos`.
- **Borrado de posts** (nuevo): botón en la card visible para el **autor** y para **admins** (los demás no lo ven); modal de confirmación con el estilo del proyecto ("¿Seguro que querés borrar esta publicación?"). Delete físico de la fila (cascada a `post_children`/`post_photos`) + borrado de los archivos del prefijo en Storage.
- **Visibilidad intermedia de padres**: un `parent` que entra a `/` ve el mismo diseño de feed, pero RLS le devuelve solo los posts de sus hijos (decisión del usuario; `familia-feed` sigue siendo otro spec).
- Server actions DB en `app/actions/feed.ts`: `createPost` (inserta post + tags, devuelve `post_id`), `attachPhotos(postId, photos)`, `updatePost(postId, input)` (sincroniza tags y fotos), `deletePost(postId)` (borra fila; los archivos los borra el action con la sesión activa). Todas operan sobre el cliente de servidor autenticado, sin service role.

**Out of scope (for future specs):**

- Likes y comentarios funcionales (tablas `reactions`/`comments`): los counts quedan en 0 y sin texto de comentario.
- `familia-feed`, notificaciones (`notify_on_post`), `daily_summaries`, `devices`.
- Compresión/resize de imágenes, galería lightbox, video.
- `room_id` con valor real y anuncios por sala (hoy se etiqueta a todos).
- Borradores, programar publicación, posts fijados.
- Edición de `title` (no existe en el modal).

## Data model

```sql
-- Migraciones (resumen; el SQL completo lo diseña db-migrator)
create type post_type as enum
  ('meal','nap','activity','achievement','mood','photo','announcement');

create table posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references users(id),
  room_id uuid references rooms(id),           -- null en esta spec
  type post_type not null,
  title text,                                   -- null: el modal no tiene título
  body text not null,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table post_children (
  post_id uuid not null references posts(id) on delete cascade,
  child_id uuid not null references children(id) on delete cascade,
  primary key (post_id, child_id)
);

create table post_photos (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  url text not null,
  width int, height int,                        -- null: se completa si llega
  position int not null,
  created_at timestamptz not null default now()
);
-- RLS en las 3 tablas + bucket privado post-photos con policies por prefijo
```

```ts
// Tipos de app (sin database types generados, igual que SPEC 09)
export interface PostAuthor { id: string; fullName: string; avatarUrl: string | null; role: "staff" | "admin" | "parent" }
export interface PostPhoto { id: string; url: string; position: number } // url = signed URL de render
export interface Post {
  id: string; author: PostAuthor; type: PostType; body: string;
  publishedAt: string; children: Child[]; photos: PostPhoto[];
  isOwn: boolean; canDelete: boolean;
}
export type PostType = "meal" | "nap" | "activity" | "achievement" | "mood" | "photo" | "announcement";

// app/actions/feed.ts (reemplazo completo, "use server")
export interface NewPostInput {
  childIds: string[];      // vacío si allDaycare
  allDaycare: boolean;     // etiqueta a todos los niños activos
  type: PostType;
  text: string;            // requerido, máx 2000 caracteres
  photoFiles: { name: string; type: string }[]; // metadata; los bytes los sube el cliente
}
export async function createPost(input: NewPostInput): Promise<{ postId: string; uploadPaths: string[] }>;
export async function attachPhotos(postId: string, uploads: { position: number }[]): Promise<void>;
export async function updatePost(postId: string, input: NewPostInput, keptPhotoIds: string[]): Promise<{ uploadPaths: string[] }>;
export async function deletePost(postId: string): Promise<void>; // DELETE + limpieza de archivos del prefijo
```

```ts
// Flujo de publicación (create y edit comparten mecánica):
// 1. Server action valida (rol, consentimiento si hay fotos, límites) e inserta post + post_children.
// 2. Cliente sube hasta 4 archivos a Storage: {daycare_id}/{post_id}/{position}.{ext} (sesión del usuario).
// 3. Server action inserta las filas de post_photos.
// 4. Si algo falla: se borran los archivos ya subidos y (en create) el post entero; error en español en el modal.
```

## Implementation plan

1. **Migraciones** (`db-migrator`): enum, tablas, RLS (policies de `posts`, `post_children`, `post_photos`), bucket `post-photos` + policies de Storage, seed de posts de demo. Verificación con queries emulando roles staff/admin/parent.
2. **Tipos y acciones**: reescribir `app/actions/feed.ts` con las 4 acciones DB; borrar `app/data/feed.ts` y completar los tipos. `npx tsc --noEmit` guía los puntos de rotura.
3. **Feed server component**: `app/(staff)/page.tsx` lee de la base (posts de la guardería + children + photos con signed URLs + author). `PostCard` adaptado: author staff, `isOwn`/`canDelete`, ceros en hearts/comments, sin placeholder.
4. **Modal como publisher**: `new-post-modal.tsx` pasa a flujo real (createPost → upload → attachPhotos), con validación de 5 MB, `photo_consent`, estados de error en español y deshabilitado de Publicar durante la subida. Los chips de PARA se cargan de los niños activos de la base.
5. **Editar y borrar**: modal en modo edición (precargado, sincronización de fotos), botón Editar/Borrar en `PostCard` condicionado por rol, confirmación de borrado, `deletePost` con limpieza de Storage. `revalidatePath` en cada mutación.
6. **Verificación final**: `npx tsc --noEmit` + lint de archivos tocados + Playwright contra el feed y el modal (screenshots en `./playwright-mcp`) + prueba end-to-end con usuario staff y con usuario parent (feed filtrado) + queries de verificación de RLS.

## Acceptance criteria

- [x] El feed de `/` muestra los posts seed desde la base; no queda ninguna referencia al mock en memoria (no existe `app/data/feed.ts`).
- [x] Un staff logueado publica sin fotos (post de tipo comida): aparece arriba del feed con hora `HH:MM`, badge correcto, author = su nombre de usuario y "Publicado por vos".
- [x] Un staff publica con 1, 2, 3 y 4 fotos: se suben a Storage (`{daycare}/{post}/{n}`), quedan filas en `post_photos` con `position`, y el feed renderiza la grilla (1 ancha / 2–4 en 2×2) con signed URLs.
- [x] Publicar sin destinatario, tipo o descripción muestra los errores en español y no cierra el modal (regresión de SPEC 06).
- [x] Agregar una 5ª foto o un archivo de más de 5 MB muestra el mensaje correspondiente y no sube nada.
- [x] Etiquetar a un niño con `photo_consent = false` y agregar fotos bloquea el Publicar con el aviso en español; el mismo post sin fotos publica normal.
- [x] "Toda la guardería" etiqueta a todos los niños activos y `room_id` queda null en la fila.
- [x] Si algo falla durante la subida, no quedan archivos huérfanos en Storage ni post sin fotos a medias; el error se muestra en el modal.
- [x] Editar (solo el autor): el modal se abre precargado con destinatarios, tipo, texto y fotos existentes; quitar una foto existente borra su archivo de Storage y su fila; agregar fotos nuevas respeta el tope de 4 global; guardar actualiza el feed.
- [x] Un staff que no es autor no ve "Editar" ni "Borrar"; un admin ve "Borrar" en posts de otros pero no "Editar".
- [x] Borrar pide confirmación; confirmado: la fila se elimina (cascada), desaparece del feed y no quedan archivos en el prefijo del post.
- [x] Un parent logueado que entra a `/` ve el mismo feed pero solo con los posts etiquetados a sus hijos; RLS lo verifica con queries emulando el rol.
- [x] Un parent no puede insertar, editar ni borrar posts ni subir archivos (policies verificados por emulación de rol).
- [x] Hearts y comentarios muestran 0 en todos los posts; ningún texto de comentario fake aparece en el feed.
- [x] Regresión: `/children` y el resto de las pantallas no cambian.
- [x] `npx tsc --noEmit` pasa.
- [x] ESLint no agrega errores en los archivos tocados (el fallo preexistente de `references/pantallas/support.js` no cuenta).

## Decisions

- **Sí:** persistencia real reemplazando el mock de SPEC 06 — decisión del usuario.
- **Sí:** author = staff logueado (`author_id → users`), card muestra nombre y avatar del staff — decisión del usuario; resuelve el conflicto con el mock (que mostraba al primer niño como autor) a favor del schema de referencia.
- **Sí:** 7 tipos con `mood` en el enum — decisión del usuario; se desvía del schema de referencia (6 tipos) a conciencia.
- **Sí:** fotos en bucket privado `post-photos` + `post_photos`, subida directa desde el cliente con la sesión del usuario — decisión del usuario; RLS de Storage valida permisos, sin service role.
- **Sí:** máx 4 fotos y 5 MB por foto, sin compresión — decisión del usuario.
- **Sí:** feed solo desde la base con seed de demo; el mock se borra — decisión del usuario.
- **Sí:** "Toda la sala" pasa a "Toda la guardería": etiqueta a todos los niños activos y `room_id` null — decisión del usuario (el staff no tiene sala asignada y la guardería es multi-sala).
- **Sí:** policies RLS completas ya (insert/update/delete staff, select staff + padres por tags) — decisión del usuario; los padres quedan habilitados para leer aunque la UI de familia no exista.
- **Sí:** padres ven el feed de `/` filtrado por RLS como estado intermedio — decisión del usuario.
- **Sí:** hearts/comentarios en 0 sin tablas nuevas — decisión del usuario ("ceros honestos").
- **Sí:** bloqueo duro por `photo_consent` cuando el post lleva fotos — decisión del usuario.
- **Sí:** editar (solo autor, sincronización completa de fotos) y borrar (autor o admin, físico + archivos, con confirmación) dentro de esta spec — decisión del usuario, expandió el alcance a conciencia.
- **No:** likes/comentarios funcionales, `familia-feed`, notificaciones, compresión, lightbox, `room_id` real, drafts, title editable — cada una, si llega, va en su propio spec.

## Risks

| Riesgo | Mitigación |
| --- | --- |
| La subida de fotos es multi-paso (post → uploads → attach) y puede quedar estado a medias | Paso 4 del data model: limpieza compensatoria (borrar archivos subidos y el post si falla) |
| Signed URLs vencen y el cacheo de `cacheComponents` puede servir fotos muertas | Generar signed URLs en el render del feed con TTL amplio y `revalidatePath` en toda mutación; releer el doc de caching si refresca raro |
| Policies de Storage por prefijo son fáciles de dejar con huecos (o demasiado anchas) | Testear con queries/emulación por rol en la migración; validación del `db-security-auditor` antes de cerrar |
| El feed deja de refrescar tras las mutaciones con `cacheComponents: true` | `revalidatePath("/")` en las 4 acciones; prueba manual post-implementación |
| Editar con sincronización de fotos tiene muchos casos (quitar, agregar, reordenar implícito) | Contract claro: `keptPhotoIds` + nuevas; testear quitar todas, agregar sobre existentes, y reemplazo total |
| Los niños del modal pasan de mock a base: cantidad/distinta semilla puede romper tests visuales del comp | Aceptado: la base es la fuente de verdad desde SPEC 02; el seed conserva nombres equivalentes |
| Eliminar `app/data/feed.ts` rompe imports no detectados | `npx tsc --noEmit` después del paso 2 antes de seguir |
| `mood` fuera del enum del schema de referencia genera drift con `07-DB-Schema` | Documentado acá como decisión; si el schema se actualiza, avisar en la nota del enum |

## What is **not** in this spec

- Likes y comentarios funcionales, `familia-feed` y su UI de padre, notificaciones push, compresión/resize de imágenes, lightbox de galería, anuncios por sala con `room_id`, borradores y publicación programada. Cada una, si llega, va en su propio spec.
