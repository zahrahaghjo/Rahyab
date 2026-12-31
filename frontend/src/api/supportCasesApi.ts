import { baseApi } from './baseApi';
import type {
  AgentCaseDetail,
  AgentCaseListResponse,
  Operator,
} from '../features/cases/types';
import type { CaseMatchesResponse } from '../features/lost-items/types';
import type { CaseMessage, MessageListResponse } from '../features/chat/types';
import type { InternalNote } from '../features/chat/types';
import type {
  Reservation,
  CloseCaseResponse,
  HandoverResponse,
} from '../features/reservations/types';

export interface AgentCaseListParams {
  queue?: 'waiting' | 'mine' | 'closed';
  q?: string;
  item_type?: string;
  page?: number;
  page_size?: number;
}

export interface CaseHistoryItem {
  id: string;
  reservation_id: string | null;
  event_type: string;
  actor_id: string | null;
  actor_username: string | null;
  from_agent_id: string | null;
  from_agent_username: string | null;
  to_agent_id: string | null;
  to_agent_username: string | null;
  reason: string | null;
  created_at: string;
}

export interface CaseHistoryResponse {
  items: CaseHistoryItem[];
  total: number;
  page: number;
  page_size: number;
}

const invalidateCase = (caseId: string) => [
  { type: 'AgentCase' as const, id: caseId },
  { type: 'AgentCase' as const, id: 'LIST' },
  { type: 'Case' as const, id: caseId },
  { type: 'Case' as const, id: 'LIST' },
];

export const supportCasesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAgentCases: builder.query<
      AgentCaseListResponse,
      AgentCaseListParams | void
    >({
      query: (params) => ({
        url: '/cases',
        params: params ?? { page: 1, page_size: 100 },
      }),
      providesTags: (result, _error, params) => [
        {
          type: 'AgentCase' as const,
          id: `QUEUE-${params && 'queue' in params ? (params.queue ?? 'all') : 'all'}`,
        },
        { type: 'AgentCase' as const, id: 'LIST' },
        ...(result
          ? result.items.map((item) => ({
              type: 'AgentCase' as const,
              id: item.id,
            }))
          : []),
      ],
    }),
    getAgentCase: builder.query<AgentCaseDetail, string>({
      query: (caseId) => `/cases/${encodeURIComponent(caseId)}`,
      providesTags: (_result, _error, caseId) => [
        { type: 'AgentCase' as const, id: caseId },
        { type: 'Case' as const, id: caseId },
      ],
    }),
    getAgents: builder.query<Operator[], void>({
      query: () => '/agents',
    }),
    claimCase: builder.mutation<
      AgentCaseDetail,
      { caseId: string; idempotency_key?: string; reason?: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/claim`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => invalidateCase(caseId),
    }),
    assignCase: builder.mutation<
      AgentCaseDetail,
      {
        caseId: string;
        agent_id: string;
        reason: string;
        idempotency_key?: string;
      }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/assign`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'History' as const, id: caseId },
      ],
    }),
    getCaseHistory: builder.query<
      CaseHistoryResponse,
      { caseId: string; page_size?: number }
    >({
      query: ({ caseId, page_size = 50 }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/history`,
        params: { page: 1, page_size },
      }),
      providesTags: (_result, _error, { caseId }) => [
        { type: 'History' as const, id: caseId },
      ],
    }),
    getSupportMessages: builder.query<
      MessageListResponse,
      { caseId: string; page_size?: number }
    >({
      query: ({ caseId, page_size = 100 }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/support/messages`,
        params: { page: 1, page_size },
      }),
      providesTags: (_result, _error, { caseId }) => [
        { type: 'Message' as const, id: `SUPPORT-${caseId}` },
      ],
    }),
    sendAgentReply: builder.mutation<
      CaseMessage,
      { caseId: string; content: string; client_message_id: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/messages`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'Message' as const, id: `SUPPORT-${caseId}` },
        { type: 'Message' as const, id: `CASE-${caseId}` },
      ],
    }),
    getInternalNotes: builder.query<
      { items: InternalNote[]; total: number; page: number; page_size: number },
      { caseId: string; page_size?: number }
    >({
      query: ({ caseId, page_size = 100 }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/internal-notes`,
        params: { page: 1, page_size },
      }),
      providesTags: (_result, _error, { caseId }) => [
        { type: 'InternalNote' as const, id: caseId },
      ],
    }),
    createInternalNote: builder.mutation<
      InternalNote,
      { caseId: string; content: string; client_message_id: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/internal-notes`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'InternalNote' as const, id: caseId },
      ],
    }),
    getCaseMatches: builder.query<CaseMatchesResponse, string>({
      query: (caseId) => `/cases/${encodeURIComponent(caseId)}/matches`,
      providesTags: (_result, _error, caseId) => [
        { type: 'FoundItem' as const, id: `CASE-${caseId}` },
      ],
    }),
    reserveItem: builder.mutation<
      Reservation,
      {
        case_id: string;
        found_item_id: string;
        reason: string;
        idempotency_key: string;
      }
    >({
      query: (body) => ({ url: '/reservations', method: 'POST', body }),
      invalidatesTags: (_result, _error, { case_id }) => [
        ...invalidateCase(case_id),
        { type: 'Reservation' as const, id: 'LIST' },
        { type: 'FoundItem' as const, id: `CASE-${case_id}` },
        { type: 'FoundItem' as const, id: 'LIST' },
      ],
    }),
    cancelReservation: builder.mutation<
      Reservation,
      {
        reservationId: string;
        caseId: string;
        reason: string;
        idempotency_key: string;
      }
    >({
      query: ({ reservationId, reason, idempotency_key }) => ({
        url: `/reservations/${encodeURIComponent(reservationId)}/cancel`,
        method: 'POST',
        body: { reason, idempotency_key },
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'Reservation' as const, id: 'LIST' },
        { type: 'FoundItem' as const, id: `CASE-${caseId}` },
        { type: 'FoundItem' as const, id: 'LIST' },
      ],
    }),
    handoverReservation: builder.mutation<
      HandoverResponse,
      { reservationId: string; caseId: string; idempotency_key: string }
    >({
      query: ({ reservationId, idempotency_key }) => ({
        url: `/reservations/${encodeURIComponent(reservationId)}/handover`,
        method: 'POST',
        body: { idempotency_key },
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'Message' as const, id: `SUPPORT-${caseId}` },
        { type: 'Message' as const, id: `CASE-${caseId}` },
        { type: 'History' as const, id: caseId },
        { type: 'FoundItem' as const, id: `CASE-${caseId}` },
        { type: 'FoundItem' as const, id: 'LIST' },
      ],
    }),
    closeCase: builder.mutation<
      CloseCaseResponse,
      { caseId: string; reason: string; idempotency_key: string }
    >({
      query: ({ caseId, ...body }) => ({
        url: `/cases/${encodeURIComponent(caseId)}/status`,
        method: 'PATCH',
        body: { status: 'closed', ...body },
      }),
      invalidatesTags: (_result, _error, { caseId }) => [
        ...invalidateCase(caseId),
        { type: 'History' as const, id: caseId },
        { type: 'FoundItem' as const, id: `CASE-${caseId}` },
        { type: 'FoundItem' as const, id: 'LIST' },
      ],
    }),
  }),
});

export const {
  useGetAgentCasesQuery,
  useGetAgentCaseQuery,
  useGetAgentsQuery,
  useClaimCaseMutation,
  useAssignCaseMutation,
  useGetCaseHistoryQuery,
  useGetSupportMessagesQuery,
  useSendAgentReplyMutation,
  useGetInternalNotesQuery,
  useCreateInternalNoteMutation,
  useGetCaseMatchesQuery,
  useReserveItemMutation,
  useCancelReservationMutation,
  useHandoverReservationMutation,
  useCloseCaseMutation,
} = supportCasesApi;
