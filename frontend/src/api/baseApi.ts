import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

import { readStoredAuthToken } from '../features/auth/tokenStorage';

// Base URL is loaded from frontend environment variables.
// Fallback is used for local backend development.
const baseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1',

  prepareHeaders: (headers) => {
    const storedToken = readStoredAuthToken();
    if (storedToken?.source === 'backend') {
      headers.set('Authorization', `Bearer ${storedToken.value}`);
    }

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
