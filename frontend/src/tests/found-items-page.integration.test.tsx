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

const admin: AuthUser = {
  id: 'admin-id',
  username: 'admin-a',
  role: 'admin',
};

const reports: FoundReport[] = [
  {
    id: 'report-1',
    tracking_code: 'F-123456',
    found_item_id: 'found-item-1',
    item_status: 'free',
    vehicle_id: 'vehicle-1',
    item_type: 'bag',
    description: 'کوله‌پشتی مشکی با زیپ نقره‌ای',
    location: 'صندلی عقب',
    found_at: '2026-12-29T08:20:00Z',
    status: 'active',
    merged_into_id: null,
  },
  {
    id: 'report-2',
    tracking_code: 'F-654321',
    found_item_id: 'found-item-2',
    item_status: 'reserved',
    vehicle_id: 'vehicle-2',
    item_type: 'documents',
    description: 'پوشه آبی مدارک سفر',
    location: 'زیر صندلی جلو',
    found_at: '2026-12-28T17:35:00Z',
    status: 'merged',
    merged_into_id: 'report-1',
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createServer(options?: {
  user?: AuthUser | null;
  waitForReady?: () => Promise<void>;
  failReports?: boolean;
}) {
  const currentUser = options?.user === undefined ? agent : options.user;
  const requests: string[] = [];

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const parsed = new URL(url);
      const path = parsed.pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      requests.push(`${method} ${path}${parsed.search}`);

      if (path === '/api/v1/auth/me' && method === 'GET') {
        if (!currentUser) {
          return jsonResponse(
            {
              error: {
                code: 'UNAUTHORIZED',
                message: 'Authentication is required',
                details: null,
              },
            },
            401,
          );
        }
        return jsonResponse(currentUser);
      }

      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          { id: 'vehicle-1', model: 'سمند', plate_number: 'TEST-1' },
          { id: 'vehicle-2', model: 'پژو', plate_number: 'TEST-2' },
        ]);
      }

      if (path === '/api/v1/cases' && method === 'GET') {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        if (options?.waitForReady) await options.waitForReady();
        if (options?.failReports) {
          return jsonResponse(
            {
              error: {
                code: 'INTERNAL_SERVER_ERROR',
                message: 'Unexpected error',
                details: null,
              },
            },
            500,
          );
        }
        return jsonResponse({
          items: reports,
          total: reports.length,
          page: 1,
          page_size: 100,
        });
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({
          report_id: 'report-1',
          items: [],
          total: 0,
          source_report: reports[0],
          candidates: [],
        });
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

describe('Lost items management page', () => {
  it('navigates from the agent dashboard to the reports management page', async () => {
    const server = createServer();
    const { router } = renderApp('/agent', server);

    await screen.findByTestId('agent-dashboard');
    fireEvent.click(
      await screen.findByRole('link', { name: /مدیریت اشیای پیداشده/ }),
    );

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/agent/found-items'),
    );
    expect(
      await screen.findByRole('heading', { name: 'مدیریت اشیای پیداشده' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('button', { name: /ثبت شیء پیداشده/ }),
    ).not.toBeNull();
  });

  it('loads driver reports with real backend fields for an agent', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);

    const list = await screen.findByLabelText('گزارش‌های رانندگان');
    expect(within(list).getByText('F-123456')).not.toBeNull();
    expect(
      within(list).getByText('کوله‌پشتی مشکی با زیپ نقره‌ای'),
    ).not.toBeNull();
    expect(within(list).getByText('صندلی عقب')).not.toBeNull();
    expect(within(list).getByText('کیف و کوله‌پشتی')).not.toBeNull();
    expect(within(list).getAllByText('فعال').length).toBe(1);
    expect(within(list).getByText('ادغام‌شده')).not.toBeNull();
    expect(within(list).getByText('رزروشده')).not.toBeNull();
    expect(within(list).getByText('F-654321')).not.toBeNull();
  });

  it('sends search and filter values to the reports endpoint', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);
    await screen.findByLabelText('گزارش‌های رانندگان');

    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
      }),
      { target: { value: 'F-123456' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'active' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'bag' } },
    );

    await waitFor(() =>
      expect(
        server.requests.some((entry) => {
          if (!entry.startsWith('GET /api/v1/found-reports?')) return false;
          const params = new URL(entry.slice(4), 'http://test').searchParams;
          return (
            params.get('q') === 'F-123456' &&
            params.get('status') === 'active' &&
            params.get('item_type') === 'bag'
          );
        }),
      ).toBe(true),
    );
  });

  it('shows a loading state while reports are being fetched', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = createServer({ waitForReady: () => gate });
    renderApp('/agent/found-items', server);

    expect(await screen.findByText('در حال دریافت گزارش‌ها...')).not.toBeNull();
    release();
    expect(await screen.findByText('F-123456')).not.toBeNull();
  });

  it('shows an empty state when no reports match', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        const path = new URL(url).pathname;
        if (path === '/api/v1/auth/me') return jsonResponse(agent);
        if (path === '/api/v1/found-reports') {
          return jsonResponse({ items: [], total: 0, page: 1, page_size: 100 });
        }
        return jsonResponse(
          {
            error: {
              code: 'NOT_FOUND',
              message: 'Not found',
              details: null,
            },
          },
          404,
        );
      }),
    );
    const router = createMemoryRouter(appRoutes, {
      initialEntries: ['/agent/found-items'],
    });
    render(
      <Provider store={createAppStore()}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </Provider>,
    );

    expect(await screen.findByText('گزارشی پیدا نشد')).not.toBeNull();
    const firstReportButton = screen.getByRole('button', {
      name: /ثبت اولین گزارش/,
    });
    fireEvent.click(firstReportButton);
    expect(
      await screen.findByRole('heading', { name: 'ثبت گزارش شیء پیداشده' }),
    ).not.toBeNull();
  });

  it('opens the report form in a modal dialog and closes it without changing the CTA', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);
    await screen.findByLabelText('گزارش‌های رانندگان');

    fireEvent.click(screen.getByRole('button', { name: /ثبت شیء پیداشده/ }));

    const dialog = await screen.findByRole('dialog', {
      name: 'ثبت گزارش شیء پیداشده',
    });
    expect(
      within(dialog).getByRole('heading', { name: 'ثبت گزارش شیء پیداشده' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('button', { name: /ثبت شیء پیداشده/ }),
    ).not.toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'بستن پنجره' }));
    expect(
      screen.queryByRole('dialog', { name: 'ثبت گزارش شیء پیداشده' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: /ثبت شیء پیداشده/ }),
    ).not.toBeNull();
  });

  it('shows an error state with retry when the reports request fails', async () => {
    const server = createServer({ failReports: true });
    renderApp('/agent/found-items', server);

    expect(
      await screen.findByText('دریافت گزارش‌ها ناموفق بود'),
    ).not.toBeNull();
    expect(screen.getByRole('button', { name: /تلاش دوباره/ })).not.toBeNull();
  });

  it.each([passenger, admin])(
    'blocks the $role role from the management page',
    async (user) => {
      const server = createServer({ user });
      renderApp('/agent/found-items', server);

      expect(await screen.findByText('دسترسی غیرمجاز')).not.toBeNull();
      expect(screen.queryByLabelText('گزارش‌های رانندگان')).toBeNull();
      expect(screen.queryByText('F-123456')).toBeNull();
    },
  );

  it('redirects an unauthenticated visitor to login', async () => {
    const server = createServer({ user: null });
    const { router } = renderApp('/agent/found-items', server);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByLabelText('گزارش‌های رانندگان')).toBeNull();
  });

  it('opens the styled report status options and applies a selection', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);
    await screen.findByLabelText('گزارش‌های رانندگان');

    fireEvent.click(screen.getByRole('button', { name: /همه گزارش/ }));
    const listbox = screen.getByRole('listbox', {
      name: 'فیلتر وضعیت گزارش',
    });
    fireEvent.click(within(listbox).getByRole('option', { name: 'ادغام‌شده' }));

    await waitFor(() =>
      expect(
        server.requests.some((entry) => entry.includes('status=merged')),
      ).toBe(true),
    );
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('uses responsive layout classes for filters and the reports list', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);
    const list = await screen.findByLabelText('گزارش‌های رانندگان');

    const filters = screen.getByTestId('found-items-filters');
    expect(filters.querySelector('div.grid')?.className).toContain(
      'md:grid-cols-',
    );
    expect(list.tagName).toBe('TABLE');
    expect(list.className).toContain('md:table');
    const title = screen.getByRole('heading', {
      name: 'مدیریت اشیای پیداشده',
    });
    expect(title.className).toContain('sm:text-3xl');
  });

  it('paginates reports using backend page parameters', async () => {
    const manyReports = Array.from({ length: 23 }, (_, index) => ({
      ...reports[0],
      id: `report-${index + 1}`,
      tracking_code: `F-${String(index + 1).padStart(6, '0')}`,
      description: `گزارش شماره ${index + 1}`,
    }));
    const paginationRequests: URL[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        const parsed = new URL(url);
        if (parsed.pathname === '/api/v1/auth/me') {
          return jsonResponse(agent);
        }
        if (parsed.pathname === '/api/v1/found-reports') {
          paginationRequests.push(parsed);
          const page = Number(parsed.searchParams.get('page') ?? '1');
          const pageSize = Number(parsed.searchParams.get('page_size') ?? '10');
          return jsonResponse({
            items: manyReports.slice((page - 1) * pageSize, page * pageSize),
            total: manyReports.length,
            page,
            page_size: pageSize,
          });
        }
        return jsonResponse(
          { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
          404,
        );
      }),
    );

    const router = createMemoryRouter(appRoutes, {
      initialEntries: ['/agent/found-items'],
    });
    render(
      <Provider store={createAppStore()}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </Provider>,
    );

    const list = await screen.findByLabelText('گزارش‌های رانندگان');
    expect(within(list).getByText('F-000001')).not.toBeNull();
    expect(screen.getByText('نمایش ۱ تا ۱۰ از ۲۳ گزارش')).not.toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'صفحه قبلی',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(paginationRequests[0].searchParams.get('page_size')).toBe('10');

    fireEvent.click(screen.getByRole('button', { name: 'صفحه بعدی' }));
    expect(await screen.findByText('F-000011')).not.toBeNull();
    expect(
      paginationRequests[paginationRequests.length - 1].searchParams.get(
        'page',
      ),
    ).toBe('2');
    expect(screen.getByText('نمایش ۱۱ تا ۲۰ از ۲۳ گزارش')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'صفحه ۳' }));
    expect(await screen.findByText('F-000023')).not.toBeNull();
    expect(
      paginationRequests[paginationRequests.length - 1].searchParams.get(
        'page',
      ),
    ).toBe('3');
    expect(screen.getByText('نمایش ۲۱ تا ۲۳ از ۲۳ گزارش')).not.toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'صفحه بعدی',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it('shows report summaries in a table and opens report details in a modal', async () => {
    const server = createServer();
    renderApp('/agent/found-items', server);
    const list = await screen.findByLabelText('گزارش‌های رانندگان');

    expect(
      within(list).getByRole('columnheader', { name: 'کد رهگیری' }),
    ).not.toBeNull();
    expect(
      within(list).getByRole('columnheader', { name: 'خودرو' }),
    ).not.toBeNull();
    expect(within(list).getByText('سمند')).not.toBeNull();
    expect(within(list).getByText('TEST-1')).not.toBeNull();
    expect(
      within(list).getByRole('columnheader', { name: 'شرح' }),
    ).not.toBeNull();
    expect(
      within(list).getByRole('columnheader', { name: 'اقدامات' }),
    ).not.toBeNull();

    fireEvent.click(
      within(list).getByRole('button', {
        name: 'نمایش جزئیات گزارش F-123456',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'جزئیات گزارش F-123456',
    });
    expect(
      within(dialog).getByText('نشانه خصوصی راننده (فقط پشتیبانی)'),
    ).not.toBeNull();
    expect(within(dialog).getByText('پرونده‌های مشابه')).not.toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'بستن پنجره' }));
    expect(
      screen.queryByRole('dialog', { name: 'جزئیات گزارش F-123456' }),
    ).toBeNull();
  });
});
