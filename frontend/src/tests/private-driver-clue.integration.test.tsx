import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type { FoundReport } from '../features/lost-items/types';
import { appRoutes } from '../routes/AppRoutes';

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const passenger: AuthUser = {
  id: 'passenger-id',
  username: 'passenger-a',
  role: 'passenger',
};

const clue = 'راز راننده: برچسب قرمز زیر آستر';
const driverReport: FoundReport = {
  id: 'report-1',
  tracking_code: 'F-123456',
  found_item_id: 'found-item-1',
  item_status: 'free',
  vehicle_id: 'vehicle-1',
  item_type: 'bag',
  description: 'کوله‌پشتی مشکی',
  location: 'صندلی عقب',
  found_at: '2026-12-29T08:20:00Z',
  status: 'active',
  merged_into_id: null,
};

function foundItem(privateMarker: unknown) {
  return {
    id: 'found-item-1',
    vehicle_id: 'vehicle-1',
    item_type: 'bag',
    description: 'کوله‌پشتی مشکی',
    location: 'صندلی عقب',
    private_marker: privateMarker,
    status: 'free',
    found_at: '2026-12-29T08:20:00Z',
    created_at: '2026-12-29T08:20:00Z',
    reports: [
      {
        ...driverReport,
      },
    ],
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse() {
  const encoder = new TextEncoder();
  const payload =
    'event: message_start\ndata: {"message_id":"assistant-1"}\n\n' +
    'event: text_delta\ndata: {"text":"پاسخ آزمایشی"}\n\n' +
    'event: message_end\ndata: {"message_id":"assistant-1"}\n\n';
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(payload));
        controller.close();
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );
}

function createServer(options?: {
  user?: AuthUser;
  clueValues?: unknown[];
  onFoundItem?: (attempt: number) => Response;
  passengerCase?: boolean;
}) {
  const currentUser = options?.user ?? agent;
  const clueValues = options?.clueValues ?? [clue];
  let clueCalls = 0;
  const requests: Array<{ method: string; path: string; body?: unknown }> = [];

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      let body: unknown;
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }
      requests.push({ method, path, body });

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(currentUser);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        return jsonResponse({
          items: [driverReport],
          total: 1,
          page: 1,
          page_size: 100,
        });
      }

      if (path === '/api/v1/found-items/found-item-1' && method === 'GET') {
        clueCalls += 1;
        if (options?.onFoundItem) {
          return options.onFoundItem(clueCalls);
        }
        const value =
          clueValues[Math.min(clueCalls - 1, clueValues.length - 1)];
        return jsonResponse(foundItem(value));
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({
          report_id: 'report-1',
          items: [],
          total: 0,
          candidates: [],
        });
      }

      if (options?.passengerCase) {
        if (path === '/api/v1/cases/case-1' && method === 'GET') {
          return jsonResponse({
            id: 'case-1',
            tracking_code: 'RY-123456',
            trip_id: 'trip-1',
            title: 'کیف و کوله‌پشتی',
            item_type: 'bag',
            description: 'کیف مشکی',
            status: 'ai_handling',
            assigned_operator: null,
            revision: 1,
            created_at: '2026-12-29T08:00:00Z',
            updated_at: '2026-12-29T08:00:00Z',
            trip: {
              id: 'trip-1',
              vehicle: {
                id: 'vehicle-1',
                model: 'Volvo',
                plate_number: 'TEST-11',
              },
              driver_name: 'Driver',
              started_at: '2026-12-29T07:00:00Z',
              ended_at: null,
            },
          });
        }
        if (path === '/api/v1/cases/case-1/messages' && method === 'GET') {
          return jsonResponse({
            items: [],
            total: 0,
            page: 1,
            page_size: 100,
          });
        }
        if (path === '/api/v1/cases/case-1/chat/stream' && method === 'POST') {
          return sseResponse();
        }
      }

      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          { id: 'vehicle-1', model: 'Volvo', plate_number: 'TEST-11' },
        ]);
      }

      if (path === '/api/v1/trips' && method === 'GET') {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
      }
      if (path === '/api/v1/cases' && method === 'GET') {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return { fetchMock, requests };
}

function renderApp(
  initialPath: string,
  server: ReturnType<typeof createServer>,
) {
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

describe('Private driver clue', () => {
  it('shows the private clue only in a distinct support section using the backend field', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'نمایش جزئیات گزارش F-123456',
      }),
    );
    const section = await screen.findByRole('region', {
      name: 'اطلاعات محرمانه گزارش',
    });
    expect(await within(section).findByText(clue)).not.toBeNull();
    expect(
      within(section).getByText('نشانه خصوصی راننده (فقط پشتیبانی)'),
    ).not.toBeNull();
    expect(within(section).getByText('محرمانه')).not.toBeNull();
    expect(screen.getAllByText('F-123456').length).toBeGreaterThan(0);
    expect(screen.getAllByText('کوله‌پشتی مشکی').length).toBeGreaterThan(0);
    expect(
      server.requests.some(
        (request) =>
          request.method === 'GET' &&
          request.path === '/api/v1/found-items/found-item-1',
      ),
    ).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it('handles a missing private clue without hiding the report', async () => {
    const server = createServer({ clueValues: [''] });
    renderApp('/agent/found-items', server);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'نمایش جزئیات گزارش F-123456',
      }),
    );
    const section = await screen.findByRole('region', {
      name: 'اطلاعات محرمانه گزارش',
    });
    expect(
      await within(section).findByText(
        'نشانه خصوصی برای این گزارش ثبت نشده است.',
      ),
    ).not.toBeNull();
    expect(screen.getAllByText('F-123456').length).toBeGreaterThan(0);
    expect(screen.getAllByText('کوله‌پشتی مشکی').length).toBeGreaterThan(0);
  });

  it('shows an unavailable state when the clue request fails and supports retry', async () => {
    const server = createServer({
      onFoundItem: (attempt) =>
        attempt === 1
          ? jsonResponse(
              {
                error: {
                  code: 'FORBIDDEN',
                  message: 'Forbidden',
                  details: null,
                },
              },
              403,
            )
          : jsonResponse(foundItem(clue)),
    });
    renderApp('/agent/found-items', server);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'نمایش جزئیات گزارش F-123456',
      }),
    );
    const section = await screen.findByRole('region', {
      name: 'اطلاعات محرمانه گزارش',
    });
    expect(
      await within(section).findByText('نشانه خصوصی در دسترس نیست.'),
    ).not.toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();

    fireEvent.click(
      within(section).getByRole('button', { name: /تلاش دوباره/ }),
    );
    expect(await within(section).findByText(clue)).not.toBeNull();
  });

  it('does not expose the clue or request found items in the passenger interface', async () => {
    const server = createServer({
      user: passenger,
      passengerCase: true,
    });
    renderApp('/cases/case-1', server);

    expect(await screen.findByText('کیف مشکی')).not.toBeNull();
    expect(document.body.textContent).not.toContain(clue);
    expect(
      server.requests.some((request) =>
        request.path.startsWith('/api/v1/found-items'),
      ),
    ).toBe(false);
    expect(
      server.requests.some((request) =>
        JSON.stringify(request.body ?? '').includes(clue),
      ),
    ).toBe(false);
  });

  it('does not include the private clue in passenger chat/AI request payloads', async () => {
    const server = createServer({
      user: passenger,
      passengerCase: true,
    });
    renderApp('/cases/case-1', server);

    const input = await screen.findByLabelText('متن پیام');
    fireEvent.change(input, { target: { value: 'پیام مسافر برای پیگیری' } });
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }));

    await waitFor(() =>
      expect(
        server.requests.some(
          (request) =>
            request.method === 'POST' &&
            request.path === '/api/v1/cases/case-1/chat/stream',
        ),
      ).toBe(true),
    );
    const streamRequest = server.requests.find(
      (request) =>
        request.method === 'POST' &&
        request.path === '/api/v1/cases/case-1/chat/stream',
    );
    expect(
      Object.keys(streamRequest?.body as Record<string, unknown>).sort(),
    ).toEqual(['client_message_id', 'content']);
    expect(JSON.stringify(streamRequest?.body)).not.toContain(clue);
    expect(
      server.requests.some((request) => request.path.includes('found-items')),
    ).toBe(false);
  });

  it('blocks unauthorized users from the support page before any clue request', async () => {
    const server = createServer({ user: passenger });
    renderApp('/agent/found-items', server);

    expect(await screen.findByText('دسترسی غیرمجاز')).not.toBeNull();
    expect(document.body.textContent).not.toContain(clue);
    expect(
      server.requests.some((request) =>
        request.path.includes('/found-items/found-item-1'),
      ),
    ).toBe(false);
  });
});
