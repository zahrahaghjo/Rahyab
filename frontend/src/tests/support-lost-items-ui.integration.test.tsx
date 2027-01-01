import { toast } from '@yusufceng1z/ding-react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type {
  FoundReport,
  ReportCaseMatch,
} from '../features/lost-items/types';
import { appRoutes } from '../routes/AppRoutes';

let successToast: ReturnType<typeof vi.spyOn>;
let errorToast: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  successToast = vi.spyOn(toast, 'success');
  errorToast = vi.spyOn(toast, 'error');
});

afterEach(() => {
  toast.dismiss();
  vi.restoreAllMocks();
});

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const vehicleA = '11111111-1111-1111-1111-111111111111';
const vehicleB = '22222222-2222-2222-2222-222222222222';

const baseReport: FoundReport = {
  id: 'report-1',
  tracking_code: 'F-111111',
  found_item_id: 'found-item-1',
  item_status: 'free',
  vehicle_id: vehicleA,
  item_type: 'bag',
  description: 'کوله‌پشتی مشکی با زیپ نقره‌ای',
  location: 'صندلی عقب',
  found_at: '2026-12-29T08:20:00Z',
  status: 'active',
  merged_into_id: null,
};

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

function createServer(options?: {
  reports?: FoundReport[];
  holdRefresh?: () => Promise<void>;
  failRefresh?: () => boolean;
  matchWithVehicle?: boolean;
}) {
  let reports = [...(options?.reports ?? [baseReport])];
  let reportsRequests = 0;
  let vehiclesRequests = 0;
  let refreshFailure = false;
  const patchBodies: Array<Record<string, unknown>> = [];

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
        vehiclesRequests += 1;
        return jsonResponse([
          {
            id: vehicleA,
            model: 'ولوو ۷۹۰۰',
            plate_number: '۲۲ ب ۹۱۳ ایران ۱۱',
          },
          { id: vehicleB, model: 'سمند', plate_number: 'TEST-A' },
        ]);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        reportsRequests += 1;
        if (reportsRequests === 2 && options?.holdRefresh) {
          await options.holdRefresh();
        }
        if (
          (reportsRequests === 2 && options?.failRefresh?.()) ||
          refreshFailure
        ) {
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
          page_size: 10,
        });
      }

      if (
        path === `/api/v1/found-reports/${baseReport.id}` &&
        method === 'PATCH'
      ) {
        const body = await readJsonBody(input, init);
        patchBodies.push(body);
        reports = reports.map((report) =>
          report.id === baseReport.id
            ? { ...report, description: String(body.description) }
            : report,
        );
        return jsonResponse(
          reports.find((report) => report.id === baseReport.id),
        );
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        if (path.endsWith('/matches')) {
          const items: ReportCaseMatch[] = options?.matchWithVehicle
            ? [
                {
                  case_id: 'case-1',
                  tracking_code: 'RY-222222',
                  title: 'کوله پشتی',
                  item_type: 'bag',
                  status: 'in_progress',
                  passenger_username: 'سارا',
                  score: 80,
                  reasons: [{ field: 'description', message: 'شرح مشابه است' }],
                },
              ]
            : [];
          return jsonResponse({
            report_id: baseReport.id,
            items,
            total: items.length,
          });
        }
        return jsonResponse({
          source_report: reports[0],
          candidates: [],
        });
      }

      if (path === `/api/v1/found-items/${baseReport.found_item_id}`) {
        return jsonResponse({
          id: baseReport.found_item_id,
          vehicle_id: baseReport.vehicle_id,
          item_type: baseReport.item_type,
          description: reports[0].description,
          location: baseReport.location,
          private_marker: 'زیپ قرمز',
          status: 'free',
          found_at: baseReport.found_at,
          created_at: baseReport.found_at,
          reports,
        });
      }

      if (path === '/api/v1/cases/case-1' && method === 'GET') {
        return jsonResponse({
          id: 'case-1',
          tracking_code: 'RY-222222',
          trip_id: 'trip-1',
          title: 'کوله پشتی',
          item_type: 'bag',
          description: 'کوله‌پشتی مشکی',
          status: 'in_progress',
          assigned_operator: { id: agent.id, username: agent.username },
          revision: 1,
          created_at: baseReport.found_at,
          updated_at: baseReport.found_at,
          passenger: { id: 'passenger-1', username: 'سارا' },
          latest_public_message: null,
          assignment_version: 1,
          reservation: null,
          trip: {
            id: 'trip-1',
            vehicle: {
              id: vehicleB,
              model: 'سمند',
              plate_number: 'TEST-A',
            },
            driver_name: 'راننده',
            started_at: baseReport.found_at,
            ended_at: null,
          },
        });
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return {
    fetchMock,
    patchBodies,
    getReport: () => reports[0],
    getReportsRequests: () => reportsRequests,
    getVehiclesRequests: () => vehiclesRequests,
    failNextRefresh() {
      refreshFailure = true;
    },
    clearRefreshFailure() {
      refreshFailure = false;
    },
    setDescription(value: string) {
      reports = reports.map((report) => ({
        ...report,
        description: value,
      }));
    },
  };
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
}

async function waitForList() {
  await screen.findByText(baseReport.tracking_code);
}

describe('Support lost-items management fixes', () => {
  it('refreshes reports and vehicles from the backend with a loading state', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = createServer({ holdRefresh: () => gate });
    renderPage(server);
    await waitForList();
    const reportsBefore = server.getReportsRequests();
    const vehiclesBefore = server.getVehiclesRequests();

    const refreshButton = screen.getByRole('button', {
      name: 'به‌روزرسانی فهرست گزارش‌ها',
    });
    server.setDescription('گزارش تازه پس از به‌روزرسانی');
    fireEvent.click(refreshButton);

    await waitFor(() =>
      expect((refreshButton as HTMLButtonElement).disabled).toBe(true),
    );
    expect(refreshButton.textContent).toContain('در حال به‌روزرسانی…');
    expect(refreshButton.getAttribute('aria-busy')).toBe('true');

    release();
    await waitFor(() =>
      expect((refreshButton as HTMLButtonElement).disabled).toBe(false),
    );
    expect(server.getReportsRequests()).toBeGreaterThan(reportsBefore);
    expect(server.getVehiclesRequests()).toBeGreaterThan(vehiclesBefore);
    expect(
      await screen.findByText('گزارش تازه پس از به‌روزرسانی'),
    ).not.toBeNull();
    await waitFor(() =>
      expect(successToast).toHaveBeenCalledWith(
        'فهرست گزارش‌ها به‌روزرسانی شد.',
      ),
    );
  });

  it('shows an error and keeps existing data when refresh fails, then recovers', async () => {
    const server = createServer({ failRefresh: () => true });
    renderPage(server);
    await waitForList();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'به‌روزرسانی فهرست گزارش‌ها',
      }),
    );

    await waitFor(() =>
      expect(errorToast).toHaveBeenCalledWith(
        'به‌روزرسانی فهرست گزارش‌ها ناموفق بود.',
        expect.objectContaining({
          description: expect.any(String),
          action: expect.objectContaining({ label: 'تلاش دوباره' }),
        }),
      ),
    );
    expect(screen.getByText(baseReport.description)).not.toBeNull();

    server.clearRefreshFailure();
    server.setDescription('گزارش تازه پس از به‌روزرسانی');
    const description = errorToast.mock.calls[0][1] as {
      action?: { onClick: () => void };
    };
    description.action?.onClick();

    expect(
      await screen.findByText('گزارش تازه پس از به‌روزرسانی'),
    ).not.toBeNull();
  });

  it('edits report notes, saves them, and shows them after reopening the record', async () => {
    const server = createServer();
    renderPage(server);
    await waitForList();

    fireEvent.click(
      screen.getByRole('button', { name: 'ویرایش گزارش F-111111' }),
    );
    const notes = await screen.findByLabelText(/شرح گزارش F-111111/);
    expect((notes as HTMLTextAreaElement).disabled).toBe(false);
    expect((notes as HTMLTextAreaElement).readOnly).toBe(false);
    fireEvent.change(notes, { target: { value: 'یادداشت تازه گزارش' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    await waitFor(() =>
      expect(successToast).toHaveBeenCalledWith(
        'گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.',
      ),
    );
    expect(server.patchBodies).toEqual([{ description: 'یادداشت تازه گزارش' }]);
    expect(await screen.findByText('یادداشت تازه گزارش')).not.toBeNull();
    expect(server.getReport().description).toBe('یادداشت تازه گزارش');

    fireEvent.click(
      screen.getByRole('button', { name: 'ویرایش گزارش F-111111' }),
    );
    const reopenedNotes = await screen.findByLabelText(/شرح گزارش F-111111/);
    expect((reopenedNotes as HTMLTextAreaElement).value).toBe(
      'یادداشت تازه گزارش',
    );
  });

  it('renders Persian and mixed license plates in isolated auto-direction layout', async () => {
    const server = createServer({ matchWithVehicle: true });
    renderPage(server);
    const list = await screen.findByLabelText('گزارش‌های رانندگان');

    const plate = within(list).getByText('۲۲ ب ۹۱۳ ایران ۱۱');
    expect(plate.tagName).toBe('BDI');
    expect(plate.getAttribute('dir')).toBe('auto');
    expect(plate.className).toContain('whitespace-nowrap');

    fireEvent.click(
      within(list).getByRole('button', {
        name: 'نمایش جزئیات گزارش F-111111',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'جزئیات گزارش F-111111',
    });
    fireEvent.click(
      await within(dialog).findByRole('button', {
        name: 'نمایش جزئیات نتیجه ۱',
      }),
    );
    const latinPlate = await within(dialog).findByText('TEST-A');
    expect(latinPlate.tagName).toBe('BDI');
    expect(latinPlate.getAttribute('dir')).toBe('auto');
  });

  it('keeps the filter section and registration form in RTL field order', async () => {
    const server = createServer();
    renderPage(server);
    const list = await screen.findByLabelText('گزارش‌های رانندگان');
    expect(list.className).toContain('md:table-fixed');
    expect(list.className).toContain('md:min-w-[1180px]');

    const filters = screen.getByTestId('found-items-filters');
    expect(filters.getAttribute('dir')).toBe('rtl');
    const filterText = filters.textContent ?? '';
    expect(filterText.indexOf('جست‌وجو بر اساس')).toBeLessThan(
      filterText.indexOf('وسیله نقلیه'),
    );
    expect(filterText.indexOf('وسیله نقلیه')).toBeLessThan(
      filterText.indexOf('وضعیت گزارش'),
    );
    expect(filterText.indexOf('وضعیت گزارش')).toBeLessThan(
      filterText.indexOf('نوع وسیله'),
    );

    fireEvent.click(screen.getByRole('button', { name: /ثبت شیء پیداشده/ }));
    const dialog = await screen.findByRole('dialog', {
      name: 'ثبت گزارش شیء پیداشده',
    });
    expect(dialog.getAttribute('dir')).toBe('rtl');
    const form = within(dialog)
      .getByRole('heading', {
        name: 'ثبت گزارش شیء پیداشده',
      })
      .parentElement?.querySelector('form');
    expect(form?.getAttribute('dir')).toBe('rtl');
    const formText = form?.textContent ?? '';
    const orderedLabels = [
      'وسیله نقلیه',
      'نوع وسیله',
      'شرح وسیله و نشانه‌های قابل‌تشخیص',
      'محل پیدا شدن',
      'زمان پیدا شدن',
      'نشانه خصوصی (فقط پشتیبانی)',
    ];
    let previousIndex = -1;
    for (const label of orderedLabels) {
      const index = formText.indexOf(label);
      expect(index).toBeGreaterThan(previousIndex);
      previousIndex = index;
    }
  });
});
