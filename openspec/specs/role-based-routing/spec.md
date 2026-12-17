# role-based-routing Specification

## Purpose

Route each audience to its own URL space: daycare staff work under `/staff/*`, linked parents browse under `/family/*`, and `/` sends every visitor to the right place by role, with cross-role access blocked.

## Requirements

### Requirement: Entry point routes by role
The root URL `/` SHALL act as a role redirector: visitors without a session SHALL be sent to `/login`, authenticated `parent` users SHALL be sent to `/family`, and authenticated `admin` or `staff` users SHALL be sent to `/staff`.

#### Scenario: Unauthenticated visitor opens the root URL
- **WHEN** a visitor without a valid session opens `/`
- **THEN** they are redirected to `/login`

#### Scenario: Parent opens the root URL
- **WHEN** a user with role `parent` opens `/`
- **THEN** they are redirected to `/family`

#### Scenario: Staff opens the root URL
- **WHEN** a user with role `admin` or `staff` opens `/`
- **THEN** they are redirected to `/staff`

### Requirement: Staff panel lives under the /staff prefix
The staff panel SHALL be served at `/staff` (feed), `/staff/children` (children list), and `/staff/children/[id]` (child detail). The former URLs `/` and `/children` SHALL no longer serve staff pages.

#### Scenario: Staff opens the children list
- **WHEN** a user with role `admin` or `staff` opens `/staff/children`
- **THEN** the children list is rendered under the shared shell

#### Scenario: Former staff URL is gone
- **WHEN** any user requests `/children`
- **THEN** the response is a not-found error, not the children list

### Requirement: Family panel lives under the /family prefix
The family panel SHALL be served at `/family` (feed), `/family/day-summary` (day summary), and `/family/account` (account). `/family` SHALL render the same feed interface as the staff feed, but scoped to posts tagged to the signed-in parent's linked children. `/family/day-summary` and `/family/account` SHALL render a minimal placeholder page until their dedicated screens are built.

#### Scenario: Parent opens the family feed
- **WHEN** a user with role `parent` opens `/family`
- **THEN** the feed renders with the same interface as the staff feed and shows only posts tagged to their linked children

#### Scenario: Parent opens a placeholder family page
- **WHEN** a user with role `parent` opens `/family/account`
- **THEN** a placeholder page responds successfully

### Requirement: Cross-role access is gated per prefix
The system SHALL redirect a `parent` user out of any `/staff/*` URL to `/family`, and SHALL redirect `admin` or `staff` users out of any `/family/*` URL to `/staff`.

#### Scenario: Parent tries to open a staff page
- **WHEN** a user with role `parent` opens `/staff` or any deeper `/staff/*` URL
- **THEN** they are redirected to `/family`

#### Scenario: Staff tries to open a family page
- **WHEN** a user with role `admin` or `staff` opens `/family` or any deeper `/family/*` URL
- **THEN** they are redirected to `/staff`

### Requirement: Private URLs require a session
Any `/staff/*` or `/family/*` URL SHALL require an authenticated session; visitors without one SHALL be redirected to `/login`.

#### Scenario: Visitor without session opens a private URL
- **WHEN** a visitor without a valid session opens `/staff`, `/family`, or any deeper URL under either prefix
- **THEN** they are redirected to `/login`

### Requirement: Sidebar navigation reflects the role
The sidebar navigation SHALL show the items and destinations of the signed-in user's role: staff and admins see Feed (`/staff`), Children (`/staff/children`), plus the not-yet-built staff items; parents see Feed (`/family`), Day summary (`/family/day-summary`), and My account (`/family/account`). The item for the current URL SHALL be highlighted as active.

#### Scenario: Staff sees staff navigation
- **WHEN** a user with role `admin` or `staff` views the shell at `/staff`
- **THEN** the navigation links to `/staff` and `/staff/children`, with Feed highlighted as active

#### Scenario: Parent sees family navigation
- **WHEN** a user with role `parent` views the shell at `/family/day-summary`
- **THEN** the navigation links to `/family`, `/family/day-summary`, and `/family/account`, with Day summary highlighted as active

### Requirement: Publishing is a staff-only affordance
The new-post affordance in the shell SHALL be visible only to `admin` and `staff` users and SHALL NOT be rendered for `parent` users.

#### Scenario: Parent does not see the publish button
- **WHEN** a user with role `parent` views the shell on any `/family/*` URL
- **THEN** no "new post" affordance is rendered

### Requirement: Feed mutations surface on both panels
After a staff member creates, edits, or deletes a post, both `/staff` and `/family` SHALL reflect the updated feed on their next render, so posts tagged to a child appear for the linked parent without manual cache tricks.

#### Scenario: New post reaches the linked parent
- **WHEN** a staff member publishes a post tagged to a child and the linked parent renders `/family`
- **THEN** the new post appears in the parent's feed
