import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

// Base URL is loaded from frontend environment variables.
// Fallback is used for local backend development.
const baseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1',
  credentials: 'include',
});

export const baseApi = createApi({
  reducerPath: 'api',

  baseQuery,

  tagTypes: ['User', 'Trip', 'Case', 'Message', 'LostItem', 'Reservation'],

  // Feature-specific endpoints will be injected here.
  endpoints: () => ({}),
});
