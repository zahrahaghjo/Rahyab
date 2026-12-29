import { baseApi } from './baseApi';
import type {
  CaseDetail,
  CaseListResponse,
  CaseSummary,
  CreateCaseInput,
} from '../features/cases/types';
import type { MessageListResponse } from '../features/chat/types';

export interface CaseListParams {
  page?: number;
  page_size?: number;
}

export interface CaseMessagesParams {
  caseId: string;
  page?: number;
  page_size?: number;
}

export const casesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCases: builder.query<CaseListResponse, CaseListParams | void>({
      query: (params) => ({
        url: '/cases',
        params: params ?? { page: 1, page_size: 100 },
      }),
      providesTags: (result) =>
        result
          ? [
              ...result.items.map(({ id }) => ({ type: 'Case' as const, id })),
              { type: 'Case' as const, id: 'LIST' },
            ]
          : [{ type: 'Case' as const, id: 'LIST' }],
    }),
    getCaseById: builder.query<CaseDetail, string>({
      query: (caseId) => `/cases/${caseId}`,
      providesTags: (_result, _error, caseId) => [{ type: 'Case', id: caseId }],
    }),
    createCase: builder.mutation<CaseSummary, CreateCaseInput>({
      query: (body) => ({
        url: '/cases',
        method: 'POST',
        body,
      }),
      invalidatesTags: [{ type: 'Case', id: 'LIST' }],
    }),
    getCaseMessages: builder.query<MessageListResponse, CaseMessagesParams>({
      query: ({ caseId, page = 1, page_size = 100 }) => ({
        url: `/cases/${caseId}/messages`,
        params: { page, page_size },
      }),
      providesTags: (result, _error, { caseId }) =>
        result
          ? [
              ...result.items.map(({ id }) => ({
                type: 'Message' as const,
                id,
              })),
              { type: 'Message' as const, id: `CASE-${caseId}` },
            ]
          : [{ type: 'Message' as const, id: `CASE-${caseId}` }],
    }),
  }),
});

export const {
  useGetCasesQuery,
  useGetCaseByIdQuery,
  useCreateCaseMutation,
  useGetCaseMessagesQuery,
  useLazyGetCaseMessagesQuery,
} = casesApi;
