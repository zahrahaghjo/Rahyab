import { baseApi } from './baseApi';
import { realtimeConnection } from './realtime';
import type { CaseRealtimeEvent } from './realtime';
import type { RootState } from '../app/store';
import type {
  CaseDetail,
  CaseListResponse,
  CaseSummary,
  CreateCaseInput,
} from '../features/cases/types';
import type {
  CaseMessage,
  InternalNote,
  InternalNoteListResponse,
  MessageListResponse,
} from '../features/chat/types';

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

function matchesQueue(
  caseItem: CaseSummary,
  queue: CaseListParams['queue'],
) {
  if (!queue) return true;
  if (queue === 'waiting') {
    return (
      caseItem.assigned_operator === null &&
      (caseItem.status === 'ai_handling' ||
        caseItem.status === 'waiting_agent')
    );
  }
  if (queue === 'assigned') return caseItem.status === 'in_progress';
  return caseItem.status === 'closed';
}

export interface CaseListParams {
  page?: number;
  page_size?: number;
  queue?: 'waiting' | 'assigned' | 'closed';
  tracking_code?: string;
  item_type?: string;
}

export interface CaseMessagesParams {
  caseId: string;
  page?: number;
  page_size?: number;
}

export interface CaseNotesParams {
  caseId: string;
  page?: number;
  page_size?: number;
}

export interface SendMessageInput {
  caseId: string;
  content: string;
  client_message_id: string;
}

function mergePublicMessage(items: CaseMessage[], incoming: CaseMessage) {
  const filtered = items.filter(
    (item) =>
      item.id !== incoming.id &&
      !(
        item.client_message_id &&
        incoming.client_message_id &&
        item.client_message_id === incoming.client_message_id
      ),
  );
  filtered.push(incoming);
  filtered.sort(
    (left, right) =>
      new Date(right.created_at).getTime() -
        new Date(left.created_at).getTime() || right.id.localeCompare(left.id),
  );
  items.splice(0, items.length, ...filtered);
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
        { updateCachedData, cacheDataLoaded, cacheEntryRemoved, getState },
      ) {
        await cacheDataLoaded;
        const unsubscribe = realtimeConnection.subscribe((event) => {
          if (event.event_type === 'case.created') {
            if (
              (_args?.page ?? 1) !== 1 ||
              !matchesQueue(event.case, _args?.queue)
            ) {
              return;
            }
            updateCachedData((draft) => {
              if (draft.items.some((item) => item.id === event.case.id)) return;
              draft.items.unshift(event.case);
              draft.total += 1;
            });
            return;
          }
          if (
            event.event_type !== 'case.assignment_changed' &&
            event.event_type !== 'case.status_changed'
          ) {
            return;
          }
          if (event.event_type === 'case.assignment_changed') {
            const user = (getState() as RootState).auth.user;
            if (
              user?.role === 'agent' &&
              event.assigned_agent &&
              event.assigned_agent.id !== user.id
            ) {
              updateCachedData((draft) => {
                const index = draft.items.findIndex(
                  (caseItem) => caseItem.id === event.case_id,
                );
                if (index === -1) return;
                draft.items.splice(index, 1);
                draft.total = Math.max(0, draft.total - 1);
              });
              return;
            }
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
    claimCase: builder.mutation<
      CaseSummary,
      { caseId: string; idempotency_key: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${caseId}/claim`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Case', id: caseId },
        { type: 'Case', id: 'LIST' },
      ],
    }),
    assignCase: builder.mutation<
      CaseSummary,
      {
        caseId: string;
        agent_id: string;
        idempotency_key: string;
        reason?: string;
      }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${caseId}/assign`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Case', id: caseId },
        { type: 'Case', id: 'LIST' },
      ],
    }),
    closeCase: builder.mutation<
      { case_id: string; status: string; revision: number },
      { caseId: string; reason: string; idempotency_key: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${caseId}/status`,
        method: 'PATCH',
        body: { status: 'closed', ...body },
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Case', id: caseId },
        { type: 'Case', id: 'LIST' },
      ],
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
      async onCacheEntryAdded(
        { caseId },
        { updateCachedData, cacheDataLoaded, cacheEntryRemoved },
      ) {
        await cacheDataLoaded;
        const unsubscribe = realtimeConnection.subscribe((event) => {
          if (
            event.event_type !== 'message.created' ||
            event.case_id !== caseId ||
            event.message.visibility === 'internal'
          ) {
            return;
          }
          const publicMessage = { ...event.message };
          delete publicMessage.visibility;
          updateCachedData((draft) => {
            mergePublicMessage(draft.items, publicMessage);
          });
        });
        try {
          await cacheEntryRemoved;
        } finally {
          unsubscribe();
        }
      },
    }),
    sendAgentMessage: builder.mutation<CaseMessage, SendMessageInput>({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${caseId}/messages`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Message', id: `CASE-${caseId}` },
      ],
    }),
    getInternalNotes: builder.query<InternalNoteListResponse, CaseNotesParams>({
      query: ({ caseId, page = 1, page_size = 100 }) => ({
        url: `/cases/${caseId}/internal-notes`,
        params: { page, page_size },
      }),
      providesTags: (_result, _error, { caseId }) => [
        { type: 'Message', id: `NOTES-${caseId}` },
      ],
    }),
    addInternalNote: builder.mutation<InternalNote, SendMessageInput>({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${caseId}/internal-notes`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        { type: 'Message', id: `NOTES-${caseId}` },
      ],
    }),
  }),
});

export const {
  useGetCasesQuery,
  useGetCaseByIdQuery,
  useCreateCaseMutation,
  useClaimCaseMutation,
  useAssignCaseMutation,
  useCloseCaseMutation,
  useGetCaseMessagesQuery,
  useLazyGetCaseMessagesQuery,
  useSendAgentMessageMutation,
  useGetInternalNotesQuery,
  useAddInternalNoteMutation,
} = casesApi;
