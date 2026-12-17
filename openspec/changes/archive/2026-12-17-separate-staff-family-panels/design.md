# Design

## Context

Today all authenticated users share one shell: `app/(staff)/` holds the layout, `AuthGuard` (session check + `Profile` fetch with role), and the pages `/`, `/children`, `/children/[id]`. The feed reads through `getFeedData()` (`app/lib/feed.ts`), and the SPEC 12 RLS policies already return parents only the posts tagged to their children — so data-level scoping exists, but every parent lands in the staff panel. Constraints that shape the design: Next.js 16 with `cacheComponents: true` (cookies/`connection()` must run inside a `Suspense` boundary), `proxy.ts` is deliberately network-free (optimistic cookie checks only, per the project's SPEC 09 decision), and the mobile `TopBar` duplicates the publish entry point as a dead link.

## Goals / Non-Goals

**Goals:**
- Role-scoped URL spaces (`/staff/*`, `/family/*`) served by one unduplicated shell.
- Role gates enforced server-side per segment, using the profile already fetched by the guard.
- One feed implementation reused by both panels; revalidation covers both URLs.
- Role-aware sidebar navigation and a staff-only publish affordance.

**Non-Goals:**
- Visual fidelity to the `familia-feed.dc.html` mock (reactions, child filter chips, "Hola, Lucía" header) — future change.
- Real day-summary and family-account screens — placeholders only.
- Any database, RLS, or Storage change — SPEC 12 policies already scope parent reads.
- Compatibility redirects from removed URLs.

## Decisions

- **One route group `(app)` with per-segment gate layouts, not two parallel route groups.** A single `layout.tsx` keeps the shell (sidebar, top bar, guard) in one place; `staff/layout.tsx` and `family/layout.tsx` become thin role gates (`parent` → `/family`, staff/admin → `/staff`). Alternative: two route groups each with their own layout copy — rejected because the shell would drift between panels.
- **Share the profile fetch with `React.cache`.** The shell guard already loads `Profile` (with `role`); the segment gates need the same data. Wrapping the fetch in `React.cache` makes shell + gate + feed page share one query per request. Alternative: separate per-layout queries — rejected as wasteful; context-based role passing is not available to server layout gates.
- **Root redirector as a page, not in the proxy.** `app/page.tsx` (outside the group) reuses the guard's pattern — `connection()` + `cookies()` inside `Suspense`, `redirect()` by role. Alternative: role-based redirects in `proxy.ts` — rejected: the proxy only sees cookies, not a verified role, and must stay network-free per the Next 16 guidance the project already adopted.
- **One shared feed view consumed by `/staff` and `/family`.** The current staff feed page body becomes a shared server component; both pages render it, and RLS does the role filtering. Alternative: separate family feed code — rejected: duplicates the exact logic the user asked to keep identical ("same, only the filter changes").
- **Revalidate both panel URLs in feed actions.** `createPost`, `updatePost`, `deletePost` (and photo attach on create/edit) call `revalidatePath` for `/staff` and `/family` instead of `/`. Alternative: broader revalidation — rejected as unnecessary now that both feed URLs are known and few.
- **Role-aware nav as a prop, not pathname inference.** `SidebarNav` receives `role` from the shell's `Profile`; items per role point at the role's URLs. Alternative: derive items from `usePathname()` — rejected: the URL prefix does not identify a user's role reliably.
- **Hide the publish button server-side.** `Sidebar` conditionally renders `NewPostButton` based on `profile.role`. Alternative: CSS-hiding for parents — rejected: the affordance should not exist in the DOM for parents (RLS would reject their writes anyway).
- **Clean URL cut without redirects.** `/children` simply 404s after the move. Alternative: `next.config` redirects — rejected: nothing internal links the old URLs and the app has no external deep links to protect.

## Risks / Trade-offs

- [Feed actions keep revalidating `/` (no longer a feed) and both panels serve stale lists] → Change all `revalidatePath` calls in one pass and verify end-to-end: publish from `/staff`, confirm the post on `/family` for a linked parent.
- [`Profile` type import in `sidebar.tsx` points at `@/app/(staff)/auth-guard` and breaks on the move] → Update the import in the same commit as the restructure; run `npx tsc --noEmit` immediately after moving files to catch stragglers.
- [Gates without a cached profile would double the users query per request] → `React.cache` on the profile fetch before wiring the gates (pattern already proven by `getFeedTargetChildren`).
- [Verification needs a `parent` account with linked children] → If none exists in the base, create it through the SPEC 11 invitation flow during apply instead of adding a seed migration.
- [Root redirector can break static prerendering under `cacheComponents`] → Reuse the `connection()` + `Suspense` shape the current guard already runs in production.

## Migration Plan

Single restructure commit: move pages into the `(app)` group, add root redirector and gate layouts, extract the shared feed view, update nav/sidebar/actions, then `npx tsc --noEmit` plus the manual Playwright flows from the tasks. Rollback is a plain revert — no schema, data, or storage changes are involved.
