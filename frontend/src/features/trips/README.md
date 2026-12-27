# features

Each major product capability has its own folder. Keep related code together within its feature.

## Current Features
- `auth`: Sign-in, sign-out, and authentication state
- `trips`: Trips and trip-related information
- `cases`: Cases and case-management workflows
- `chat`: Conversations and messages
- `lost-items`: Lost/found item reports and related workflows
- `reservations`: Reservations

## Suggested Feature Structure
```text
feature-name/
  components/
  hooks/
  pages/
  types/
  index.ts
```
Create only the folders a feature actually needs. The internal structure may grow as the feature becomes more complex.

## Rules
- Keep feature-specific components, hooks, types, and logic inside the feature.
- Move code to shared folders only when it is genuinely reusable.
- Avoid importing internal files from another feature. When cross-feature access is required, expose a deliberate public API through that feature's `index.ts`.
- Define server endpoints in `src/api` and consume them through RTK Query.
