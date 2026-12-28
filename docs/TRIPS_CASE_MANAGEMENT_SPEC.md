# Trips & Passenger Case Management — Feature Spec

## Purpose

Allow a passenger to review their own trips, create a lost-item case for a selected trip, and track case status, assigned operator, and follow-up conversation.

## Feature Requirements

1. A passenger can only see their own trips.
2. A passenger can select one of their trips.
3. A passenger can create a lost-item case for a selected trip.
4. Every case must have a unique tracking code.
5. The passenger's initial description must be saved as the first chat message of the case.
6. A passenger can return to an existing case and continue its conversation from the trips or cases list.
7. The passenger can see the case status and the currently assigned operator (if any).

## Frontend Foundation Scope

- React 18, TypeScript strict mode, Vite, Tailwind CSS v4, React Router 7.
- Existing Redux Toolkit and RTK Query setup is reused; no additional state library.
- Persian language and RTL layout.
- Existing `docs/API_CONTRACT.md`, `frontend/DESIGN.md`, and project folder architecture are followed.

### Routes

- `/trips` — passenger trips list.
- `/cases` — passenger cases list.
- `/trips/:tripId/cases/new` — create a case for the selected trip.
- `/cases/:caseId` — case details and follow-up conversation.
- Unknown routes show a Persian not-found fallback.

### Layout and UI

- Shared passenger layout with header, navigation, page container, and responsive behavior.
- Shared primitives: button, card, badge, loading state, empty state, error state, page header, tracking code.
- All four routes have Persian page titles and are ready for feature-specific implementation.
- Trips page shows mock trip data with vehicle, plate, driver, trip times, status, and a CTA to create a case.
- Cases page shows mock cases with tracking code, item type, status, assigned operator, last update, filters, and link to case details.
- New-case page shows selected trip summary, item type, description, validation, and mock tracking-code success state.
- Case-detail page shows case status, assigned operator, initial description, mock message history (initial description as the first passenger message), and a local message composer.
- Mock data is temporary for UI development; backend integration is pending.

### Authentication and Backend

- Login, JWT storage, token handling, and protected routes are not implemented yet because the authentication backend is not available.
- No backend files, API contracts, or database architecture are changed by the frontend foundation work.

## Non-Goals for the Frontend Foundation Task

- Implementing trips/cases business logic or API integration.
- Implementing authentication or authorization.
- Installing new dependencies.
- Adding mock business data beyond the UI placeholders (subsequently allowed for UI polish).
