import { baseApi } from './baseApi';
import type { SupportSummary } from '../features/summaries/types';

export interface SummaryPatchInput {
  expected_version: number;
  item_specifications?: string;
  missing_information?: string;
  suggested_question?: string;
}

export const summariesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSummary: builder.query<SupportSummary, string>({
      query: (caseId) => `/cases/${encodeURIComponent(caseId)}/summary`,
      providesTags: (_result, _error, caseId) => [
        { type: 'Summary', id: caseId },
      ],
    }),
    createSummary: builder.mutation<SupportSummary, { caseId: string }>({
      query: ({ caseId }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/summary`,
        method: 'POST',
        body: {},
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Summary', id: caseId },
      ],
    }),
    regenerateSummary: builder.mutation<
      SupportSummary,
      { caseId: string; expected_version: number }
    >({
      query: ({ caseId, expected_version }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/summary`,
        method: 'POST',
        body: { regenerate: true, expected_version },
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Summary', id: caseId },
      ],
    }),
    patchSummary: builder.mutation<
      SupportSummary,
      { caseId: string; body: SummaryPatchInput }
    >({
      query: ({ caseId, body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/summary`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Summary', id: caseId },
      ],
    }),
    reviewSummary: builder.mutation<
      SupportSummary,
      {
        caseId: string;
        expected_version: number;
        decision: 'approved' | 'rejected';
      }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/summary/review`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Summary', id: caseId },
      ],
    }),
  }),
});

export const {
  useGetSummaryQuery,
  useCreateSummaryMutation,
  useRegenerateSummaryMutation,
  usePatchSummaryMutation,
  useReviewSummaryMutation,
} = summariesApi;
