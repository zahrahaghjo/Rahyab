import { baseApi } from './baseApi';
import { realtimeConnection } from './realtime';
import type { CaseRealtimeEvent } from './realtime';
import type {
  CaseDetail,
  CaseListResponse,
  CaseSummary,
  CreateCaseInput,
} from '../features/cases/types';
import type { MessageListResponse } from '../features/chat/types';

function applyCaseRealtimeEvent(
  caseItem: CaseSummary,
  event: CaseRealtimeEvent,
) {
  if (event.case_id !== caseItem.id || event.revision < caseItem.revision) {
    return;
  }
  if (event.event_type === 'case.assignment_changed') {
    caseItem.assigned_operator = event.assigned_agent;
    caseItem.revision = event.revision;
  } else if (event.event_type === 'case.status_changed') {
    caseItem.status = event.status;
    caseItem.revision = event.revision;
  }
}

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
      async onCacheEntryAdded(
        _args,
        { updateCachedData, cacheDataLoaded, cacheEntryRemoved },
      ) {
        await cacheDataLoaded;
        const unsubscribe = realtimeConnection.subscribe((event) => {
          if (
            event.event_type !== 'case.assignment_changed' &&
            event.event_type !== 'case.status_changed'
          ) {
            return;
          }
          updateCachedData((draft) => {
            const item = draft.items.find(
              (caseItem) => caseItem.id === event.case_id,
            );
            if (item) applyCaseRealtimeEvent(item, event);
          });
        });
        try {
          await cacheEntryRemoved;
        } finally {
          unsubscribe();
        }
      },
    }),
    getCaseById: builder.query<CaseDetail, string>({
      query: (caseId) => `/cases/${caseId}`,
      providesTags: (_result, _error, caseId) => [{ type: 'Case', id: caseId }],
      async onCacheEntryAdded(
        caseId,
        { updateCachedData, cacheDataLoaded, cacheEntryRemoved },
      ) {
        await cacheDataLoaded;
        const unsubscribe = realtimeConnection.subscribe((event) => {
          if (
            event.case_id !== caseId ||
            (event.event_type !== 'case.assignment_changed' &&
              event.event_type !== 'case.status_changed')
          ) {
            return;
          }
          updateCachedData((draft) => {
            applyCaseRealtimeEvent(draft, event);
          });
        });
        try {
          await cacheEntryRemoved;
        } finally {
          unsubscribe();
        }
      },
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
