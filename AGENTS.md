<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Proyecto

- **OpenDayCare**: web para guarderías con UI en español (lado staff y lado familias). Auth, RLS, niños y feed ya funcionan contra Supabase; el desarrollo se guía por los diseños de `references/` y el flujo de specs.
- **Routing por roles:** el shell vive en `app/(app)/` con un solo layout; el staff navega en `/staff/*` (feed `/staff`, niños `/staff/children`), las familias en `/family/*` (feed `/family`, placeholders `/family/day-summary` y `/family/account`), y `/` re-rutea por rol (sin sesión → `/login`, parent → `/family`, admin/staff → `/staff`). Gates por rol en `app/(app)/{staff,family}/layout.tsx`; ver `openspec/specs/role-based-routing/spec.md`.
- Fuente de verdad del diseño: `references/pantallas/*.dc.html` — mockups HTML estáticos navegables (se enlazan entre sí; ábrelos directo en el navegador). Capturas en `references/screenshots/`. Copy en español rioplatense (voseo: "Compartí…").
- `references/` es material de diseño, no código del proyecto: no refactorizar ni "arreglar" sus archivos.

## Comandos

- `npm run dev` — dev server (Turbopack es el bundler por defecto en Next 16, también para `npm run build`).
- `npm run lint` — ESLint flat config, linta todo el repo.
- `npx tsc --noEmit` — typecheck (no hay script dedicado).
- No hay framework de tests instalado todavía.

### Gotcha de lint

`npm run lint` **falla hoy (exit 1)** por errores preexistentes en `references/pantallas/support.js` (runtime del formato de diseño, ajeno al proyecto). No es regresión propia: no lo "arregles"; para verificar cambios propios, evalúa solo los archivos tocados.

## Configuración Next.js no estándar

- `next.config.ts` activa `cacheComponents: true` + `partialPrefetching: true`: modelo nuevo de cacheo de Next 16. Antes de tocar fetching/caching, leer `node_modules/next/dist/docs/01-app/01-getting-started/08-caching.md`.
- Tailwind v4 corre vía `@tailwindcss/turbopack` en `turbopack.rules`: no hay PostCSS ni `tailwind.config.*`; la configuración es CSS-first en `app/globals.css` (`@theme`).
- Alias de importación: `@/*` → raíz del repo (no existe `src/`).

## MCPs

- Playwright screenshots y cualquier cosa relacionada a Playwright tienen que estar en la carpeta ./playwright-mcp
- Context 7 Usaremos este MCP para traer la documentacion actualizada del framework.
- Supabase: usaremos este MCP para interactuar con el proyecto (SQL, migraciones, logs, tipos TypeScript generados). Cambios de schema van directo al proyecto remoto: verificar antes de aplicar.

## Supabase

- Backend del proyecto. El schema de referencia vive en `C:\Diego\OpenCode\07-DB-Schema` (material externo, solo lectura): ya está implementado vía migraciones (ver `supabase/migrations/` y `specs/database/`); usalo como referencia para tablas nuevas.
- Skill `supabase` instalada en `.agents/skills/supabase/`: cargarla SIEMPRE antes de cualquier tarea que toque Supabase (DB, Auth, RLS, Storage, Edge Functions, Realtime, migraciones, debugging de errores HTTP/Postgres/RLS).
- Reglas clave que aplica la skill (no reinventar):
  - RLS habilitado en todas las tablas de schemas expuestos (`public` por defecto).
  - Nunca usar `auth.role()` (deprecado) ni `user_metadata` para autorización; usar `TO authenticated/anon` + predicado de ownership con `(select auth.uid())`.
  - Nunca exponer `service_role` ni secret keys en código de cliente; solo publishable keys.
  - Verificar cambios con una query de prueba después de implementar.

### Acceso a la base desde la app (Next.js)

- Interactuamos con la base usando los paquetes oficiales de Supabase: `@supabase/supabase-js` + `@supabase/ssr`. No inventar clientes ni usar fetch directo a la Data API.
- Helpers de cliente ya configurados en `utils/supabase/`:
  - `utils/supabase/server.ts` — `createClient(cookieStore)` para Server Components y Server Actions (usa `cookies()` de `next/headers`).
  - `utils/supabase/client.ts` — `createClient()` para Componentes de cliente (browser client).
  - `utils/supabase/proxy.ts` — `updateSession(request)`: refresca los tokens de auth en cada request; lo invoca `proxy.ts` en la raíz (Next 16 renombró `middleware.ts` a `proxy.ts`; no crear archivos `middleware.ts`).
- Credenciales en `.env.local`: `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (solo publishable key, nunca `service_role`).
- Auth ya está conectado (SPEC 09): login real, activación de cuentas (SPEC 11) y redirects de rutas protegidas activos en `utils/supabase/proxy.ts` (check optimista por cookies; el gate real corre server-side en `app/(app)/`).

## Skills instaladas

- Las skills del proyecto viven en `.agents/skills/` (`spec`, `spec-impl`, `supabase`); OpenCode las expone como skills disponibles con sus triggers en la descripción.
- `spec` y `spec-impl` ya están documentadas en la sección Spec Drive Development.
- Al instalar skills nuevas con `npx skills add`, quedan en `.agents/skills/` y conviene sumarlas acá.

## Base de datos (Supabase)

- Toda migración se aplica al proyecto remoto vía MCP `apply_migration` (queda en el historial del proyecto, visible en Dashboard) **y además** se crea su archivo espejo en `supabase/migrations/<timestamp>_<name>.sql` con el SQL idéntico al aplicado, para versionar el esquema en el repo. Nunca solo una de las dos cosas.
- El timestamp del archivo sigue el formato `YYYYMMDDHHMMSS` y coincide con el de la migración remota (lo devuelve `list_migrations`).
- DDL y datos van en migraciones separadas (ej. `create_daycares_table` + `seed_daycares`).
- RLS se habilita en toda tabla de `public` desde su propia migración; las policies se diseñan en la spec correspondiente (base deny-all + policies por rol según cada spec).
- `execute_sql` es solo para queries y verificación, nunca para DDL (no deja historial de migraciones).

## Spec Drive Development

Flujo por pantalla: `/spec` (crear) → `/spec-impl` (implementar) → `/spec-verifier` (verificar y marcar checks).

- **Ubicación de specs:** los specs de UI van en `specs/` (raíz) y los de base de datos en `specs/database/`. La numeración es global y continua: el número de un spec nuevo siempre es el más alto + 1, sin importar la carpeta (hoy: `01`–`06` y `09`–`12` en raíz, `07`–`08` en `specs/database/`).

- /spec Usaremos esta habilidad para crear las especificaciones.
- /spec-impl Usaremos esta skill para hacer las implementaciones. Cuando un paso del plan toca la base de datos (DDL, seed, RLS, policies, triggers), delega ese paso en el agente `db-migrator`.
- /spec-verifier Verifica los acceptance criteria de un spec, corrige lo que falle y marca los checks. Uso: `/spec-verifier @specs/01-home-feed-visual.md`. Definido en `.opencode/commands/spec-verifier.md`; ejecuta el agente `spec-verify` como subagent.
- Agente `spec-verify` (`.opencode/agents/spec-verify.md`): reverifica cada criterio desde cero con evidencia — comparación visual contra `references/pantallas/*.dc.html` con Playwright MCP (screenshots en `./playwright-mcp`), prácticas de Next.js vía Context7 + docs locales, y `npx tsc --noEmit` / lint (solo archivos tocados). Si un criterio falla, corrige `app/**`, `specs/**` o `next.config.ts` y re-verifica antes de marcar. Nunca edita `references/` ni `.opencode/`; no hace commits.
- Agente `db-migrator` (`.opencode/agents/db-migrator.md`): gestor de migraciones de Supabase. Diseña el SQL desde specs de DB (`specs/database/*.md`) o pedidos en lenguaje natural, lo aplica al proyecto remoto con MCP `apply_migration`, crea el espejo idéntico en `supabase/migrations/<timestamp>_<name>.sql` y al arrancar cada sesión reconcilia drift entre el historial remoto y el espejo local. Nunca edita `specs/` ni `references/`; se invoca directo (`@db-migrator`) o desde `/spec-impl` para los pasos que tocan la base.
- Agente `db-security-auditor` (`.opencode/agents/db-security-auditor.md`): auditor y corrector de seguridad de datos de Supabase. Detecta fugas de datos entre niños, padres y guarderías por RLS/roles mal configurados, verifica policies con queries emulando roles de usuario, aplica fixes vía `apply_migration` con espejo en `supabase/migrations/`, y valida con los advisors de seguridad del MCP. Usar cuando se pidan auditar seguridad de la base, revisar policies RLS o Storage, o verificar permisos por rol; se invoca directo (`@db-security-auditor`) o desde `/spec-impl` para validar las policies de una migración.
- Agente `accessibility-checker` (`.opencode/agents/accessibility-checker.md`): auditor y corrector de accesibilidad WCAG 2.2 AA (versión vigente de W3C). Revisa los archivos que se le indiquen (típicamente `app/**`), cita cada hallazgo por criterio de éxito con su número, verifica dinámicamente con Playwright MCP cuando aplica (teclado, foco, target size; screenshots en `./playwright-mcp`), corrige con el fix más chico posible y re-verifica con `tsc` + lint. Los fixes que cambien diseño visual se marcan como decisión, no se aplican. Nunca edita `references/`, `specs/` ni `.opencode/`; no hace commits.

## Reglas de codigo

- Usar codigo limpio, nombres, funciones y variables en ingles