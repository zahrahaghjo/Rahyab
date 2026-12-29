import { baseApi } from './baseApi';
import type { Trip } from '../features/trips/types';

export interface TripListResponse {
  items: Trip[];
  total: number;
  page: number;
  page_size: number;
}

export interface TripListParams {
  page?: number;
  page_size?: number;
}

export const tripsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getTrips: builder.query<TripListResponse, TripListParams | void>({
      query: (params) => ({
        url: '/trips',
        params: params ?? { page: 1, page_size: 100 },
      }),
      providesTags: ['Trip'],
    }),
    getTripById: builder.query<Trip, string>({
      query: (tripId) => `/trips/${tripId}`,
      providesTags: (_result, _error, tripId) => [{ type: 'Trip', id: tripId }],
    }),
  }),
});

export const { useGetTripsQuery, useGetTripByIdQuery } = tripsApi;
