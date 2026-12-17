# Proposal

## Why

Both audiences of OpenDayCare (daycare staff and linked parents) currently share one URL space: parents log in and land on the staff panel at `/`, and nothing in the routing reflects the staff/family split the product already has. SPEC 12 already scopes feed data per role at the database level (RLS returns parents only their children's posts), so the remaining gap is structural: role-scoped URLs, entry routing, and role-aware navigation. This change closes that gap so family-side screens can later be built on a stable URL structure.

## What Changes

- **BREAKING** — Staff pages move under a `/staff` prefix: `/` → `/staff`, `/children` → `/staff/children`, `/children/[id]` → `/staff/children/[id]`. Old URLs are removed without compatibility redirects.
- New `/family/*` URL space: `/family` renders the same feed view (RLS already filters posts per parent), `/family/day-summary` and `/family/account` exist as minimal placeholders for future screens.
- `/` becomes a role redirector: unauthenticated → `/login`, `parent` → `/family`, `admin`/`staff` → `/staff`.
- Single shared shell: one route group holds both segments with one layout (sidebar, top bar, session guard); per-segment layouts enforce role gates — a `parent` is redirected out of `/staff/*`, and staff/admin are redirected out of `/family/*`.
- Sidebar navigation becomes role-aware: staff see Feed, Children, Avisos, My account; family see Feed, Day summary, My account.
- The "New post" publish button is hidden for parents (RLS already blocks their writes).
- Feed server actions revalidate both `/staff` and `/family` instead of `/`.

## Capabilities

### New Capabilities

- `role-based-routing`: role-scoped URL structure (staff and family prefixes), the `/` entry redirector, cross-role access gates on both prefixes, role-aware sidebar navigation, and role-conditional publish affordances. Owns the durable rule that a role can only browse its own URL space.

### Modified Capabilities

(none — the existing OpenSpec capability inventory is empty; data-level feed scoping lives in the project's legacy spec notes, not in `openspec/specs/`, and it does not change in this change)

## Impact

- `app/(staff)/` is restructured into `app/(app)/` with `staff/` and `family/` segments; the `Profile` type import path in `sidebar.tsx` must follow the move.
- `app/components/sidebar-nav.tsx` (role-aware items), `app/components/sidebar.tsx` (conditional publish button), and the shared feed view extracted from the current staff feed page.
- `app/actions/feed.ts`: `revalidatePath` targets change from `/` to `/staff` + `/family`.
- Login (`/login`) and activation (`/activate-account`) redirects keep pointing at `/`, which now re-routes by role — no proxy changes needed.
- No database, RLS, or Storage changes; feed filtering for parents is already enforced by the policies shipped with SPEC 12.
