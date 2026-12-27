# routes

This folder contains application route definitions and route access policies.

Examples:
- React Router configuration
- Public and protected routes
- Route guards and access wrappers
- Mapping routes to page components

Authentication logic belongs in the `auth` feature. Routes should consume the appropriate authentication state or service to make navigation decisions. Keep page components in `pages`.
