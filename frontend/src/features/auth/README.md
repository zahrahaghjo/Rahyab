# auth

All authentication-specific code belongs in this folder.

Examples:
- Sign-in and sign-out forms
- Authentication status UI
- Authentication-specific hooks and types
- Account-related pages and components

Define authentication endpoints in `src/api`. Never expose tokens or sensitive information in logs or client-side source code. Route access control is coordinated with `src/routes`.
