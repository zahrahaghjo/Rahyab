import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type {
  FoundReport,
  ReportCaseMatch,
} from '../features/lost-items/types';
import { appRoutes } from '../routes/AppRoutes';
import { formatDateTime } from '../utils/formatDate';

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const driverVehicle = '11111111-1111-1111-1111-111111111111';
const otherVehicle = '22222222-2222-2222-2222-222222222222';
const thirdVehicle = '33333333-3333-3333-3333-333333333333';

const driverReport: FoundReport = {
  id: 'report-1',
  tracking_code: 'F-123456',
  found_item_id: 'found-item-1',
  item_status: 'free',
  vehicle_id: driverVehicle,
  item_type: 'bag',
  description: 'کوله‌پشتی مشکی با زیپ نقره‌ای',
  location: 'صندلی عقب',
  found_at: '2026-12-29T08:20:00Z',
  status: 'active',
  merged_into_id: null,
};

function match(overrides: Partial<ReportCaseMatch> & { case_id: string }) {
  return {
    tracking_code: 'RY-482913',
    title: 'کوله پشتی مشکی',
    item_type: 'bag' as const,
    status: 'in_progress' as const,
    passenger_username: 'سارا م.',
    score: 80,
    reasons: [
      { field: 'item_type', message: 'نوع وسیله یکسان است' },
      { field: 'description', message: 'واژه‌های مشترک: کوله‌پشتی' },
    ],
    ...overrides,
  };
}

function caseDetail(options: {
  id: string;
  tracking: string;
  username: string;
  description: string;
  vehicleId: string;
  vehicleModel: string;
  plate: string;
  startedAt: string;
  endedAt?: string | null;
  reservationReason?: string;
}) {
  return {
    id: options.id,
    tracking_code: options.tracking,
    trip_id: `trip-${options.id}`,
    title: 'کوله پشتی مشکی',
    item_type: 'bag',
    description: options.description,
    status: 'in_progress',
    assigned_operator: null,
    revision: 1,
    created_at: '2026-12-29T07:00:00Z',
    updated_at: '2026-12-29T08:00:00Z',
    passenger: { id: `passenger-${options.id}`, username: options.username },
    latest_public_message: null,
    trip: {
      id: `trip-${options.id}`,
      vehicle: {
        id: options.vehicleId,
        model: options.vehicleModel,
        plate_number: options.plate,
      },
      driver_name: 'Driver A',
      started_at: options.startedAt,
      ended_at: options.endedAt ?? null,
    },
    assignment_version: 1,
    reservation: options.reservationReason
      ? {
          id: 'reservation-secret',
          found_item_id: 'found-item-secret',
          found_report_id: null,
          case_id: options.id,
          case_revision: 1,
          agent_id: 'agent-id',
          status: 'active',
          reason: options.reservationReason,
          cancelled_reason: null,
          reserved_at: '2026-12-29T08:30:00Z',
          cancelled_at: null,
          delivered_at: null,
        }
      : null,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createServer(options?: {
  report?: Record<string, unknown>;
  matches?: ReportCaseMatch[];
  cases?: Record<string, Record<string, unknown>>;
  matchesError?: boolean;
}) {
  const requests: string[] = [];
  const report =
    options?.report ?? (driverReport as unknown as Record<string, unknown>);
  const matches = options?.matches ?? [match({ case_id: 'case-1' })];
  const cases = options?.cases ?? {};

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      requests.push(`${method} ${path}`);

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(agent);
      }
      if (path === '/api/v1/found-reports' && method === 'GET') {
        return jsonResponse({
          items: [report],
          total: 1,
          page: 1,
          page_size: 100,
        });
      }
      if (
        path === '/api/v1/found-reports/report-1/matches' &&
        method === 'GET'
      ) {
        if (options?.matchesError) {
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
          report_id: 'report-1',
          items: matches,
          total: matches.length,
        });
      }
      if (path.startsWith('/api/v1/cases/') && method === 'GET') {
        const caseId = decodeURIComponent(path.slice('/api/v1/cases/'.length));
        const detail = cases[caseId];
        if (detail) return jsonResponse(detail);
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
      if (
        /^\/api\/v1\/found-reports\/[^/]+\/duplicates$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({ source_report: report, candidates: [] });
      }
      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );
  return { fetchMock, requests };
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

async function openDetails(trackingCode = 'F-123456') {
  fireEvent.click(
    await screen.findByRole('button', {
      name: `نمایش جزئیات گزارش ${trackingCode}`,
    }),
  );
  return screen.findByRole('dialog', {
    name: `جزئیات گزارش ${trackingCode}`,
  });
}

async function toggleResult(index: number) {
  fireEvent.click(
    await screen.findByRole('button', {
      name: `نمایش جزئیات نتیجه ${index.toLocaleString('fa-IR')}`,
    }),
  );
}

describe('Item comparison UI', () => {
  it('compares a driver report with one passenger case including trip and vehicle details', async () => {
    const server = createServer({
      matches: [match({ case_id: 'case-1' })],
      cases: {
        'case-1': caseDetail({
          id: 'case-1',
          tracking: 'RY-482913',
          username: 'سارا م.',
          description: 'کوله‌پشتی مشکی با دفترچه سبز داخل آن',
          vehicleId: otherVehicle,
          vehicleModel: 'سمند',
          plate: '21 ج 741 ایران 44',
          startedAt: '2026-12-29T07:00:00Z',
          endedAt: '2026-12-29T07:30:00Z',
        }),
      },
    });
    renderPage(server);
    await openDetails();

    const comparison = await screen.findByRole('region', {
      name: /مقایسه گزارش F-123456/,
    });
    expect(screen.getByText('کوله‌پشتی مشکی با زیپ نقره‌ای')).not.toBeNull();
    expect(screen.getByText('صندلی عقب')).not.toBeNull();

    expect(await within(comparison).findByText('RY-482913')).not.toBeNull();
    await toggleResult(1);
    expect(
      await within(comparison).findByText(
        /کوله‌پشتی مشکی با دفترچه سبز داخل آن/,
      ),
    ).not.toBeNull();
    expect(within(comparison).getByText(/سارا م\./)).not.toBeNull();
    expect(within(comparison).getByText('نوع وسیله یکسان است')).not.toBeNull();
    expect(
      within(comparison).getByText('واژه‌های مشترک: کوله‌پشتی'),
    ).not.toBeNull();
    expect(within(comparison).getByText('نوع یکسان')).not.toBeNull();
    expect(await within(comparison).findByText('وسیله متفاوت')).not.toBeNull();
    expect(await within(comparison).findByText(/سمند/)).not.toBeNull();
    expect(within(comparison).getByText(/21 ج 741 ایران 44/)).not.toBeNull();
    expect(
      await within(comparison).findByText(
        `شروع: ${formatDateTime('2026-12-29T07:00:00Z')}`,
      ),
    ).not.toBeNull();
    expect(
      within(comparison).getByText(
        `پایان: ${formatDateTime('2026-12-29T07:30:00Z')}`,
      ),
    ).not.toBeNull();
    expect(
      within(comparison)
        .getByRole('link', { name: /RY-482913/ })
        .getAttribute('href'),
    ).toBe('/agent/cases/case-1');
  });

  it('renders multiple similar passenger reports', async () => {
    const server = createServer({
      matches: [
        match({
          case_id: 'case-1',
          tracking_code: 'RY-111111',
          passenger_username: 'سارا م.',
          score: 90,
        }),
        match({
          case_id: 'case-2',
          tracking_code: 'RY-222222',
          passenger_username: 'علی ر.',
          score: 70,
          reasons: [{ field: 'item_type', message: 'نوع وسیله یکسان است' }],
        }),
      ],
      cases: {
        'case-1': caseDetail({
          id: 'case-1',
          tracking: 'RY-111111',
          username: 'سارا م.',
          description: 'کوله‌پشتی مشکی با دفترچه سبز',
          vehicleId: otherVehicle,
          vehicleModel: 'سمند',
          plate: '21 ج 741 ایران 44',
          startedAt: '2026-12-29T07:00:00Z',
        }),
        'case-2': caseDetail({
          id: 'case-2',
          tracking: 'RY-222222',
          username: 'علی ر.',
          description: 'کوله‌پشتی مشکی با بند بلند',
          vehicleId: thirdVehicle,
          vehicleModel: 'پژو 207',
          plate: '45 ب 321 ایران 68',
          startedAt: '2026-12-29T09:00:00Z',
        }),
      },
    });
    renderPage(server);
    await openDetails();

    expect(await screen.findByText('2 مورد مشابه')).not.toBeNull();
    const list = await screen.findByLabelText('پرونده‌های مشابه مسافران');
    expect(list.children).toHaveLength(2);
    expect(within(list).getByText('نتیجه ۱')).not.toBeNull();
    expect(within(list).getByText('نتیجه ۲')).not.toBeNull();
    expect(within(list).getByText('RY-111111')).not.toBeNull();
    expect(within(list).getByText('RY-222222')).not.toBeNull();
    expect(within(list).getByText(/علی ر\./)).not.toBeNull();
    expect(await within(list).queryByText(/پژو 207/)).toBeNull();
    const firstToggle = within(list).getByRole('button', {
      name: 'نمایش جزئیات نتیجه ۱',
    });
    expect(firstToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(firstToggle);
    expect(
      within(list)
        .getByRole('button', { name: 'بستن جزئیات نتیجه ۱' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(await within(list).findByText(/سمند/)).not.toBeNull();
    await toggleResult(2);
    expect(await within(list).findByText(/پژو 207/)).not.toBeNull();
  });

  it('shows similar descriptions with different trip times and vehicles', async () => {
    const server = createServer({
      matches: [
        match({
          case_id: 'case-1',
          tracking_code: 'RY-111111',
          score: 85,
        }),
        match({
          case_id: 'case-2',
          tracking_code: 'RY-222222',
          score: 70,
        }),
      ],
      cases: {
        'case-1': caseDetail({
          id: 'case-1',
          tracking: 'RY-111111',
          username: 'سارا م.',
          description: 'کوله‌پشتی مشکی با زیپ نقره‌ای',
          vehicleId: otherVehicle,
          vehicleModel: 'سمند',
          plate: '21 ج 741 ایران 44',
          startedAt: '2026-12-29T07:00:00Z',
        }),
        'case-2': caseDetail({
          id: 'case-2',
          tracking: 'RY-222222',
          username: 'علی ر.',
          description: 'کوله‌پشتی مشکی با زیپ نقره‌ای',
          vehicleId: thirdVehicle,
          vehicleModel: 'پژو 207',
          plate: '45 ب 321 ایران 68',
          startedAt: '2026-12-29T09:00:00Z',
        }),
      },
    });
    renderPage(server);
    await openDetails();
    await toggleResult(1);
    await toggleResult(2);

    expect(
      await screen.findByText(
        `شروع: ${formatDateTime('2026-12-29T07:00:00Z')}`,
      ),
    ).not.toBeNull();
    expect(
      await screen.findByText(
        `شروع: ${formatDateTime('2026-12-29T09:00:00Z')}`,
      ),
    ).not.toBeNull();
    expect(await screen.findByText(/سمند/)).not.toBeNull();
    expect(await screen.findByText(/پژو 207/)).not.toBeNull();
    expect(screen.getAllByText('وسیله متفاوت')).toHaveLength(2);
  });

  it('handles no matching passenger reports', async () => {
    const server = createServer({
      matches: [
        match({
          case_id: 'case-zero',
          score: 0,
          reasons: [],
        }),
      ],
    });
    renderPage(server);
    await openDetails();

    expect(
      await screen.findByText(
        'پرونده مشابهی پیدا نشد. گزارش برای بررسی باقی می‌ماند.',
      ),
    ).not.toBeNull();
    expect(screen.getByText('0 مورد مشابه')).not.toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();
    expect(screen.getByText('کوله‌پشتی مشکی با زیپ نقره‌ای')).not.toBeNull();
    expect(screen.getByText('صندلی عقب')).not.toBeNull();
    expect(
      server.requests.some((entry) => entry.startsWith('GET /api/v1/cases/')),
    ).toBe(false);
  });

  it('shows a fallback when the backend provides no explanation text', async () => {
    const server = createServer({
      matches: [
        match({
          case_id: 'case-1',
          reasons: [],
        }),
        match({
          case_id: 'case-2',
          tracking_code: 'RY-555555',
          reasons: [
            {
              field: 'item_type',
            } as unknown as ReportCaseMatch['reasons'][number],
          ],
        }),
      ],
      cases: {
        'case-1': caseDetail({
          id: 'case-1',
          tracking: 'RY-482913',
          username: 'سارا م.',
          description: 'کوله‌پشتی مشکی',
          vehicleId: otherVehicle,
          vehicleModel: 'سمند',
          plate: '21 ج 741 ایران 44',
          startedAt: '2026-12-29T07:00:00Z',
        }),
        'case-2': caseDetail({
          id: 'case-2',
          tracking: 'RY-555555',
          username: 'علی ر.',
          description: 'کوله‌پشتی مشکی',
          vehicleId: thirdVehicle,
          vehicleModel: 'پژو 207',
          plate: '45 ب 321 ایران 68',
          startedAt: '2026-12-29T09:00:00Z',
        }),
      },
    });
    renderPage(server);
    await openDetails();
    await toggleResult(1);
    await toggleResult(2);

    const fallbacks = await screen.findAllByText(
      'توضیح تطابق از سوی سرویس تطبیق ارائه نشده است.',
    );
    expect(fallbacks).toHaveLength(2);
    expect(screen.getByText('RY-482913')).not.toBeNull();
    expect(screen.getByText('RY-555555')).not.toBeNull();
  });

  it('shows an error state when matching fails and keeps the driver report', async () => {
    const server = createServer({ matchesError: true });
    renderPage(server);
    await openDetails();

    expect(
      await screen.findByText('بررسی موارد مشابه ناموفق بود.'),
    ).not.toBeNull();
    const comparison = screen.getByRole('region', {
      name: /مقایسه گزارش F-123456/,
    });
    expect(
      within(comparison).getByRole('button', { name: 'تلاش دوباره' }),
    ).not.toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();
    expect(screen.getByText('کوله‌پشتی مشکی با زیپ نقره‌ای')).not.toBeNull();
  });

  it('keeps basic match data when case details are unavailable', async () => {
    const server = createServer({
      matches: [match({ case_id: 'missing-case' })],
    });
    renderPage(server);
    await openDetails();

    expect(await screen.findByText('RY-482913')).not.toBeNull();
    await toggleResult(1);
    expect(
      await screen.findByText(/دریافت جزئیات پرونده مسافر ناموفق بود/),
    ).not.toBeNull();
    expect(screen.getByText('اطلاعات وسیله در دسترس نیست.')).not.toBeNull();
    expect(screen.getByText('شرح مسافر در دسترس نیست.')).not.toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();
  });

  it('never renders the driver private clue or private case reservation details', async () => {
    const privateClue = 'نشانه خصوصی محرمانه راننده';
    const privateReservation = 'دلیل محرمانه رزرو داخلی';
    const server = createServer({
      report: {
        ...driverReport,
        private_marker: privateClue,
      },
      matches: [match({ case_id: 'case-1' })],
      cases: {
        'case-1': caseDetail({
          id: 'case-1',
          tracking: 'RY-482913',
          username: 'سارا م.',
          description: 'کوله‌پشتی مشکی با دفترچه سبز',
          vehicleId: otherVehicle,
          vehicleModel: 'سمند',
          plate: '21 ج 741 ایران 44',
          startedAt: '2026-12-29T07:00:00Z',
          reservationReason: privateReservation,
        }),
      },
    });
    renderPage(server);
    await openDetails();

    await screen.findByText('RY-482913');
    expect(document.body.textContent).not.toContain(privateClue);
    expect(document.body.textContent).not.toContain(privateReservation);
    expect(
      server.requests.some((entry) => entry.includes('internal-notes')),
    ).toBe(false);
  });
});
