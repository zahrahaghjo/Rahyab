import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import type {
  BaseQueryFn,
  FetchArgs,
  FetchBaseQueryError,
} from '@reduxjs/toolkit/query';

import { notifyUnauthorized } from '../features/auth/sessionEvents';
import { resolveApiBaseUrl } from './apiBaseUrl';

const rawBaseQuery = fetchBaseQuery({
  baseUrl: resolveApiBaseUrl(),
  credentials: 'include',
});

const bypassUnauthorizedRedirect = new Set(['/auth/login', '/auth/me']);

export const baseQuery: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const result = await rawBaseQuery(args, api, extraOptions);

  if (result.error?.status === 401) {
    const url = typeof args === 'string' ? args : args.url;
    const path = url.split('?')[0];
    if (!bypassUnauthorizedRedirect.has(path)) notifyUnauthorized();
  }

  return result;
};

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: [
    'User',
    'Trip',
    'Case',
    'AgentCase',
    'Message',
    'InternalNote',
    'History',
    'Summary',
    'LostItem',
    'FoundItem',
    'FoundReport',
    'Reservation',
  ],
  endpoints: () => ({}),
});
