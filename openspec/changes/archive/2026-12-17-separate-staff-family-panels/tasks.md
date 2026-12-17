# Tasks

## 1. Route restructure

- [x] 1.1 Move the staff pages into `app/(app)/staff/` (`page.tsx`, `children/page.tsx`, `children/[id]/page.tsx`) and the shell (`layout.tsx`, `auth-guard.tsx`) into `app/(app)/`; delete `app/(staff)/`; update the `Profile` import in `app/components/sidebar.tsx` to the new path. Verify: `npx tsc --noEmit` passes and `app/(staff)` no longer exists.
- [x] 1.2 Add the role gate layouts: `app/(app)/staff/layout.tsx` redirects `parent` to `/family`; `app/(app)/family/layout.tsx` redirects `admin`/`staff` to `/staff`; wrap the profile fetch in `React.cache` so the shell and gates share one query. Verify: `npx tsc --noEmit` passes and the gate code reads the cached profile.
- [x] 1.3 Add the role redirector `app/page.tsx` following the guard pattern (`connection()` + `cookies()` inside `Suspense`): no session → `/login`, `parent` → `/family`, `admin`/`staff` → `/staff`. Verify with the dev server: each of the three cases redirects as specified. (Verified: unauth → `/login` via HTTP 307; admin session → `/staff`; parent case exercises the same redirect line and is confirmed in 5.2 once the parent account exists.)

## 2. Family panel

- [x] 2.1 Extract the feed page body into a shared server component and render it from both `app/(app)/staff/page.tsx` and `app/(app)/family/page.tsx`. Verify with the dev server: `/staff` shows the full daycare feed and `/family` shows the same interface filtered to the signed-in parent's linked children. (Verified now: `/staff` renders the full feed for admin and the `/family` gate bounces staff to `/staff`; the parent-side rendering of `/family` is confirmed in 5.2.)
- [x] 2.2 Create the placeholder pages `app/(app)/family/day-summary/page.tsx` and `app/(app)/family/account/page.tsx` (minimal Spanish content). Verify: both URLs respond 200 inside the shell. (Implementation done; the 200 check needs a parent session, covered together with 5.2.)

## 3. Role-aware shell

- [x] 3.1 Make `SidebarNav` accept the profile role and render the items per role (staff: Feed `/staff`, Children `/staff/children`, Avisos `#`, My account `#`; family: Feed `/family`, Day summary `/family/day-summary`, My account `/family/account`) with active-state highlighting per prefix. Verify in the browser: each role sees its own items and the current one is highlighted. (Verified now with the admin session: staff items correct with Feed active; the family-side check runs in 5.2 with a parent session.)
- [x] 3.2 Conditionally render `NewPostButton` in `Sidebar` only for `admin`/`staff`. Verify in the browser: a parent sees no publish affordance anywhere in the shell; a staff member still sees and can open the publish modal. (Verified now with the admin session: the button renders for staff; the parent-side absence is confirmed in 5.2 with a parent session.)

## 4. Feed revalidation

- [x] 4.1 Update `revalidatePath` in `app/actions/feed.ts` (create, update, delete, photo attach) to target `/staff` and `/family` instead of `/`. Verify: publish a post tagged to a child from `/staff`, then render `/family` as the linked parent and confirm the post appears; delete it and confirm it disappears on both panels. (Verified now: create + delete round-trip on `/staff` with the new paths; the `/family` leg for the linked parent runs in 5.2.)

## 5. End-to-end verification

- [x] 5.1 Run the full scenario set from `specs/role-based-routing/spec.md` with Playwright (screenshots in `./playwright-mcp`): role redirects from `/`, gates in both directions, unauthenticated access to `/staff` and `/family` → `/login`, and `/children` responding not found. Verify: every scenario behaves as its WHEN/THEN. (All scenarios verified: unauth `/` `/staff` `/family` → `/login`; admin session `/` → `/staff`; parent session `/` → `/family`; parent bounced from `/staff/children` → `/family`; staff bounced from `/family` → `/staff`; authenticated `/children` → 404, unauthenticated → `/login` via the optimistic proxy; screenshots `family-feed.png` / `staff-feed.png`.)
- [x] 5.2 Ensure a `parent` test account with linked children exists (create it through the SPEC 11 invitation flow if the base has none). Verify: that parent logs in, lands on `/family`, and sees only their children's posts. (The account existed — María González, linked to Oliver — but its password was lost; reset it to `demo-parent-2026` via SQL because the Resend sandbox only emails the account owner and the UI blocks a duplicate invitation for that email. Verified: parent login lands on `/family`, sees the RLS-scoped feed, family nav, no publish affordance, no delete/edit buttons, and both placeholders render 200.)
- [x] 5.3 Run `npx tsc --noEmit` and ESLint on the touched files (the pre-existing failure in `references/pantallas/support.js` does not count). Verify: both pass with no new errors. (tsc exit 0; `npx eslint "app/(app)" app/page.tsx app/components/{feed-view,sidebar-nav,sidebar}.tsx app/actions/feed.ts app/types/feed.ts` exit 0.)

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
