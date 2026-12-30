import { baseApi } from './baseApi';
import type {
  DuplicateCandidatesResponse,
  FoundItem,
  FoundItemCreateInput,
  FoundItemCreatedResponse,
  FoundItemListResponse,
  FoundItemUpdateInput,
  FoundReport,
  FoundReportUpdateInput,
  MergeReportsResponse,
  ReportMatchesResponse,
} from '../features/lost-items/types';

export interface FoundItemsParams {
  q?: string;
  status?: string;
  item_type?: string;
  page?: number;
  page_size?: number;
}

export const foundItemsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getFoundItems: builder.query<
      FoundItemListResponse,
      FoundItemsParams | void
    >({
      query: (params) => ({
        url: '/found-items',
        params: params ?? { page: 1, page_size: 100 },
      }),
      providesTags: (result) => [
        { type: 'FoundItem' as const, id: 'LIST' },
        ...(result
          ? result.items.map((item) => ({
              type: 'FoundItem' as const,
              id: item.id,
            }))
          : []),
      ],
    }),
    createFoundItem: builder.mutation<
      FoundItemCreatedResponse,
      FoundItemCreateInput
    >({
      query: (body) => ({ url: '/found-items', method: 'POST', body }),
      invalidatesTags: [
        { type: 'FoundItem', id: 'LIST' },
        { type: 'FoundReport', id: 'LIST' },
      ],
    }),
    updateFoundItem: builder.mutation<
      FoundItem,
      { itemId: string; body: FoundItemUpdateInput }
    >({
      query: ({ itemId, body }) => ({
        url: `/found-items/${encodeURIComponent(itemId)}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (_result, _error, { itemId }) => [
        { type: 'FoundItem' as const, id: 'LIST' },
        { type: 'FoundItem' as const, id: itemId },
      ],
    }),
    updateFoundReport: builder.mutation<
      FoundReport,
      { reportId: string; body: FoundReportUpdateInput }
    >({
      query: ({ reportId, body }) => ({
        url: `/found-reports/${encodeURIComponent(reportId)}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: [
        { type: 'FoundItem', id: 'LIST' },
        { type: 'FoundReport', id: 'LIST' },
      ],
    }),
    getReportMatches: builder.query<ReportMatchesResponse, string>({
      query: (reportId) =>
        `/found-reports/${encodeURIComponent(reportId)}/matches`,
      providesTags: (_result, _error, reportId) => [
        { type: 'FoundReport', id: `MATCHES-${reportId}` },
      ],
    }),
    getReportDuplicates: builder.query<DuplicateCandidatesResponse, string>({
      query: (reportId) =>
        `/found-reports/${encodeURIComponent(reportId)}/duplicates`,
    }),
    mergeReports: builder.mutation<
      MergeReportsResponse,
      {
        source_tracking_code: string;
        target_tracking_code: string;
        reason: string;
      }
    >({
      query: (body) => ({ url: '/found-reports/merge', method: 'POST', body }),
      invalidatesTags: [
        { type: 'FoundItem', id: 'LIST' },
        { type: 'FoundReport', id: 'LIST' },
      ],
    }),
  }),
});

export const {
  useGetFoundItemsQuery,
  useCreateFoundItemMutation,
  useUpdateFoundItemMutation,
  useUpdateFoundReportMutation,
  useGetReportMatchesQuery,
  useLazyGetReportDuplicatesQuery,
  useMergeReportsMutation,
} = foundItemsApi;
