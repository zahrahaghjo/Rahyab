# api

This folder contains the API integration layer and RTK Query endpoint definitions.

## Responsibilities
- `baseApi.ts`: Base API configuration, `baseQuery`, shared settings, and tag types
- Endpoint files: Feature/domain endpoints injected with `baseApi.injectEndpoints`
- If a `client.ts` file exists, its responsibility must be clearly aligned with `baseApi`. Avoid maintaining two independent request layers.

## Rules
1. Do not use direct `fetch` or `axios` calls in UI components for product API requests.
2. Group related endpoints by domain, for example `trips.api.ts`.
3. Consume generated RTK Query hooks from this layer or from a feature's public exports.
4. Use `providesTags` and `invalidatesTags` correctly for cache management.
5. Follow API Contract v1 for request and response structures.
6. Keep request transformation and API error handling in the API layer where appropriate, rather than inside JSX.

## Suggested File Names
`auth.api.ts`, `trips.api.ts`, `cases.api.ts`, `chat.api.ts`, `lostItems.api.ts`, `reservations.api.ts`
