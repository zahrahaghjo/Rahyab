# hooks

This folder contains generic hooks that are not tied to a specific feature.

Examples:
- Reusable UI or browser hooks
- Viewport and generic event hooks
- React hooks that can be reused across unrelated features

Hooks specific to trips, chat, or reservations must stay inside their feature. Typed Redux hooks such as `useAppDispatch` and `useAppSelector` belong in `src/app/hooks.ts`.
