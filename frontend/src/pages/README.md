# pages

This folder contains route-level page components.

## Responsibilities
- Compose the components and features required by a page
- Read route parameters and connect page sections
- Define the page's overall structure

## Keep These Elsewhere
- Generic UI components belong in `components`.
- Feature-specific logic and components belong in `features/<name>`.
- API endpoint definitions belong in `api`.

Pages should coordinate feature components without taking ownership of their internal implementation details.
