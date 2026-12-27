# app

This folder contains application-level setup and configuration.

## What Belongs Here
- `store.ts`: Redux store creation, reducer registration, and middleware configuration
- `hooks.ts`: Typed Redux hooks such as `useAppDispatch` and `useAppSelector`
- Global providers, when required by the application

## What Does Not Belong Here
- API endpoints (they belong in `src/api`)
- Components that are specific to a feature
- Feature business logic

The store should register `baseApi.reducer` and the RTK Query middleware. Register additional feature reducers only when they are genuinely needed.
