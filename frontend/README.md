# Rahyab Frontend

This document describes the frontend architecture and development conventions for the Rahyab project.

## Technology Stack
- React, TypeScript, and Vite
- Redux Toolkit and RTK Query for application state and server data
- React Router for navigation
- ESLint and Prettier for code quality and formatting

## Architecture Principles
1. The project follows a Feature-Based architecture. Code that belongs to a specific capability must live in `src/features/<feature>`.
2. Code genuinely shared across multiple features belongs in `src/components`, `src/hooks`, `src/utils`, or `src/types`.
3. API configuration and RTK Query endpoints belong in `src/api`.
4. Use RTK Query to manage server state. Do not create duplicate Redux or component state for the same server data without a clear reason.
5. Keep feature-specific components and logic inside their feature. Do not move them into shared folders prematurely.
6. Before creating a new file or component, check whether an equivalent implementation already exists.

## Naming Conventions
- React components: `PascalCase.tsx`, e.g. `TripCard.tsx`
- TypeScript files and hooks: `camelCase.ts`, e.g. `useTrips.ts`
- Feature folders: `kebab-case`, e.g. `lost-items`
- Test files: `.test.ts` or `.test.tsx`

## Before Submitting Changes
Run these commands from the `frontend` directory:
```bash
npm run lint
npm run format:check
npm run build
```

## Important
The API Contract v1 is the source of truth for API paths, field names, authentication, and response formats.
