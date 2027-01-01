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

const vehicleA = '11111111-1111-1111-1111-111111111111';
const vehicleB = '22222222-2222-2222-2222-222222222222';
const vehicleC = '33333333-3333-3333-3333-333333333333';

const reports: FoundReport[] = [
  {
    id: 'report-111111',
    tracking_code: 'F-111111',
    found_item_id: 'item-1',
    item_status: 'free',
    vehicle_id: vehicleA,
    item_type: 'bag',
    description: 'کوله‌پشتی مشکی',
    location: 'صندلی عقب',
    found_at: '2026-12-29T08:20:00Z',
    status: 'active',
    merged_into_id: null,
  },
  {
    id: 'report-222222',
    tracking_code: 'F-222222',
    found_item_id: 'item-2',
    item_status: 'reserved',
    vehicle_id: vehicleB,
    item_type: 'documents',
    description: 'پوشه مدارک آبی',
    location: 'زیر صندلی جلو',
    found_at: '2026-12-28T17:35:00Z',
    status: 'active',
    merged_into_id: null,
  },
  {
    id: 'report-333333',
    tracking_code: 'F-333333',
    found_item_id: 'item-3',
    item_status: 'free',
    vehicle_id: vehicleA,
    item_type: 'electronics',
    description: 'هندزفری سفید',
    location: 'ردیف آخر',
    found_at: '2026-12-27T12:10:00Z',
    status: 'merged',
    merged_into_id: 'report-111111',
  },
  {
    id: 'report-444444',
    tracking_code: 'F-444444',
    found_item_id: 'item-4',
    item_status: 'delivered',
    vehicle_id: vehicleC,
    item_type: 'bag',
    description: 'کیف چرمی قهوه‌ای',
    location: 'صندلی جلو',
    found_at: '2026-12-26T09:50:00Z',
    status: 'active',
    merged_into_id: null,
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function filterReports(params: URLSearchParams): FoundReport[] {
  const q = params.get('q')?.toLowerCase() ?? '';
  const status = params.get('status');
  const itemType = params.get('item_type');
  const vehicleId = params.get('vehicle_id');
  return reports.filter((report) => {
    const matchesSearch =
      !q ||
      report.tracking_code.toLowerCase().includes(q) ||
      report.description.toLowerCase().includes(q);
    return (
      matchesSearch &&
      (!status || report.status === status) &&
      (!itemType || report.item_type === itemType) &&
      (!vehicleId || report.vehicle_id === vehicleId)
    );
  });
}

function createServer(options?: {
  networkError?: boolean;
  holdQ?: Record<string, Promise<void>>;
}) {
  const urls: URL[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const parsed = new URL(url);
      const path = parsed.pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(agent);
      }

      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          { id: vehicleA, model: 'سمند', plate_number: 'TEST-A' },
          { id: vehicleB, model: 'پژو', plate_number: 'TEST-B' },
          { id: vehicleC, model: 'اتوبوس', plate_number: 'TEST-C' },
        ]);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        urls.push(parsed);
        if (options?.networkError) throw new TypeError('Failed to fetch');
        const q = parsed.searchParams.get('q');
        if (q && options?.holdQ?.[q]) await options.holdQ[q];
        const items = filterReports(parsed.searchParams);
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 100,
        });
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({
          report_id: 'report-111111',
          items: [],
          total: 0,
          candidates: [],
        });
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );
  return { fetchMock, urls };
}

function renderPage(server: ReturnType<typeof createServer>) {
  vi.stubGlobal('fetch', server.fetchMock);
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
  return { router, server };
}

async function waitForInitialList() {
  await screen.findByText('F-111111');
  expect(screen.getByText('F-222222')).not.toBeNull();
}

function lastReportsUrl(server: ReturnType<typeof createServer>) {
  const urls = server.urls.filter(
    (url) =>
      url.pathname === '/api/v1/found-reports' &&
      !url.pathname.includes('/matches'),
  );
  return urls[urls.length - 1];
}

describe('Driver report search and filters', () => {
  it('debounces tracking-code search and finds a valid code', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();
    const initialRequests = server.urls.length;

    const search = screen.getByRole('textbox', {
      name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
    });
    fireEvent.change(search, { target: { value: 'F-11111' } });
    fireEvent.change(search, { target: { value: 'F-111111' } });
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    expect(server.urls.length).toBe(initialRequests);

    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('q')).toBe('F-111111'),
    );
    await waitFor(() => expect(screen.queryByText('F-222222')).toBeNull());
    expect(screen.getByText('F-111111')).not.toBeNull();
  });

  it('shows an empty state for a nonexistent tracking code', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
      }),
      { target: { value: 'F-999999' } },
    );
    expect(await screen.findByText('گزارشی پیدا نشد')).not.toBeNull();
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('q')).toBe('F-999999'),
    );
    expect(screen.queryByText('F-111111')).toBeNull();
  });

  it('filters reports by vehicle', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'وسیله نقلیه همه خودروها',
      }),
    );
    fireEvent.change(
      screen.getByRole('searchbox', {
        name: 'جست‌وجوی فیلتر خودرو با شماره پلاک',
      }),
      { target: { value: 'TEST-A' } },
    );
    const vehicleOption = await within(
      screen.getByRole('listbox', { name: 'فیلتر بر اساس وسیله نقلیه' }),
    ).findByRole('option', { name: /سمند.*TEST-A/ });
    fireEvent.click(vehicleOption);

    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('vehicle_id')).toBe(
        vehicleA,
      ),
    );
    await waitFor(() => expect(screen.queryByText('F-222222')).toBeNull());
    expect(screen.getByText('F-111111')).not.toBeNull();
    expect(screen.getByText('F-333333')).not.toBeNull();
    expect(screen.queryByText('F-444444')).toBeNull();
  });

  it('filters reports by item type', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'electronics' } },
    );
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('item_type')).toBe(
        'electronics',
      ),
    );
    expect(await screen.findByText('F-333333')).not.toBeNull();
    expect(screen.queryByText('F-111111')).toBeNull();
  });

  it('filters reports by status', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'merged' } },
    );
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('status')).toBe('merged'),
    );
    await waitFor(() => expect(screen.queryByText('F-111111')).toBeNull());
    expect(screen.getByText('F-333333')).not.toBeNull();
  });

  it('combines search with vehicle, item type and status filters', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
      }),
      { target: { value: 'F-111111' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر بر اساس وسیله نقلیه' }),
      { target: { value: vehicleA } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'bag' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'active' } },
    );

    await waitFor(() => {
      const params = lastReportsUrl(server)?.searchParams;
      return (
        params?.get('q') === 'F-111111' &&
        params?.get('vehicle_id') === vehicleA &&
        params?.get('item_type') === 'bag' &&
        params?.get('status') === 'active'
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('F-222222')).toBeNull();
      expect(screen.queryByText('F-333333')).toBeNull();
      expect(screen.queryByText('F-444444')).toBeNull();
    });
    expect(screen.getByText('F-111111')).not.toBeNull();
  });

  it('clears search and all filters and shows the full list again', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
      }),
      { target: { value: 'F-111111' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر بر اساس وسیله نقلیه' }),
      { target: { value: vehicleA } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر نوع وسیله' }),
      { target: { value: 'bag' } },
    );
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت گزارش' }),
      { target: { value: 'active' } },
    );
    await screen.findByText('F-111111');

    fireEvent.click(
      screen.getByRole('button', {
        name: /پاک کردن جست‌وجو و فیلترها/,
      }),
    );

    await waitFor(() => {
      const params = lastReportsUrl(server)?.searchParams;
      return (
        !params?.get('q') &&
        !params?.get('vehicle_id') &&
        !params?.get('item_type') &&
        !params?.get('status')
      );
    });
    expect(
      (
        screen.getByRole('textbox', {
          name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
        }) as HTMLInputElement
      ).value,
    ).toBe('');
    expect(
      (
        screen.getByRole('combobox', {
          name: 'فیلتر بر اساس وسیله نقلیه',
        }) as HTMLSelectElement
      ).value,
    ).toBe('');
    expect(
      (
        screen.getByRole('combobox', {
          name: 'فیلتر نوع وسیله',
        }) as HTMLSelectElement
      ).value,
    ).toBe('all');
    expect(
      (
        screen.getByRole('combobox', {
          name: 'فیلتر وضعیت گزارش',
        }) as HTMLSelectElement
      ).value,
    ).toBe('all');
    expect(await screen.findByText('F-222222')).not.toBeNull();
    expect(screen.getByText('F-444444')).not.toBeNull();
  });

  it('shows an API error state when the network request fails', async () => {
    const server = createServer({ networkError: true });
    renderPage(server);

    expect(
      await screen.findByText('دریافت گزارش‌ها ناموفق بود'),
    ).not.toBeNull();
    expect(
      screen.getByText(
        'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کرده و دوباره تلاش کنید.',
      ),
    ).not.toBeNull();
    expect(screen.getByRole('button', { name: /تلاش دوباره/ })).not.toBeNull();
  });

  it('does not let an older slow search response overwrite newer results', async () => {
    let releaseSlowRequest: () => void = () => undefined;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlowRequest = resolve;
    });
    const server = createServer({
      holdQ: { 'F-111111': slowGate },
    });
    renderPage(server);
    await waitForInitialList();

    const search = screen.getByRole('textbox', {
      name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
    });
    fireEvent.change(search, { target: { value: 'F-111111' } });
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('q')).toBe('F-111111'),
    );

    fireEvent.change(search, { target: { value: 'F-222222' } });
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('q')).toBe('F-222222'),
    );
    await waitFor(() => expect(screen.queryByText('F-111111')).toBeNull());
    expect(screen.getByText('F-222222')).not.toBeNull();

    releaseSlowRequest();
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    expect(screen.getByText('F-222222')).not.toBeNull();
    expect(screen.queryByText('F-111111')).toBeNull();
  });

  it('filters using a registered vehicle selected by model and plate', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();
    const vehicleFilter = screen.getByRole('combobox', {
      name: 'فیلتر بر اساس وسیله نقلیه',
    }) as HTMLSelectElement;
    expect(
      vehicleFilter.querySelector(`option[value="${vehicleA}"]`)?.textContent,
    ).toBe('سمند — TEST-A');
    fireEvent.change(vehicleFilter, { target: { value: vehicleA } });
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('vehicle_id')).toBe(
        vehicleA,
      ),
    );
  });

  it('clears the selected vehicle filter without sending a vehicle ID', async () => {
    const server = createServer();
    renderPage(server);
    await waitForInitialList();

    const vehicleFilter = screen.getByRole('combobox', {
      name: 'فیلتر بر اساس وسیله نقلیه',
    });
    fireEvent.change(vehicleFilter, { target: { value: vehicleA } });
    await waitFor(() =>
      expect(lastReportsUrl(server)?.searchParams.get('vehicle_id')).toBe(
        vehicleA,
      ),
    );
    await waitFor(() => expect(screen.queryByText('F-222222')).toBeNull());
    fireEvent.change(vehicleFilter, { target: { value: '' } });
    expect((vehicleFilter as HTMLSelectElement).value).toBe('');
    expect(screen.getByText('F-111111')).not.toBeNull();
    expect(screen.getByText('F-222222')).not.toBeNull();
  });
});
