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

const vehicleId = '11111111-2222-3333-4444-555555555555';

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

interface CreateRequest {
  body: Record<string, unknown>;
}

function createServer(options?: {
  onCreate?: (body: Record<string, unknown>) => Promise<Response>;
}) {
  const reports: FoundReport[] = [];
  const postRequests: CreateRequest[] = [];
  const requests: Array<{
    method: string;
    path: string;
    url: string;
    body?: unknown;
  }> = [];

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(agent);
      }

      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          { id: vehicleId, model: 'سمند', plate_number: 'ایران ۱۲۳ ـ ۴۵' },
        ]);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        requests.push({ method, path, url });
        const search = new URL(url);
        const q = search.searchParams.get('q')?.toLowerCase() ?? '';
        const status = search.searchParams.get('status');
        const itemType = search.searchParams.get('item_type');
        const vehicle = search.searchParams.get('vehicle_id');
        const items = reports.filter((report) => {
          const matchesSearch =
            !q ||
            report.tracking_code.toLowerCase().includes(q) ||
            report.description.toLowerCase().includes(q);
          return (
            matchesSearch &&
            (!status || report.status === status) &&
            (!itemType || report.item_type === itemType) &&
            (!vehicle || report.vehicle_id === vehicle)
          );
        });
        return jsonResponse({
          items,
          total: items.length,
          page: 1,
          page_size: 100,
        });
      }

      if (path === '/api/v1/found-items' && method === 'POST') {
        const body = await readJsonBody(input, init);
        const request: CreateRequest = { body };
        postRequests.push(request);
        requests.push({ method, path, url, body });
        if (options?.onCreate) {
          return options.onCreate(body);
        }
        const report: FoundReport = {
          id: `report-created-${postRequests.length}`,
          tracking_code: 'F-777888',
          found_item_id: 'found-item-created',
          item_status: 'free',
          vehicle_id: String(body.vehicle_id),
          item_type: body.item_type as FoundReport['item_type'],
          description: String(body.description),
          location: String(body.location),
          found_at: String(body.found_at),
          status: 'active',
          merged_into_id: null,
        };
        reports.push(report);
        return jsonResponse(
          {
            found_item_id: report.found_item_id,
            found_report: report,
          },
          201,
        );
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({
          report_id: 'report-created',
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

  return { fetchMock, reports, postRequests, requests };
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

async function openForm() {
  fireEvent.click(
    await screen.findByRole('button', { name: /ثبت شیء پیداشده/ }),
  );
  return screen.findByRole('heading', { name: 'ثبت گزارش شیء پیداشده' });
}

async function fillValidForm() {
  await waitFor(() =>
    expect(
      (
        screen.getByRole('combobox', {
          name: 'وسیله نقلیه',
        }) as HTMLSelectElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'وسیله نقلیه' }), {
    target: { value: vehicleId },
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'نوع وسیله' }), {
    target: { value: 'electronics' },
  });
  fireEvent.change(screen.getByLabelText(/شرح وسیله و نشانه‌های قابل‌تشخیص/), {
    target: { value: 'هندزفری سفید در محفظه شارژ' },
  });
  fireEvent.change(screen.getByLabelText('محل پیدا شدن'), {
    target: { value: 'ردیف آخر خودرو' },
  });
  fireEvent.change(screen.getByLabelText(/نشانه خصوصی/), {
    target: { value: 'خط باریک روی در محفظه' },
  });
}

describe('Driver report registration form', () => {
  it('searches vehicles by plate from the opened vehicle dropdown', async () => {
    renderPage(createServer());
    await openForm();

    fireEvent.click(
      screen.getByRole('button', { name: 'انتخاب وسیله نقلیه' }),
    );
    fireEvent.change(
      screen.getByRole('searchbox', { name: 'جست‌وجوی خودرو با شماره پلاک' }),
      { target: { value: '۱۲۳۴۵' } },
    );

    const vehicleOption = await within(
      await screen.findByRole('listbox', { name: 'وسیله نقلیه' }),
    ).findByRole('option', { name: /سمند.*ایران ۱۲۳ ـ ۴۵/ });
    fireEvent.click(vehicleOption);

    expect(
      (
        screen.getByRole('combobox', {
          name: 'وسیله نقلیه',
        }) as HTMLSelectElement
      ).value,
    ).toBe(vehicleId);
    expect(
      screen.queryByRole('searchbox', { name: 'جست‌وجوی خودرو با شماره پلاک' }),
    ).toBeNull();
  });

  it('creates a report with the backend schema and shows the returned tracking code', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(await screen.findByText('گزارش شیء پیداشده ثبت شد.')).not.toBeNull();
    expect(screen.getAllByText('F-777888').length).toBeGreaterThan(0);
    expect(server.postRequests).toHaveLength(1);
    const body = server.postRequests[0].body;
    expect(body).toMatchObject({
      vehicle_id: vehicleId,
      item_type: 'electronics',
      description: 'هندزفری سفید در محفظه شارژ',
      location: 'ردیف آخر خودرو',
      private_marker: 'خط باریک روی در محفظه',
    });
    expect(Object.keys(body).sort()).toEqual([
      'description',
      'found_at',
      'item_type',
      'location',
      'private_marker',
      'vehicle_id',
    ]);
    expect(Number.isNaN(Date.parse(String(body.found_at)))).toBe(false);
    expect(
      screen.queryByRole('heading', { name: 'ثبت گزارش شیء پیداشده' }),
    ).toBeNull();
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('گزارش‌های رانندگان')).getByText(
          'F-777888',
        ),
      ).not.toBeNull(),
    );
  });

  it('requires choosing a registered vehicle before submission', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    fireEvent.change(screen.getByRole('combobox', { name: 'نوع وسیله' }), {
      target: { value: 'electronics' },
    });
    fireEvent.change(
      screen.getByLabelText(/شرح وسیله و نشانه‌های قابل‌تشخیص/),
      {
        target: { value: 'هندزفری سفید در محفظه شارژ' },
      },
    );
    fireEvent.change(screen.getByLabelText('محل پیدا شدن'), {
      target: { value: 'ردیف آخر خودرو' },
    });
    fireEvent.change(screen.getByLabelText(/نشانه خصوصی/), {
      target: { value: 'خط باریک روی در محفظه' },
    });
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(
      await screen.findByText('وسیله نقلیه را انتخاب کنید.'),
    ).not.toBeNull();
    expect(server.postRequests).toHaveLength(0);
  });

  it('finds a newly created report by its generated tracking code', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));
    expect(await screen.findByText('گزارش شیء پیداشده ثبت شد.')).not.toBeNull();
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('گزارش‌های رانندگان')).getByText(
          'F-777888',
        ),
      ).not.toBeNull(),
    );

    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
      }),
      { target: { value: 'F-777888' } },
    );

    await waitFor(() =>
      expect(
        server.requests.some((request) => {
          if (!request.url.includes('/api/v1/found-reports?')) return false;
          return new URL(request.url).searchParams.get('q') === 'F-777888';
        }),
      ).toBe(true),
    );
    expect((await screen.findAllByText('F-777888')).length).toBeGreaterThan(0);
    expect(screen.getByText('هندزفری سفید در محفظه شارژ')).not.toBeNull();
  });

  it('resets the form after a successful submission', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));
    await screen.findByText('گزارش شیء پیداشده ثبت شد.');

    await openForm();
    expect(
      (
        screen.getByLabelText(
          /شرح وسیله و نشانه‌های قابل‌تشخیص/,
        ) as HTMLTextAreaElement
      ).value,
    ).toBe('');
    expect(
      (screen.getByLabelText('محل پیدا شدن') as HTMLInputElement).value,
    ).toBe('');
    expect(
      (screen.getByLabelText(/نشانه خصوصی/) as HTMLInputElement).value,
    ).toBe('');
    expect(
      (
        screen.getByRole('combobox', {
          name: 'وسیله نقلیه',
        }) as HTMLSelectElement
      ).value,
    ).toBe('');
    expect(
      (
        screen.getByRole('combobox', {
          name: 'نوع وسیله',
        }) as HTMLSelectElement
      ).value,
    ).toBe('bag');
  });

  it('opens a Persian (Jalali) calendar and updates the found date', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    await fillValidForm();

    const trigger = screen.getByRole('button', { name: 'زمان پیدا شدن' });
    const initialLabel = trigger.textContent;
    fireEvent.click(trigger);

    const calendar = document.querySelector('.rmdp-wrapper');
    expect(calendar).not.toBeNull();
    expect(calendar?.textContent).toContain('شن');

    const otherDay = Array.from(
      calendar?.querySelectorAll<HTMLElement>(
        '.rmdp-day:not(.rmdp-day-hidden):not(.rmdp-selected)',
      ) ?? [],
    ).find((day) => day.textContent?.trim());
    expect(otherDay).toBeTruthy();
    fireEvent.click(otherDay!);

    expect(
      screen.getByRole('button', { name: 'زمان پیدا شدن' }).textContent,
    ).not.toBe(initialLabel);

    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));
    await screen.findByText('F-777888');
    expect(server.postRequests).toHaveLength(1);
    expect(
      Date.parse(String(server.postRequests[0].body.found_at)),
    ).not.toBeNaN();
  });

  it('shows clear validation errors for missing required fields and does not submit', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    fireEvent.click(
      screen.getByRole('button', { name: 'پاک کردن زمان پیدا شدن' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(await screen.findByText('شرح وسیله را وارد کنید.')).not.toBeNull();
    expect(screen.getByText('وسیله نقلیه را انتخاب کنید.')).not.toBeNull();
    expect(screen.getByText('محل پیدا شدن را وارد کنید.')).not.toBeNull();
    expect(screen.getByText('نشانه خصوصی را وارد کنید.')).not.toBeNull();
    expect(screen.getByText('زمان پیدا شدن را وارد کنید.')).not.toBeNull();
    expect(server.postRequests).toHaveLength(0);
  });

  it('rejects invalid form values before calling the backend', async () => {
    const server = createServer();
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.change(screen.getByLabelText('محل پیدا شدن'), {
      target: { value: 'x'.repeat(256) },
    });
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(
      screen.getByText('محل پیدا شدن نباید بیشتر از ۲۵۵ نویسه باشد.'),
    ).not.toBeNull();
    expect(server.postRequests).toHaveLength(0);
  });

  it('shows backend validation errors and preserves entered values', async () => {
    const server = createServer({
      onCreate: async () =>
        jsonResponse(
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Request validation failed',
              details: [],
            },
          },
          422,
        ),
    });
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(
      await screen.findByText('اطلاعات واردشده کامل یا درست نیست.'),
    ).not.toBeNull();
    expect(
      (
        screen.getByLabelText(
          /شرح وسیله و نشانه‌های قابل‌تشخیص/,
        ) as HTMLTextAreaElement
      ).value,
    ).toBe('هندزفری سفید در محفظه شارژ');
    expect(
      (screen.getByLabelText(/نشانه خصوصی/) as HTMLInputElement).value,
    ).toBe('خط باریک روی در محفظه');
  });

  it('shows a network error and keeps entered values when submission fails', async () => {
    let attempts = 0;
    const server = createServer({
      onCreate: async () => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        const report: FoundReport = {
          id: 'report-retry',
          tracking_code: 'F-999000',
          found_item_id: 'found-item-retry',
          item_status: 'free',
          vehicle_id: vehicleId,
          item_type: 'electronics',
          description: 'هندزفری سفید در محفظه شارژ',
          location: 'ردیف آخر خودرو',
          found_at: '2026-12-29T08:20:00Z',
          status: 'active',
          merged_into_id: null,
        };
        server.reports.push(report);
        return jsonResponse(
          { found_item_id: report.found_item_id, found_report: report },
          201,
        );
      },
    });
    renderPage(server);
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));

    expect(
      await screen.findByText(
        'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کرده و دوباره تلاش کنید.',
      ),
    ).not.toBeNull();
    expect(
      (screen.getByLabelText('محل پیدا شدن') as HTMLInputElement).value,
    ).toBe('ردیف آخر خودرو');
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));
    expect((await screen.findAllByText('F-999000')).length).toBeGreaterThan(0);
    expect(server.postRequests).toHaveLength(2);
  });

  it('prevents duplicate submissions while a request is in flight', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = createServer({
      onCreate: async () => {
        await gate;
        const report: FoundReport = {
          id: 'report-once',
          tracking_code: 'F-111222',
          found_item_id: 'found-item-once',
          item_status: 'free',
          vehicle_id: vehicleId,
          item_type: 'electronics',
          description: 'هندزفری سفید در محفظه شارژ',
          location: 'ردیف آخر خودرو',
          found_at: '2026-12-29T08:20:00Z',
          status: 'active',
          merged_into_id: null,
        };
        server.reports.push(report);
        return jsonResponse(
          { found_item_id: report.found_item_id, found_report: report },
          201,
        );
      },
    });
    renderPage(server);
    await openForm();
    await fillValidForm();
    const submit = screen.getByRole('button', { name: /ثبت گزارش/ });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(server.postRequests).toHaveLength(1));
    expect(
      (
        screen.getByRole('button', {
          name: /در حال ثبت گزارش/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    release();
    expect((await screen.findAllByText('F-111222')).length).toBeGreaterThan(0);
    expect(server.postRequests).toHaveLength(1);
  });

  it('keeps the private driver clue out of public state and storage', async () => {
    const server = createServer();
    renderPage(server);
    const clue = 'خط باریک روی در محفظه';
    await openForm();
    await fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /ثبت گزارش/ }));
    await screen.findAllByText('F-777888');

    const bodyWithClue = server.requests.filter(
      (request) =>
        request.body &&
        typeof request.body === 'object' &&
        'private_marker' in request.body,
    );
    expect(bodyWithClue).toHaveLength(1);
    expect(bodyWithClue[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/found-items',
    });
    expect(document.body.textContent).not.toContain(clue);
    expect(window.localStorage.length).toBe(0);
    await openForm();
    expect(
      (screen.getByLabelText(/نشانه خصوصی/) as HTMLInputElement).value,
    ).toBe('');
  });
});
