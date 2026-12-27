import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

// Base URL is loaded from frontend environment variables.
// Fallback is used for local backend development.
const baseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1',

  prepareHeaders: (headers) => {
    // TODO: AUTHENTICATION DECISION
    // Decide where JWT will be stored:
    // 1. HttpOnly Cookie (recommended for browser security)
    // 2. Memory / Redux state
    // 3. localStorage or sessionStorage
    //
    // If using Bearer JWT:
    // Read the access token from the selected storage
    // and append:
    // headers.set('Authorization', `Bearer ${token}`);

    // TODO: If the backend uses HttpOnly Cookie authentication,
    // coordinate cookie credentials and CORS settings with backend.
    // Example: credentials: 'include' in fetchBaseQuery config.

    // Content-Type is intentionally not forced here.
    // fetchBaseQuery handles JSON bodies automatically.
    // This also allows FormData requests without breaking boundaries.

    return headers;
  },
});

export const baseApi = createApi({
  reducerPath: 'api',

  baseQuery,

  tagTypes: ['User', 'Trip', 'Case', 'Message', 'LostItem', 'Reservation'],

  // Feature-specific endpoints will be injected here.
  endpoints: () => ({}),
});
