# auth

All authentication-specific code belongs in this folder.

Examples:
- Sign-in and sign-out forms
- Authentication status UI
- Authentication-specific hooks and types
- Account-related pages and components

Define authentication endpoints in `src/api`. Never expose tokens or sensitive information in logs or client-side source code. Route access control is coordinated with `src/routes`.

## Local mock authentication

Mock authentication is enabled only in Vite development mode when `VITE_ENABLE_MOCK_AUTH=true` is set in the frontend environment. The example environment keeps it disabled by default, and production builds always disable it. Mock tokens are tagged as `mock` in session storage and are never attached to RTK Query requests. Backend tokens use a separate `backend` tag and are the only tokens sent as Bearer credentials.

The mock service keeps its own `passenger` and `expert` account types. It maps the mock `expert` account to the shared `agent` application role; production roles remain `passenger`, `agent`, and `admin`. Keep backend endpoint definitions in `src/api/auth.api.ts` and add them only after the backend request and response schemas are agreed.
