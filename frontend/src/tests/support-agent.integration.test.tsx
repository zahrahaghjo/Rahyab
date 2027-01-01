import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import { agentCaseFixtures } from '../features/cases/agentFixtures';
import { agentFoundItemFixtures } from '../features/lost-items/agentFixtures';
import { appRoutes } from '../routes/AppRoutes';

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const agentB: AuthUser = {
  id: 'agent-b-id',
  username: 'agent-b',
  role: 'agent',
};

const passenger: AuthUser = {
  id: 'passenger-id',
  username: 'passenger-a',
  role: 'passenger',
};

const admin: AuthUser = {
  id: 'admin-id',
  username: 'admin-a',
  role: 'admin',
};

interface PublicMessageItem {
  id: string;
  role: string;
  content: string;
  stream_status: string;
  created_at: string;
  client_message_id: string | null;
  can_retry: boolean;
}

interface NoteItem {
  id: string;
  role: string;
  content: string;
  created_at: string;
  client_message_id: string | null;
  author_username: string | null;
}

interface ReservationItem {
  id: string;
  found_item_id: string;
  found_report_id: string | null;
  case_id: string;
  case_revision: number;
  agent_id: string;
  status: 'active' | 'cancelled' | 'delivered';
  reason: string;
  cancelled_reason: string | null;
  reserved_at: string;
  cancelled_at: string | null;
  delivered_at: string | null;
}

interface SummaryItem {
  id: string;
  case_id: string;
  item_specifications: string;
  missing_information: string;
  suggested_question: string;
  version: number;
  status: 'draft' | 'approved' | 'rejected' | 'stale';
  source_message_count: number;
  is_stale: boolean;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function readJsonBody(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  if (typeof init?.body === 'string') {
    return JSON.parse(init.body) as Record<string, unknown>;
  }
  if (input instanceof Request) {
    return JSON.parse(await input.clone().text()) as Record<string, unknown>;
  }
  return {};
}

function createSupportServer(initialUser: AuthUser = agent) {
  let currentUser = initialUser;
  const cases = agentCaseFixtures.map((fixture, index) => {
    const isMine = fixture.queue === 'assigned';
    return {
      id: fixture.id,
      tracking_code: fixture.tracking_code,
      trip_id: `trip-${index}`,
      title: fixture.title,
      item_type: fixture.item_type,
      description: fixture.description,
      status: fixture.status,
      assigned_operator: isMine
        ? { id: agent.id, username: agent.username }
        : fixture.assigned_operator,
      revision: 0,
      assignment_version: isMine ? 1 : 0,
      created_at: '2026-12-29T08:00:00Z',
      updated_at: fixture.updated_at,
      passenger: {
        id: `passenger-${fixture.id}`,
        username: fixture.passenger_name,
      },
      latest_public_message: fixture.latest_public_message,
      trip: {
        id: `trip-${index}`,
        vehicle: { id: 'vehicle-1', model: 'Volvo', plate_number: 'TEST-11' },
        driver_name: 'Driver A',
        started_at: '2026-12-29T07:00:00Z',
        ended_at: null,
      },
      reservation: null as ReservationItem | null,
    };
  });
  const messages: Record<string, PublicMessageItem[]> = {
    'agent-case-104': [
      {
        id: 'public-104-1',
        role: 'passenger',
        content:
          'کوله‌پشتی مشکی‌ام را نزدیک صندلی ۱۲ جا گذاشتم. یک دفترچه سبز داخل آن است.',
        stream_status: 'completed',
        created_at: '2026-12-29T08:05:00Z',
        client_message_id: null,
        can_retry: false,
      },
      {
        id: 'public-104-2',
        role: 'agent',
        content:
          'ممنون از توضیحتان. گزارش را بررسی می‌کنیم و همین‌جا به شما اطلاع می‌دهیم.',
        stream_status: 'completed',
        created_at: '2026-12-29T08:12:00Z',
        client_message_id: null,
        can_retry: false,
      },
    ],
    'agent-case-101': [
      {
        id: 'public-101-1',
        role: 'passenger',
        content: 'بعد از پیاده‌شدن از خودرو متوجه شدم کوله‌پشتی‌ام نیست.',
        stream_status: 'completed',
        created_at: '2026-12-29T08:42:00Z',
        client_message_id: null,
        can_retry: false,
      },
    ],
  };
  const notes: Record<string, NoteItem[]> = {
    'agent-case-104': [
      {
        id: 'note-104-1',
        role: 'agent',
        content:
          'پیش از پاسخ، گزارش راننده را برای نشانهٔ دفترچهٔ سبز بررسی کنید.',
        created_at: '2026-12-29T08:20:00Z',
        client_message_id: null,
        author_username: 'کارشناس نمایشی',
      },
    ],
  };
  const history: Record<string, Array<Record<string, unknown>>> = {
    'agent-case-104': [
      {
        id: 'history-1',
        reservation_id: null,
        event_type: 'case_claimed',
        actor_id: agent.id,
        actor_username: agent.username,
        from_agent_id: null,
        from_agent_username: null,
        to_agent_id: agent.id,
        to_agent_username: agent.username,
        reason: null,
        created_at: '2026-12-29T08:03:00Z',
      },
    ],
  };
  const foundItems = agentFoundItemFixtures.map((fixture, index) => ({
    id: `found-item-${index + 201}`,
    vehicle_id: 'vehicle-1',
    item_type: fixture.item_type,
    description: fixture.description,
    location: fixture.location,
    private_marker: `نشانه خصوصی ${fixture.report_code}`,
    status: fixture.item_status,
    found_at: fixture.found_at,
    created_at: fixture.found_at,
    reports: [
      {
        id: fixture.id,
        tracking_code: fixture.report_code,
        found_item_id: `found-item-${index + 201}`,
        item_status: fixture.item_status,
        vehicle_id: 'vehicle-1',
        item_type: fixture.item_type,
        description: fixture.description,
        location: fixture.location,
        found_at: fixture.found_at,
        status: 'active',
        merged_into_id: null,
      },
    ],
  }));
  const reportMatches: Record<string, Array<Record<string, unknown>>> = {};
  agentFoundItemFixtures.forEach((fixture) => {
    reportMatches[fixture.id] = fixture.possible_matches.flatMap((match) => {
      const target = cases.find((item) => item.id === match.case_id);
      if (!target) return [];
      return [
        {
          case_id: match.case_id,
          tracking_code: match.tracking_code,
          title: match.case_title,
          item_type: target.item_type,
          status: target.status,
          passenger_username: target.passenger.username,
          score: 80,
          reasons: [{ field: 'description', message: match.reason }],
        },
      ];
    });
  });
  const summaries: Record<string, SummaryItem | undefined> = {};
  const requests: Array<{
    path: string;
    method: string;
    body: Record<string, unknown>;
  }> = [];
  let createdCount = 0;
  let failNextReply = false;
  let failNextSummaryPatch = false;
  let summaryConflict = false;

  const server = {
    requests,
    cases,
    messages,
    notes,
    foundItems,
    summaries,
    beforeSummary: undefined as
      (() => Promise<Response | undefined>) | undefined,
    setFailNextReply(value: boolean) {
      failNextReply = value;
    },
    setFailNextSummaryPatch(value: boolean, conflict = false) {
      failNextSummaryPatch = value;
      summaryConflict = conflict;
    },
    setCurrentUser(user: AuthUser) {
      currentUser = user;
    },
    fetchMock: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const path = url.pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      const body = method === 'GET' ? {} : await readJsonBody(input, init);
      requests.push({ path, method, body });

      if (path === '/api/v1/auth/me' && method === 'GET') {
        if (currentUser.role === 'passenger') return jsonResponse(currentUser);
        return jsonResponse(currentUser);
      }
      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          {
            id: '11111111-2222-3333-4444-555555555555',
            model: 'Volvo',
            plate_number: 'TEST-1',
          },
          {
            id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
            model: 'Sedan',
            plate_number: 'TEST-2',
          },
        ]);
      }
      if (path === '/api/v1/trips' && method === 'GET') {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
      }
      if (path === '/api/v1/cases' && method === 'GET') {
        if (currentUser.role !== 'agent') {
          return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
        }
        const queue = url.searchParams.get('queue');
        const q = url.searchParams.get('q')?.toLocaleUpperCase() ?? '';
        const itemType = url.searchParams.get('item_type');
        const items = cases
          .filter((item) => {
            if (queue === 'waiting') {
              return (
                item.status === 'waiting_agent' &&
                item.assigned_operator === null
              );
            }
            if (queue === 'mine') {
              return (
                item.assigned_operator?.id === currentUser.id &&
                item.status !== 'closed'
              );
            }
            if (queue === 'closed') return item.status === 'closed';
            return true;
          })
          .filter(
            (item) =>
              !q ||
              item.tracking_code.toLocaleUpperCase().includes(q) ||
              item.passenger.username.toLocaleUpperCase().includes(q),
          )
          .filter((item) => !itemType || item.item_type === itemType)
          .map((item) => {
            const { trip, ...summary } = item;
            void trip;
            return summary;
          });
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 100,
        });
      }
      if (path === '/api/v1/agents' && method === 'GET') {
        return jsonResponse([
          { id: agent.id, username: agent.username },
          { id: agentB.id, username: agentB.username },
        ]);
      }
      const caseMatch = path.match(
        /^\/api\/v1\/cases\/([^/]+)(?:\/(claim|assign|escalate|history|support\/messages|messages|internal-notes|matches|summary(?:\/review)?|status))?$/,
      );
      if (caseMatch) {
        const caseId = decodeURIComponent(caseMatch[1]);
        const action = caseMatch[2] ?? '';
        const found = cases.find((item) => item.id === caseId);
        if (!found) {
          return jsonResponse(
            {
              error: {
                code: 'CASE_NOT_FOUND',
                message: 'Case not found',
                details: null,
              },
            },
            404,
          );
        }
        if (!action && method === 'GET') return jsonResponse(found);
        if (action === 'claim' && method === 'POST') {
          if (found.assigned_operator) {
            return jsonResponse(
              {
                error: {
                  code: 'CASE_ALREADY_ASSIGNED',
                  message: 'Already assigned',
                  details: null,
                },
              },
              409,
            );
          }
          found.assigned_operator = {
            id: currentUser.id,
            username: currentUser.username,
          };
          found.status = 'in_progress';
          found.revision += 1;
          found.assignment_version += 1;
          history[caseId] = [
            ...(history[caseId] ?? []),
            {
              id: `history-${Date.now()}`,
              reservation_id: null,
              event_type: 'case_claimed',
              actor_id: currentUser.id,
              actor_username: currentUser.username,
              from_agent_id: null,
              from_agent_username: null,
              to_agent_id: currentUser.id,
              to_agent_username: currentUser.username,
              reason: null,
              created_at: new Date().toISOString(),
            },
          ];
          return jsonResponse(found);
        }
        if (action === 'assign' && method === 'POST') {
          if (found.assigned_operator?.id !== currentUser.id) {
            return jsonResponse(
              {
                error: {
                  code: 'CASE_NOT_FOUND',
                  message: 'Case not found',
                  details: null,
                },
              },
              404,
            );
          }
          const targetId = String(body.agent_id);
          const target = [agent, agentB].find((item) => item.id === targetId);
          const previous = found.assigned_operator?.username ?? null;
          found.assigned_operator = target
            ? { id: target.id, username: target.username }
            : null;
          found.revision += 1;
          found.assignment_version += 1;
          history[caseId] = [
            ...(history[caseId] ?? []),
            {
              id: `history-${Date.now()}`,
              reservation_id: null,
              event_type: 'case_reassigned',
              actor_id: currentUser.id,
              actor_username: currentUser.username,
              from_agent_id: agent.id,
              from_agent_username: previous,
              to_agent_id: found.assigned_operator?.id ?? null,
              to_agent_username: found.assigned_operator?.username ?? null,
              reason: String(body.reason ?? ''),
              created_at: new Date().toISOString(),
            },
          ];
          return jsonResponse(found);
        }
        if (action === 'history' && method === 'GET') {
          if (found.assigned_operator?.id !== currentUser.id) {
            return jsonResponse(
              {
                error: {
                  code: 'CASE_NOT_FOUND',
                  message: 'Case not found',
                  details: null,
                },
              },
              404,
            );
          }
          const items = [...(history[caseId] ?? [])].reverse();
          return jsonResponse({
            items,
            total: items.length,
            page: 1,
            page_size: 50,
          });
        }
        if (action === 'support/messages' && method === 'GET') {
          const items = [...(messages[caseId] ?? [])].reverse();
          return jsonResponse({
            items,
            total: items.length,
            page: 1,
            page_size: 100,
          });
        }
        if (action === 'messages' && method === 'POST') {
          if (failNextReply) {
            failNextReply = false;
            return jsonResponse(
              {
                error: {
                  code: 'CASE_NOT_ACTIVE',
                  message: 'Temporary failure',
                  details: null,
                },
              },
              500,
            );
          }
          const message: PublicMessageItem = {
            id: `agent-message-${Date.now()}`,
            role: 'agent',
            content: String(body.content ?? ''),
            stream_status: 'completed',
            created_at: new Date().toISOString(),
            client_message_id: String(body.client_message_id ?? ''),
            can_retry: false,
          };
          messages[caseId] = [...(messages[caseId] ?? []), message];
          found.revision += 1;
          found.latest_public_message = message.content;
          return jsonResponse(message, 201);
        }
        if (action === 'internal-notes' && method === 'GET') {
          const items = [...(notes[caseId] ?? [])].reverse();
          return jsonResponse({
            items,
            total: items.length,
            page: 1,
            page_size: 100,
          });
        }
        if (action === 'internal-notes' && method === 'POST') {
          const note: NoteItem = {
            id: `note-${Date.now()}`,
            role: 'agent',
            content: String(body.content ?? ''),
            created_at: new Date().toISOString(),
            client_message_id: String(body.client_message_id ?? ''),
            author_username: currentUser.username,
          };
          notes[caseId] = [...(notes[caseId] ?? []), note];
          found.revision += 1;
          return jsonResponse(note, 201);
        }
        if (action === 'matches' && method === 'GET') {
          if (found.assigned_operator?.id !== currentUser.id) {
            return jsonResponse(
              {
                error: {
                  code: 'CASE_NOT_FOUND',
                  message: 'Case not found',
                  details: null,
                },
              },
              404,
            );
          }
          const items =
            caseId === 'agent-case-104'
              ? [
                  {
                    found_item: foundItems[0],
                    score: 90,
                    reasons: [
                      { field: 'description', message: 'دفترچه سبز مشترک است' },
                    ],
                  },
                ]
              : [];
          return jsonResponse({ case_id: caseId, items, total: items.length });
        }
        if (action === 'summary' && method === 'GET') {
          const summary = summaries[caseId];
          if (!summary) {
            return jsonResponse(
              {
                error: {
                  code: 'SUMMARY_NOT_FOUND',
                  message: 'Summary not found',
                  details: null,
                },
              },
              404,
            );
          }
          return jsonResponse(summary);
        }
        if (action === 'summary' && method === 'POST') {
          const failure = await server.beforeSummary?.();
          if (failure) return failure;
          const previous = summaries[caseId];
          if (previous && !body.regenerate) {
            return jsonResponse(
              {
                error: {
                  code: 'SUMMARY_ALREADY_EXISTS',
                  message: 'Exists',
                  details: null,
                },
              },
              409,
            );
          }
          const created: SummaryItem = {
            id: previous?.id ?? `summary-${caseId}`,
            case_id: caseId,
            item_specifications: 'کوله‌پشتی مشکی با دفترچه سبز',
            missing_information: 'رنگ زیپ نامشخص است',
            suggested_question: 'زیپ کوله چه رنگی بود؟',
            version: (previous?.version ?? 0) + 1,
            status: 'draft',
            source_message_count: 2,
            is_stale: false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            reviewed_at: null,
          };
          summaries[caseId] = created;
          return jsonResponse(created, 201);
        }
        if (action === 'summary' && method === 'PATCH') {
          if (failNextSummaryPatch) {
            failNextSummaryPatch = false;
            if (summaryConflict) {
              const current = summaries[caseId];
              if (current) {
                summaries[caseId] = {
                  ...current,
                  version: current.version + 1,
                  item_specifications: 'نسخه تازه سرور',
                };
              }
              return jsonResponse(
                {
                  error: {
                    code: 'SUMMARY_VERSION_CONFLICT',
                    message: 'Conflict',
                    details: null,
                  },
                },
                409,
              );
            }
          }
          const current = summaries[caseId];
          if (!current) {
            return jsonResponse(
              {
                error: {
                  code: 'SUMMARY_NOT_FOUND',
                  message: 'No',
                  details: null,
                },
              },
              404,
            );
          }
          const updated: SummaryItem = {
            ...current,
            item_specifications: String(
              body.item_specifications ?? current.item_specifications,
            ),
            missing_information: String(
              body.missing_information ?? current.missing_information,
            ),
            suggested_question: String(
              body.suggested_question ?? current.suggested_question,
            ),
            version: current.version + 1,
            updated_at: new Date().toISOString(),
          };
          summaries[caseId] = updated;
          return jsonResponse(updated);
        }
        if (action === 'summary/review' && method === 'POST') {
          const current = summaries[caseId];
          if (!current) {
            return jsonResponse(
              {
                error: {
                  code: 'SUMMARY_NOT_FOUND',
                  message: 'No',
                  details: null,
                },
              },
              404,
            );
          }
          const updated: SummaryItem = {
            ...current,
            status: body.decision === 'approved' ? 'approved' : 'rejected',
            version: current.version + 1,
            updated_at: new Date().toISOString(),
            reviewed_at: new Date().toISOString(),
          };
          summaries[caseId] = updated;
          return jsonResponse(updated);
        }
        if (action === 'status' && method === 'PATCH') {
          const reservation = found.reservation;
          if (reservation?.status === 'active') {
            reservation.status = 'cancelled';
            reservation.cancelled_reason = String(body.reason ?? '');
            reservation.cancelled_at = new Date().toISOString();
            const item = foundItems.find(
              (entry) => entry.id === reservation.found_item_id,
            );
            if (item) item.status = 'free';
          }
          found.status = 'closed';
          found.revision += 1;
          return jsonResponse({
            case_id: caseId,
            status: 'closed',
            revision: found.revision,
          });
        }
      }

      const reservationMatch = path.match(
        /^\/api\/v1\/reservations\/([^/]+)\/(cancel|handover)$/,
      );
      if (reservationMatch && method === 'POST') {
        const reservationId = decodeURIComponent(reservationMatch[1]);
        const action = reservationMatch[2];
        let reservation: ReservationItem | null = null;
        let owner: (typeof cases)[number] | null = null;
        for (const item of cases) {
          if (item.reservation?.id === reservationId) {
            reservation = item.reservation;
            owner = item;
            break;
          }
        }
        if (!reservation || !owner) {
          return jsonResponse(
            {
              error: {
                code: 'RESERVATION_NOT_FOUND',
                message: 'No',
                details: null,
              },
            },
            404,
          );
        }
        const foundItem = foundItems.find(
          (entry) => entry.id === reservation!.found_item_id,
        );
        if (action === 'cancel') {
          reservation.status = 'cancelled';
          reservation.cancelled_reason = String(body.reason ?? '');
          reservation.cancelled_at = new Date().toISOString();
          if (foundItem) foundItem.status = 'free';
          owner.revision += 1;
          reservation.case_revision = owner.revision;
          return jsonResponse(reservation);
        }
        reservation.status = 'delivered';
        reservation.delivered_at = new Date().toISOString();
        if (foundItem) foundItem.status = 'delivered';
        owner.status = 'closed';
        owner.revision += 1;
        reservation.case_revision = owner.revision;
        const confirmation: PublicMessageItem = {
          id: `handover-message-${Date.now()}`,
          role: 'agent',
          content: 'وسیلهٔ جامانده برای شما تحویل شد.',
          stream_status: 'completed',
          created_at: new Date().toISOString(),
          client_message_id: null,
          can_retry: false,
        };
        messages[owner.id] = [...(messages[owner.id] ?? []), confirmation];
        return jsonResponse({
          reservation,
          case: {
            case_id: owner.id,
            status: 'closed',
            revision: owner.revision,
          },
        });
      }

      if (path === '/api/v1/reservations' && method === 'POST') {
        const owner = cases.find((item) => item.id === String(body.case_id));
        const foundItem = foundItems.find(
          (item) => item.id === String(body.found_item_id),
        );
        if (!owner || !foundItem || foundItem.status !== 'free') {
          return jsonResponse(
            {
              error: {
                code: 'ITEM_ALREADY_RESERVED',
                message: 'Item is not available',
                details: null,
              },
            },
            409,
          );
        }
        foundItem.status = 'reserved';
        owner.revision += 1;
        owner.reservation = {
          id: `reservation-${Date.now()}`,
          found_item_id: foundItem.id,
          found_report_id: foundItem.reports[0]?.id ?? null,
          case_id: owner.id,
          case_revision: owner.revision,
          agent_id: currentUser.id,
          status: 'active',
          reason: String(body.reason ?? ''),
          cancelled_reason: null,
          reserved_at: new Date().toISOString(),
          cancelled_at: null,
          delivered_at: null,
        };
        return jsonResponse(owner.reservation, 201);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        const q = url.searchParams.get('q')?.toLocaleLowerCase() ?? '';
        const status = url.searchParams.get('status');
        const itemType = url.searchParams.get('item_type');
        const vehicleId = url.searchParams.get('vehicle_id');
        const reports = foundItems
          .flatMap((item) =>
            item.reports.map((report) => ({
              ...report,
              item_status: item.status,
            })),
          )
          .filter((report) => {
            const matchesSearch =
              !q ||
              report.description.toLocaleLowerCase().includes(q) ||
              report.tracking_code.toLocaleLowerCase().includes(q);
            const matchesStatus = !status || report.status === status;
            const matchesType = !itemType || report.item_type === itemType;
            const matchesVehicle =
              !vehicleId || report.vehicle_id === vehicleId;
            return (
              matchesSearch && matchesStatus && matchesType && matchesVehicle
            );
          });
        return jsonResponse({
          items: reports,
          total: reports.length,
          page: 1,
          page_size: 100,
        });
      }
      if (path === '/api/v1/found-items' && method === 'GET') {
        const q = url.searchParams.get('q')?.toLocaleLowerCase() ?? '';
        const status = url.searchParams.get('status');
        const itemType = url.searchParams.get('item_type');
        const items = foundItems.filter((item) => {
          const matchesSearch =
            !q ||
            item.description.toLocaleLowerCase().includes(q) ||
            item.reports.some((report) =>
              report.tracking_code.toLocaleLowerCase().includes(q),
            );
          const matchesStatus = !status || item.status === status;
          const matchesType = !itemType || item.item_type === itemType;
          return matchesSearch && matchesStatus && matchesType;
        });
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 100,
        });
      }
      if (path === '/api/v1/found-items' && method === 'POST') {
        createdCount += 1;
        const reportId = `found-report-created-${createdCount}`;
        const itemId = `found-item-created-${createdCount}`;
        const item = {
          id: itemId,
          vehicle_id: 'vehicle-1',
          item_type: body.item_type as 'bag',
          description: String(body.description ?? ''),
          location: String(body.location ?? ''),
          private_marker: String(body.private_marker ?? ''),
          status: 'free' as const,
          found_at: String(body.found_at ?? ''),
          created_at: new Date().toISOString(),
          reports: [
            {
              id: reportId,
              tracking_code: `F-90000${createdCount}`,
              found_item_id: itemId,
              item_status: 'free' as const,
              vehicle_id: 'vehicle-1',
              item_type: body.item_type as 'bag',
              description: String(body.description ?? ''),
              location: String(body.location ?? ''),
              found_at: String(body.found_at ?? ''),
              status: 'active' as const,
              merged_into_id: null,
            },
          ],
        };
        foundItems.push(item);
        reportMatches[reportId] = [];
        return jsonResponse(
          { found_item_id: itemId, found_report: item.reports[0] },
          201,
        );
      }
      const reportMatch = path.match(
        /^\/api\/v1\/found-reports\/([^/]+)\/(matches|duplicates)$/,
      );
      if (reportMatch && method === 'GET') {
        const reportId = decodeURIComponent(reportMatch[1]);
        if (reportMatch[2] === 'matches') {
          const items = reportMatches[reportId] ?? [];
          return jsonResponse({
            report_id: reportId,
            items,
            total: items.length,
          });
        }
        return jsonResponse({
          source_report: {},
          candidates: [],
        });
      }
      if (path.startsWith('/api/v1/found-items/') && method === 'PATCH') {
        return jsonResponse(foundItems[0]);
      }
      if (path.startsWith('/api/v1/found-reports/') && method === 'PATCH') {
        return jsonResponse(foundItems[0].reports[0]);
      }
      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    }),
  };
  return server;
}

function renderApp(
  initialPath: string,
  options?: {
    user?: AuthUser;
    server?: ReturnType<typeof createSupportServer>;
  },
) {
  const server = options?.server ?? createSupportServer(options?.user ?? agent);
  vi.stubGlobal('fetch', server.fetchMock);
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [initialPath],
  });
  render(
    <Provider store={createAppStore()}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </Provider>,
  );
  return { router, server };
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('support agent panel integration', () => {
  it('loads live case queues and opens real case routes', async () => {
    const { router } = renderApp('/agent', { user: agent });

    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
    expect(
      screen.getByRole('navigation', { name: 'ناوبری کارشناس' }),
    ).not.toBeNull();
    expect(
      await screen.findByRole('list', { name: 'در انتظار کارشناس list' }),
    ).not.toBeNull();
    expect(
      await screen.findByRole('link', { name: 'باز کردن پرونده RY-842615' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('list', { name: 'پرونده‌های ارجاع‌شده به من list' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('list', { name: 'پرونده‌های بسته‌شده list' }),
    ).not.toBeNull();
    await waitFor(() => expect(router.state.location.pathname).toBe('/agent'));
  });

  it('filters every queue by tracking code and item type through API parameters', async () => {
    renderApp('/agent', { user: agent });

    const search = await screen.findByRole('searchbox', {
      name: 'جست‌وجو بر اساس کد پیگیری',
    });
    fireEvent.change(search, { target: { value: 'ry-482913' } });

    expect(
      await screen.findByRole('link', { name: 'باز کردن پرونده RY-482913' }),
    ).not.toBeNull();
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'باز کردن پرونده RY-842615' }),
      ).toBeNull(),
    );

    fireEvent.change(search, { target: { value: '' } });
    const itemTypeFilter = screen.getByRole('combobox', {
      name: 'فیلتر بر اساس نوع وسیله',
    });
    fireEvent.change(itemTypeFilter, { target: { value: 'electronics' } });

    expect(
      await screen.findByRole('link', { name: 'باز کردن پرونده RY-693180' }),
    ).not.toBeNull();
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'باز کردن پرونده RY-842615' }),
      ).toBeNull(),
    );
    expect(await screen.findAllByText('پرونده‌ای پیدا نشد')).toHaveLength(2);
  });

  it('claims a waiting case and reports claim success through the API', async () => {
    const { server } = renderApp('/agent', { user: agent });

    const claimButton = await screen.findByRole('button', {
      name: 'ارجاع پرونده RY-842615 به من',
    });
    fireEvent.click(claimButton);

    await waitFor(() => {
      const request = server.requests.find(
        (item) =>
          item.path === '/api/v1/cases/agent-case-101/claim' &&
          item.method === 'POST',
      );
      expect(request).toBeTruthy();
      expect(request?.body.idempotency_key).toBeTruthy();
    });
    await waitFor(() =>
      expect(server.cases[0].assigned_operator?.username).toBe('agent-a'),
    );
  });

  it('keeps public replies and internal notes separate and preserves a failed draft', async () => {
    const { server } = renderApp('/agent/cases/agent-case-104', {
      user: agent,
    });

    const publicMessages = await screen.findByRole('list', {
      name: 'پیام‌های قابل مشاهده برای مسافر',
    });
    const internalNotes = await screen.findByRole('list', {
      name: 'یادداشت‌های داخلی',
    });
    const replyText = 'I will check the latest driver report.';
    const noteText = 'Internal check: compare the notebook description.';

    const replyBox = screen.getByRole('textbox', {
      name: 'پاسخ عمومی به مسافر',
    });
    fireEvent.change(replyBox, { target: { value: replyText } });
    server.setFailNextReply(true);
    fireEvent.click(screen.getByRole('button', { name: /ارسال پاسخ/ }));

    expect(
      await screen.findByText('این پرونده دیگر قابل تغییر نیست.'),
    ).not.toBeNull();
    expect((replyBox as HTMLTextAreaElement).value).toBe(replyText);
    expect(within(publicMessages).queryByText(replyText)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /ارسال پاسخ/ }));
    expect(await within(publicMessages).findByText(replyText)).not.toBeNull();
    expect(within(internalNotes).queryByText(replyText)).toBeNull();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'افزودن یادداشت محرمانه' }),
      { target: { value: noteText } },
    );
    fireEvent.click(screen.getByRole('button', { name: /ثبت یادداشت/ }));

    expect(await within(internalNotes).findByText(noteText)).not.toBeNull();
    expect(within(publicMessages).queryByText(noteText)).toBeNull();
    expect(
      within(publicMessages).queryByText(/پیش از پاسخ، گزارش راننده/),
    ).toBeNull();
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/cases/agent-case-104/messages' &&
          item.method === 'POST' &&
          typeof item.body.client_message_id === 'string',
      ),
    ).toBe(true);
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/cases/agent-case-104/internal-notes' &&
          item.method === 'POST',
      ),
    ).toBe(true);
  });

  it('shows empty conversation and note states for a case with no entries', async () => {
    renderApp('/agent/cases/agent-case-105', { user: agent });

    expect(await screen.findByText('هنوز پیامی ثبت نشده است.')).not.toBeNull();
    expect(screen.getByText('هنوز یادداشت داخلی ثبت نشده است.')).not.toBeNull();
  });

  it('disables replies for a waiting case and keeps a local draft', async () => {
    renderApp('/agent/cases/agent-case-101', { user: agent });

    expect(
      await screen.findByRole('button', { name: /ارجاع به من/ }),
    ).not.toBeNull();
    const replyBox = screen.getByRole('textbox', {
      name: 'پاسخ عمومی به مسافر',
    });
    expect((replyBox as HTMLTextAreaElement).disabled).toBe(true);
    expect(
      screen.getByText(/فقط کارشناس مسئول می‌تواند پاسخ دهد/),
    ).not.toBeNull();
  });

  it('reassigns a case, records history, and disables old-agent writing', async () => {
    const { server } = renderApp('/agent/cases/agent-case-104', {
      user: agent,
    });

    const select = await screen.findByRole('combobox', {
      name: 'کارشناس مقصد',
    });
    fireEvent.change(select, { target: { value: agentB.id } });
    fireEvent.change(screen.getByRole('textbox', { name: 'دلیل ارجاع مجدد' }), {
      target: { value: 'Shift handoff' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ارجاع پرونده' }));

    expect(await screen.findByText('کارشناس مسئول تغییر کرد.')).not.toBeNull();
    const replyBox = screen.getByRole('textbox', {
      name: 'پاسخ عمومی به مسافر',
    });
    await waitFor(() =>
      expect((replyBox as HTMLTextAreaElement).disabled).toBe(true),
    );
    expect(
      server.cases.find((item) => item.id === 'agent-case-104')
        ?.assigned_operator?.username,
    ).toBe('agent-b');
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/cases/agent-case-104/assign' &&
          item.method === 'POST' &&
          item.body.reason === 'Shift handoff',
      ),
    ).toBe(true);
  });

  it('keeps replies usable during generation and retries a timeout', async () => {
    const { server } = renderApp('/agent/cases/agent-case-104', {
      user: agent,
    });
    let release!: (response: Response) => void;
    server.beforeSummary = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const create = await screen.findByRole('button', { name: 'ساخت خلاصه' });
    fireEvent.click(create);
    await waitFor(() => expect(release).toBeDefined());
    expect((create as HTMLButtonElement).disabled).toBe(true);
    const reply = document.querySelector<HTMLTextAreaElement>('#agent-reply')!;
    expect(reply.disabled).toBe(false);
    fireEvent.change(reply, { target: { value: 'پیگیری می‌کنم' } });
    release(
      jsonResponse({ error: { code: 'AI_TIMEOUT', message: 'timeout' } }, 503),
    );
    expect(await screen.findByText('تولید خلاصه زمان زیادی برد.')).toBeTruthy();
    server.beforeSummary = undefined;
    fireEvent.click(await screen.findByRole('button', { name: 'ساخت خلاصه' }));
    await screen.findByText('خلاصه پیش‌نویس ساخته شد.');
    expect(reply.value).toBe('پیگیری می‌کنم');
    const summary = server.summaries['agent-case-104']!;
    summary.status = 'approved';
    summary.is_stale = true;
    await screen.findByText('قدیمی', {}, { timeout: 3500 });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت نسخه تازه' }));
    await screen.findByText('نسخه تازه خلاصه ساخته شد.');
  });

  it('creates, edits, and approves a support summary while preserving a conflict draft', async () => {
    const { server } = renderApp('/agent/cases/agent-case-104', {
      user: agent,
    });

    fireEvent.click(await screen.findByRole('button', { name: 'ساخت خلاصه' }));
    const spec = await screen.findByRole('textbox', {
      name: 'مشخصات وسیله در خلاصه',
    });
    await waitFor(() =>
      expect((spec as HTMLTextAreaElement).value).toContain('کوله‌پشتی'),
    );

    expect(screen.getByDisplayValue('رنگ زیپ نامشخص است')).not.toBeNull();
    expect(screen.getByDisplayValue('زیپ کوله چه رنگی بود؟')).not.toBeNull();
    fireEvent.change(spec, { target: { value: 'کوله مشکی با زیپ نقره‌ای' } });
    fireEvent.click(screen.getByRole('button', { name: /ذخیره خلاصه/ }));
    expect(await screen.findByText('خلاصه ذخیره شد.')).not.toBeNull();
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/cases/agent-case-104/summary' &&
          item.method === 'PATCH' &&
          item.body.expected_version === 1,
      ),
    ).toBe(true);

    fireEvent.change(spec, { target: { value: 'متن ذخیره‌نشده من' } });
    server.setFailNextSummaryPatch(true, true);
    fireEvent.click(screen.getByRole('button', { name: /ذخیره خلاصه/ }));
    expect(await screen.findByText(/خلاصه تغییر کرده است/)).not.toBeNull();
    expect((spec as HTMLTextAreaElement).value).toBe('متن ذخیره‌نشده من');

    fireEvent.click(screen.getByRole('button', { name: /ذخیره خلاصه/ }));
    expect(await screen.findByText('خلاصه ذخیره شد.')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'تأیید خلاصه' }));
    expect(await screen.findByText('خلاصه تأیید شد.')).not.toBeNull();
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/cases/agent-case-104/summary/review' &&
          item.method === 'POST' &&
          item.body.decision === 'approved',
      ),
    ).toBe(true);
  });

  it('reserves, cancels, reserves again, and hands over an item', async () => {
    const { server } = renderApp('/agent/cases/agent-case-104', {
      user: agent,
    });

    const itemSelect = await screen.findByRole('combobox', {
      name: 'انتخاب گزارشِ دارای مورد مشابه',
    });
    fireEvent.change(itemSelect, { target: { value: 'found-item-201' } });
    fireEvent.change(screen.getByRole('textbox', { name: /دلیل رزرو/ }), {
      target: { value: 'رنگ و نشانه‌های دفترچه با پرونده مطابقت دارد.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /رزرو وسیله/ }));
    expect(await screen.findByText('رزرو فعال ثبت شد.')).not.toBeNull();
    expect(await screen.findByText('رزرو فعال')).not.toBeNull();
    expect((await screen.findAllByText('FI-284193')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByRole('textbox', { name: /دلیل لغو رزرو/ }), {
      target: { value: 'گزارش با وسیله مسافر مطابقت نداشت.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'لغو رزرو' }));
    expect(
      await screen.findByText('رزرو لغو شد و وسیله آزاد شد.'),
    ).not.toBeNull();
    expect(await screen.findByText('رزرو لغوشده')).not.toBeNull();

    await waitFor(() =>
      expect(
        screen.getByRole('combobox', {
          name: 'انتخاب گزارشِ دارای مورد مشابه',
        }),
      ).not.toBeNull(),
    );
    fireEvent.change(
      screen.getByRole('combobox', {
        name: 'انتخاب گزارشِ دارای مورد مشابه',
      }),
      { target: { value: 'found-item-201' } },
    );
    fireEvent.change(screen.getByRole('textbox', { name: /دلیل رزرو/ }), {
      target: { value: 'گزارش دیگری پس از بررسی دوباره تأیید شد.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /رزرو وسیله/ }));
    const handoverButton = await screen.findByRole('button', {
      name: /ثبت تحویل/,
    });
    fireEvent.click(handoverButton);

    expect(
      await screen.findByText('تحویل ثبت شد و پرونده بسته شد.'),
    ).not.toBeNull();
    expect(
      server.requests.some(
        (item) =>
          item.path === '/api/v1/reservations' &&
          item.method === 'POST' &&
          item.body.case_id === 'agent-case-104',
      ),
    ).toBe(true);
  });

  it('searches and filters found-item reports and creates a real report', async () => {
    renderApp('/agent/found-items', { user: agent });

    expect(await screen.findByTestId('agent-found-items-page')).not.toBeNull();
    const search = screen.getByRole('textbox', {
      name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
    });
    fireEvent.change(search, { target: { value: 'FI-915638' } });

    expect(
      (await screen.findAllByText(/هندزفری سفید داخل محفظه شارژ/)).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(screen.queryByText(/پوشه آبی با چند برگه/)).toBeNull(),
    );

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'merged' } },
    );
    expect(await screen.findByText('گزارشی پیدا نشد')).not.toBeNull();
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'all' } },
    );
    expect(await screen.findByText(/پوشه آبی با چند برگه/)).not.toBeNull();
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'electronics' } },
    );
    expect(
      (await screen.findAllByText(/هندزفری سفید داخل محفظه شارژ/)).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(screen.queryByText(/پوشه آبی با چند برگه/)).toBeNull(),
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'all' } },
    );
    expect(await screen.findByText(/پوشه آبی با چند برگه/)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /ثبت شیء پیداشده/ }));
    fireEvent.change(
      screen.getByRole('combobox', { name: 'وسیله نقلیه' }),
      { target: { value: '11111111-2222-3333-4444-555555555555' } },
    );
    fireEvent.change(screen.getByRole('textbox', { name: /محل پیدا شدن/ }), {
      target: { value: 'کنار صندلی جلو' },
    });
    fireEvent.change(
      screen.getByRole('textbox', { name: /شرح وسیله و نشانه‌های قابل‌تشخیص/ }),
      { target: { value: 'کیف پارچه‌ای سبز با یک نشان زرد' } },
    );
    fireEvent.change(screen.getByRole('textbox', { name: /نشانه خصوصی/ }), {
      target: { value: 'نشانه پنهان زیر آستر' },
    });
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(await screen.findByText('گزارش شیء پیداشده ثبت شد.')).not.toBeNull();
    expect(
      (await screen.findAllByText('کیف پارچه‌ای سبز با یک نشان زرد')).length,
    ).toBeGreaterThan(0);
  });

  it('shows explanation for possible case matches on found reports', async () => {
    renderApp('/agent/found-items', { user: agent });

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'نمایش جزئیات گزارش FI-284193',
      }),
    );
    expect(
      (await screen.findAllByText('پرونده‌های مشابه')).length,
    ).toBeGreaterThan(0);
    fireEvent.click(
      await screen.findByRole('button', { name: 'نمایش جزئیات نتیجه ۱' }),
    );
    expect(
      await screen.findByText(/رنگ کوله‌پشتی و وجود دفترچه سبز/),
    ).not.toBeNull();
  });

  it('shows the no-match state when a case has no free matching item', async () => {
    renderApp('/agent/cases/agent-case-105', { user: agent });

    expect(
      await screen.findByText(
        'برای این پرونده، مورد مشابه آزاد تأییدشده‌ای وجود ندارد.',
      ),
    ).not.toBeNull();
  });

  it('orders sections for mobile and keeps desktop columns scrollable', async () => {
    renderApp('/agent/cases/agent-case-104', { user: agent });

    const summary = await screen.findByTestId('case-summary-section');
    const conversation = screen.getByTestId('public-conversation-column');
    const booking = screen.getByTestId('booking-handover-section');
    const notes = screen.getByTestId('internal-notes-section');
    const sidebar = screen.getByTestId('case-sidebar');
    const messageList = screen.getByTestId('public-message-list');

    expect(summary.className).toContain('order-1');
    expect(conversation.className).toContain('order-2');
    expect(booking.className).toContain('order-3');
    expect(notes.className).toContain('order-4');
    expect(conversation.className).toContain('xl:h-full');
    expect(sidebar.className).toContain('xl:overflow-y-auto');
    expect(messageList.className).toContain('overflow-y-auto');
    expect(
      screen.getByRole('textbox', { name: 'پاسخ عمومی به مسافر' }).parentElement
        ?.parentElement?.className,
    ).toContain('shrink-0');
    expect(screen.getByText('شناسه پرونده:')).not.toBeNull();
    expect(screen.getByText('agent-case-104')).not.toBeNull();
    expect(screen.getByText('مسافر:')).not.toBeNull();
  });

  it('lets agents collapse internal notes without hiding public messages', async () => {
    renderApp('/agent/cases/agent-case-104', { user: agent });

    const notesSection = await screen.findByTestId('internal-notes-section');
    const details = notesSection.querySelector('details');
    const summary = notesSection.querySelector('summary');
    await waitFor(() => expect(details?.open).toBe(true));
    expect(summary).not.toBeNull();

    fireEvent.click(summary!);
    expect(details?.open).toBe(false);
    expect(
      screen.getByText(
        'کوله‌پشتی مشکی‌ام را نزدیک صندلی ۱۲ جا گذاشتم. یک دفترچه سبز داخل آن است.',
      ),
    ).not.toBeNull();
  });

  it.each([passenger, admin])(
    'does not allow the $role role into the agent panel',
    async (user) => {
      renderApp('/agent', { user });

      await waitFor(() =>
        expect(screen.queryByTestId('agent-dashboard')).toBeNull(),
      );
      expect(await screen.findByText('دسترسی غیرمجاز')).not.toBeNull();
    },
  );

  it('redirects an authenticated agent opening login to the dashboard', async () => {
    const { router } = renderApp('/login', { user: agent });

    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
    expect(router.state.location.pathname).toBe('/agent');
  });

  it('shows an agent-only support link in the passenger shell', async () => {
    const { router } = renderApp('/trips', { user: agent });

    fireEvent.click(await screen.findByRole('link', { name: 'پنل پشتیبانی' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/agent'));
    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
  });

  it('keeps passenger routes available for a passenger', async () => {
    const { router } = renderApp('/trips', { user: passenger });

    await waitFor(() => expect(router.state.location.pathname).toBe('/trips'));
    expect(screen.queryByTestId('agent-dashboard')).toBeNull();
    expect(screen.queryByRole('link', { name: 'پنل پشتیبانی' })).toBeNull();

    const casesLink =
      document.querySelector<HTMLAnchorElement>('a[href="/cases"]');
    expect(casesLink).not.toBeNull();
    fireEvent.click(casesLink!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/cases'));
  });
});
