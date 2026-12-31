import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type { CaseDetail, CaseSummary } from '../features/cases';
import type { Trip } from '../features/trips';
import { appRoutes } from '../routes/AppRoutes';

const passenger: AuthUser = {
  id: 'passenger-id',
  username: 'passenger-a',
  role: 'passenger',
};

const trip: Trip = {
  id: 'trip-1',
  vehicle: {
    id: 'vehicle-1',
    model: 'Volvo 7900',
    plate_number: 'TEST-11',
  },
  driver_name: 'Driver A',
  started_at: '2026-01-01T10:00:00Z',
  ended_at: null,
};

const caseSummary: CaseSummary = {
  id: 'case-1',
  tracking_code: 'RY-123456',
  trip_id: trip.id,
  title: 'کوله پشتی و کیف',
  item_type: 'bag',
  description: 'Lost black backpack',
  status: 'in_progress',
  assigned_operator: { id: 'agent-id', username: 'agent-a' },
  revision: 0,
  created_at: '2026-01-01T10:05:00Z',
  updated_at: '2026-01-01T10:10:00Z',
};

const caseDetail: CaseDetail = {
  ...caseSummary,
  trip,
};

const newestFirstMessages = [
  {
    id: 'message-2',
    role: 'assistant',
    content: 'Later assistant response',
    stream_status: 'completed',
    created_at: '2026-01-01T10:06:00Z',
    client_message_id: null,
    can_retry: false,
  },
  {
    id: 'message-1',
    role: 'passenger',
    content: 'Earlier passenger message',
    stream_status: 'completed',
    created_at: '2026-01-01T10:05:00Z',
    client_message_id: 'initial-key',
    can_retry: false,
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function readJsonBody(input: RequestInfo | URL, init?: RequestInit) {
  if (typeof init?.body === 'string') {
    return JSON.parse(init.body) as Record<string, unknown>;
  }
  if (input instanceof Request) {
    return JSON.parse(await input.clone().text()) as Record<string, unknown>;
  }
  return {};
}

function createServer(options?: {
  trips?: Trip[];
  cases?: CaseSummary[];
  caseStatus?: CaseSummary['status'];
  failFirstCreate?: boolean;
}) {
  const trips = options?.trips ?? [trip];
  const cases = options?.cases ?? [caseSummary];
  const createBodies: Record<string, unknown>[] = [];
  const escalateBodies: Record<string, unknown>[] = [];
  let caseStatus = options?.caseStatus ?? caseDetail.status;
  let failFirstCreate = options?.failFirstCreate ?? false;
  let createdCase: CaseSummary | null = null;

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(passenger);
      }

      if (path === '/api/v1/trips' && method === 'GET') {
        return jsonResponse({
          items: trips,
          total: trips.length,
          page: 1,
          page_size: 100,
        });
      }

      if (path === `/api/v1/trips/${trip.id}` && method === 'GET') {
        return jsonResponse(trips[0]);
      }

      if (path === '/api/v1/cases' && method === 'GET') {
        const list = createdCase ? [createdCase, ...cases] : cases;
        return jsonResponse({
          items: list,
          total: list.length,
          page: 1,
          page_size: 100,
        });
      }

      if (path === '/api/v1/cases' && method === 'POST') {
        const body = await readJsonBody(input, init);
        createBodies.push(body);
        if (failFirstCreate) {
          failFirstCreate = false;
          return jsonResponse(
            {
              error: {
                code: 'INTERNAL_SERVER_ERROR',
                message: 'Temporary failure',
                details: null,
              },
            },
            500,
          );
        }
        createdCase = {
          ...caseSummary,
          id: 'case-new',
          tracking_code: 'RY-654321',
          trip_id: String(body.trip_id),
          item_type: body.item_type as CaseSummary['item_type'],
          description: String(body.description),
          status: 'ai_handling',
          assigned_operator: null,
        };
        return jsonResponse(createdCase, 201);
      }

      if (path === '/api/v1/cases/case-new' && method === 'GET') {
        return jsonResponse({
          ...caseSummary,
          id: 'case-new',
          tracking_code: 'RY-654321',
          trip_id: trip.id,
          item_type: createdCase?.item_type ?? 'bag',
          description: createdCase?.description ?? 'Lost bag for test',
          status: 'ai_handling',
          assigned_operator: null,
          trip,
        });
      }

      if (path === '/api/v1/cases/case-1' && method === 'GET') {
        return jsonResponse({ ...caseDetail, status: caseStatus });
      }

      if (path === '/api/v1/cases/case-1/escalate' && method === 'POST') {
        const body = await readJsonBody(input, init);
        escalateBodies.push(body);
        caseStatus = 'waiting_agent';
        return jsonResponse({ ...caseSummary, status: caseStatus });
      }

      if (path.endsWith('/messages') && method === 'GET') {
        if (path === '/api/v1/cases/case-new/messages') {
          return jsonResponse({
            items: [
              {
                id: 'message-new',
                role: 'passenger',
                content: createdCase?.description ?? 'Lost bag for test',
                stream_status: 'completed',
                created_at: '2026-01-01T10:00:00Z',
                client_message_id: String(
                  createBodies[createBodies.length - 1]?.client_message_id,
                ),
                can_retry: false,
              },
            ],
            total: 1,
            page: 1,
            page_size: 100,
          });
        }
        return jsonResponse({
          items: newestFirstMessages,
          total: newestFirstMessages.length,
          page: 1,
          page_size: 100,
        });
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return { fetchMock, createBodies, escalateBodies };
}

function renderApp(
  initialEntries: string[],
  server: ReturnType<typeof createServer>,
) {
  vi.stubGlobal('fetch', server.fetchMock);
  const store = createAppStore();
  const router = createMemoryRouter(appRoutes, { initialEntries });
  render(
    <Provider store={store}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </Provider>,
  );
  return { router, store };
}

describe('Trips and Cases integration', () => {
  it('loads real trips from the API', async () => {
    const server = createServer();
    renderApp(['/trips'], server);

    expect(await screen.findByText('Volvo 7900')).not.toBeNull();
    expect(screen.getByText('TEST-11')).not.toBeNull();
    expect(screen.getByText('Driver A')).not.toBeNull();
    expect(screen.queryByText('اسکانیا مارال')).toBeNull();
  });

  it('loads real cases with operator and tracking code', async () => {
    const server = createServer();
    renderApp(['/cases'], server);

    expect(await screen.findByText('Lost black backpack')).not.toBeNull();
    expect(screen.getByText('کوله پشتی و کیف')).not.toBeNull();
    expect(screen.getByText('RY-123456')).not.toBeNull();
    expect(screen.getByText('اپراتور: agent-a')).not.toBeNull();
    expect(screen.queryByText('RY-482913')).toBeNull();
  });

  it('creates a case, reuses the idempotency key after failure, and opens detail', async () => {
    const server = createServer({ failFirstCreate: true });
    const { router } = renderApp(['/trips/trip-1/cases/new'], server);

    await screen.findByText('Volvo 7900');
    fireEvent.change(screen.getByLabelText(/توضیحات/), {
      target: { value: 'Lost bag for test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ثبت پرونده' }));

    await waitFor(() =>
      expect(
        screen.getByText(
          'ثبت پرونده روی سرور انجام نشد. لطفاً دوباره تلاش کنید.',
        ),
      ).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'ثبت پرونده' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/cases/case-new'),
    );
    expect(
      await screen.findByRole('heading', { name: 'جزئیات پرونده' }),
    ).not.toBeNull();
    expect(server.createBodies).toHaveLength(2);
    expect(server.createBodies[0].client_message_id).toBeTruthy();
    expect(server.createBodies[1].client_message_id).toBe(
      server.createBodies[0].client_message_id,
    );
  });

  it('loads case detail and displays messages oldest-first', async () => {
    const server = createServer();
    renderApp(['/cases/case-1'], server);

    await screen.findByText('Earlier passenger message');
    expect(
      screen.getByText((_, element) =>
        Boolean(
          element?.classList.contains('text-generate') &&
          element.textContent === 'Later assistant response',
        ),
      ),
    ).not.toBeNull();
    expect(screen.getByText('RY-123456')).not.toBeNull();
    expect(screen.getByText('در حال پیگیری')).not.toBeNull();
    expect(screen.getByText('agent-a')).not.toBeNull();

    const log = screen.getByLabelText('پیام‌های پرونده');
    const text = log.textContent ?? '';
    expect(text.indexOf('Earlier passenger message')).toBeLessThan(
      text.indexOf('Later assistant response'),
    );
  });

  it('escalates an AI-handled case to a support agent', async () => {
    const server = createServer({ caseStatus: 'ai_handling' });
    renderApp(['/cases/case-1'], server);

    const escalateButton = await screen.findByRole('button', {
      name: /ارجاع به کارشناس پشتیبانی/,
    });
    fireEvent.click(escalateButton);

    expect(
      await screen.findByText('پرونده به کارشناس پشتیبانی ارجاع شد.'),
    ).not.toBeNull();
    expect(server.escalateBodies).toHaveLength(1);
    expect(server.escalateBodies[0].idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('در انتظار پشتیبانی')).not.toBeNull();
    expect(
      screen.queryByRole('button', { name: /ارجاع به کارشناس پشتیبانی/ }),
    ).toBeNull();
  });

  it('does not offer escalation for cases already handled by an agent', async () => {
    const server = createServer();
    renderApp(['/cases/case-1'], server);

    await screen.findByText('در حال پیگیری');
    expect(
      screen.queryByRole('button', { name: /ارجاع به کارشناس پشتیبانی/ }),
    ).toBeNull();
  });
});
