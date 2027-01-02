import { baseApi } from './baseApi';
import type {
  DuplicateCandidatesResponse,
  FoundItem,
  FoundItemCreateInput,
  FoundItemCreatedResponse,
  FoundItemListResponse,
  FoundItemUpdateInput,
  FoundReport,
  FoundReportListResponse,
  FoundReportStatus,
  FoundReportUpdateInput,
  MergeReportsResponse,
  ReportMatchesResponse,
  VehicleOption,
} from '../features/lost-items/types';

export interface FoundItemsParams {
  q?: string;
  status?: string;
  item_type?: string;
  page?: number;
  page_size?: number;
}

export interface FoundReportsParams {
  q?: string;
  status?: FoundReportStatus;
  item_type?: string;
  vehicle_id?: string;
  page?: number;
  page_size?: number;
}

export interface ReportMatchesParams {
  reportId: string;
  version?: number;
}

export const foundItemsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getVehicles: builder.query<VehicleOption[], void>({
      query: () => '/vehicles',
    }),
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
    getFoundReports: builder.query<
      FoundReportListResponse,
      FoundReportsParams | void
    >({
      query: (params) => ({
        url: '/found-reports',
        params: params ?? { page: 1, page_size: 100 },
      }),
      providesTags: (result) => [
        { type: 'FoundReport' as const, id: 'LIST' },
        ...(result
          ? result.items.map((report) => ({
              type: 'FoundReport' as const,
              id: report.id,
            }))
          : []),
      ],
    }),
    getFoundItem: builder.query<FoundItem, string>({
      query: (itemId) => `/found-items/${encodeURIComponent(itemId)}`,
      providesTags: (_result, _error, itemId) => [
        { type: 'FoundItem' as const, id: itemId },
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
        { type: 'FoundReport' as const, id: 'LIST' },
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
      async onQueryStarted({ reportId }, { dispatch, queryFulfilled }) {
        let itemId: string;
        try {
          const { data } = await queryFulfilled;
          itemId = data.found_item_id;
        } catch {
          return;
        }
        dispatch(
          foundItemsApi.util.invalidateTags([
            { type: 'FoundItem', id: 'LIST' },
            { type: 'FoundItem', id: itemId },
            { type: 'FoundReport', id: 'LIST' },
            { type: 'FoundReport', id: reportId },
            { type: 'FoundReport', id: `MATCHES-${reportId}` },
          ]),
        );
      },
    }),
    getReportMatches: builder.query<
      ReportMatchesResponse,
      string | ReportMatchesParams
    >({
      query: (arg) => {
        const reportId = typeof arg === 'string' ? arg : arg.reportId;
        return `/found-reports/${encodeURIComponent(reportId)}/matches`;
      },
      providesTags: (_result, _error, arg) => {
        const reportId = typeof arg === 'string' ? arg : arg.reportId;
        return [{ type: 'FoundReport', id: `MATCHES-${reportId}` }];
      },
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
      invalidatesTags: [{ type: 'FoundItem' }, { type: 'FoundReport' }],
    }),
  }),
});

export const {
  useGetVehiclesQuery,
  useGetFoundItemsQuery,
  useGetFoundReportsQuery,
  useGetFoundItemQuery,
  useCreateFoundItemMutation,
  useUpdateFoundItemMutation,
  useUpdateFoundReportMutation,
  useGetReportMatchesQuery,
  useLazyGetReportDuplicatesQuery,
  useMergeReportsMutation,
} = foundItemsApi;
