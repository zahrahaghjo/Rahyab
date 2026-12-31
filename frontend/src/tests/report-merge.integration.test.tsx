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

import { getApiErrorMessage } from '../api/apiError';
import { createAppStore } from '../app/store';
import { AuthProvider } from '../features/auth';
import type { AuthUser } from '../features/auth';
import type { DuplicateCandidate } from '../features/lost-items/types';
import type { FoundReport } from '../features/lost-items/types';
import { appRoutes } from '../routes/AppRoutes';

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const baseSource: FoundReport = {
  id: 'report-source',
  tracking_code: 'F-710001',
  found_item_id: 'found-item-a',
  item_status: 'free',
  vehicle_id: 'vehicle-1',
  item_type: 'electronics',
  description: 'کیس هندزفری با بند طوسی',
  location: 'زیر صندلی جلو',
  found_at: '2026-12-29T08:20:00Z',
  status: 'active',
  merged_into_id: null,
};

const baseTarget: FoundReport = {
  id: 'report-target',
  tracking_code: 'F-820001',
  found_item_id: 'found-item-b',
  item_status: 'reserved',
  vehicle_id: 'vehicle-1',
  item_type: 'electronics',
  description: 'کیس هندزفری با بند پارچه‌ای کوتاه',
  location: 'صندلی عقب',
  found_at: '2026-12-29T09:00:00Z',
  status: 'active',
  merged_into_id: null,
};

const baseIndependent: FoundReport = {
  id: 'report-independent',
  tracking_code: 'F-930001',
  found_item_id: 'found-item-c',
  item_status: 'free',
  vehicle_id: 'vehicle-2',
  item_type: 'electronics',
  description: 'کیس مشکی خط‌دار ماشین دوم',
  location: 'صندلی عقب',
  found_at: '2026-12-29T09:30:00Z',
  status: 'active',
  merged_into_id: null,
};

const defaultCandidateReasons = [
  { field: 'item_type', message: 'نوع وسیله یکسان است' },
  { field: 'description', message: 'واژه‌های مشترک: هندزفری' },
];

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

function foundItem(
  item: { id: string; status: FoundReport['item_status']; found_at: string },
  reports: FoundReport[],
) {
  return {
    id: item.id,
    vehicle_id: 'vehicle-1',
    item_type: 'electronics',
    description: reports[0]?.description ?? 'کیس هندزفری',
    location: reports[0]?.location ?? 'صندلی عقب',
    private_marker: 'نشانه خصوصی راننده',
    status: item.status,
    found_at: item.found_at,
    created_at: item.found_at,
    reports,
  };
}

function createServer(options?: {
  source?: FoundReport;
  target?: FoundReport;
  independent?: FoundReport;
  conflictCode?: string;
  duplicates?: DuplicateCandidate[];
}) {
  const initialSource = { ...(options?.source ?? baseSource) };
  const initialTarget = { ...(options?.target ?? baseTarget) };
  const independent = { ...(options?.independent ?? baseIndependent) };
  let source = { ...initialSource };
  let target = { ...initialTarget };
  let merged = source.status === 'merged';
  const mergeRequests: Array<{
    source_tracking_code: string;
    target_tracking_code: string;
    reason: string;
  }> = [];
  const requests: string[] = [];

  function targetHistory() {
    return merged ? [target, source] : [target];
  }

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const parsed = new URL(url);
      const path = parsed.pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      requests.push(`${method} ${path}`);

      if (path === '/api/v1/auth/me' && method === 'GET') {
        return jsonResponse(agent);
      }

      if (path === '/api/v1/vehicles' && method === 'GET') {
        return jsonResponse([
          { id: 'vehicle-1', model: 'سمند', plate_number: 'TEST-1' },
          { id: 'vehicle-2', model: 'پژو', plate_number: 'TEST-2' },
        ]);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        return jsonResponse({
          items: [source, target, independent],
          total: 3,
          page: 1,
          page_size: 100,
        });
      }

      if (path === '/api/v1/found-reports/report-source/duplicates') {
        return jsonResponse({
          source_report: source,
          candidates: options?.duplicates ?? [
            {
              report: target,
              score: 80,
              reasons: defaultCandidateReasons,
            },
          ],
        });
      }

      if (path === '/api/v1/found-reports/report-source/matches') {
        return jsonResponse({
          report_id: 'report-source',
          items: [],
          total: 0,
        });
      }

      if (path === '/api/v1/found-items/found-item-a' && method === 'GET') {
        if (merged) {
          return jsonResponse(
            foundItem(
              {
                id: 'found-item-b',
                status: target.item_status,
                found_at: '2026-12-29T09:00:00Z',
              },
              targetHistory(),
            ),
          );
        }
        return jsonResponse(
          foundItem(
            {
              id: 'found-item-a',
              status: source.item_status,
              found_at: source.found_at,
            },
            [source],
          ),
        );
      }

      if (path === '/api/v1/found-items/found-item-b' && method === 'GET') {
        return jsonResponse(
          foundItem(
            {
              id: 'found-item-b',
              status: target.item_status,
              found_at: '2026-12-29T09:00:00Z',
            },
            targetHistory(),
          ),
        );
      }

      if (path === '/api/v1/found-items/found-item-c' && method === 'GET') {
        return jsonResponse(
          foundItem(
            {
              id: 'found-item-c',
              status: independent.item_status,
              found_at: independent.found_at,
            },
            [independent],
          ),
        );
      }

      if (path === '/api/v1/found-reports/merge' && method === 'POST') {
        mergeRequests.push(
          (await readJsonBody(input, init)) as {
            source_tracking_code: string;
            target_tracking_code: string;
            reason: string;
          },
        );
        if (options?.conflictCode) {
          return jsonResponse(
            {
              error: {
                code: options.conflictCode,
                message: 'Merge rejected',
                details: null,
              },
            },
            409,
          );
        }
        merged = true;
        const sharedStatus: FoundReport['item_status'] = 'reserved';
        source = {
          ...source,
          found_item_id: target.found_item_id,
          item_status: sharedStatus,
          status: 'merged',
          merged_into_id: target.id,
        };
        target = { ...target, item_status: sharedStatus };
        return jsonResponse({
          canonical_found_item_id: 'found-item-b',
          canonical_tracking_code: 'F-820001',
          tracking_codes: ['F-710001', 'F-820001'],
          item_status: 'reserved',
          merged: true,
        });
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return { fetchMock, requests, mergeRequests };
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

async function openDetails(trackingCode: string) {
  fireEvent.click(
    await screen.findByRole('button', {
      name: `نمایش جزئیات گزارش ${trackingCode}`,
    }),
  );
  return screen.findByRole('dialog', {
    name: `جزئیات گزارش ${trackingCode}`,
  });
}

async function prepareMerge(
  server: ReturnType<typeof createServer>,
  reason = 'نشانه خصوصی وسیله با تأیید راننده یکسان است.',
) {
  renderPage(server);
  const details = await openDetails('F-710001');
  fireEvent.click(
    within(details).getByRole('button', { name: /بررسی گزارش‌های تکراری/ }),
  );
  const radio = await within(details).findByRole('radio', {
    name: 'انتخاب F-820001 به عنوان گزارش مقصد',
  });
  fireEvent.click(radio);
  fireEvent.change(within(details).getByLabelText('دلیل ادغام F-710001'), {
    target: { value: reason },
  });
  fireEvent.click(
    within(details).getByRole('button', { name: /ادغام گزارش‌ها/ }),
  );
  const confirmDialog = await screen.findByRole('dialog', {
    name: 'تأیید ادغام گزارش‌ها',
  });
  return { details, confirmDialog };
}

describe('Report merge UI', () => {
  it('shows duplicate candidates with reasons and requires explicit confirmation before merging', async () => {
    const server = createServer();
    const { confirmDialog } = await prepareMerge(server);

    expect(server.mergeRequests).toHaveLength(0);
    expect(
      within(confirmDialog).getByText(/شباهت ظاهری به‌تنهایی مجوز ادغام نیست/),
    ).not.toBeNull();
    expect(within(confirmDialog).getByText('F-710001')).not.toBeNull();
    expect(within(confirmDialog).getByText('F-820001')).not.toBeNull();
    expect(
      within(confirmDialog).getByText(/وضعیت مشترک وسیله پس از ادغام/),
    ).not.toBeNull();
    expect(
      within(confirmDialog).getAllByText('رزروشده').length,
    ).toBeGreaterThan(0);

    const confirmButton = within(confirmDialog).getByRole('button', {
      name: /تأیید و ادغام/,
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);

    fireEvent.click(
      within(confirmDialog).getByRole('checkbox', {
        name: /تأیید می‌کنم این دو گزارش مربوط به یک وسیله فیزیکی واحد هستند/,
      }),
    );
    expect(confirmButton.disabled).toBe(false);
    fireEvent.click(confirmButton);

    await waitFor(() => expect(server.mergeRequests).toHaveLength(1));
    expect(server.mergeRequests[0]).toEqual({
      source_tracking_code: 'F-710001',
      target_tracking_code: 'F-820001',
      reason: 'نشانه خصوصی وسیله با تأیید راننده یکسان است.',
    });

    expect(
      await screen.findByText('گزارش‌ها با موفقیت ادغام شدند.'),
    ).not.toBeNull();
    expect(
      screen.getByText('وضعیت مشترک وسیله: رزروشده', { selector: 'p' }),
    ).not.toBeNull();

    await waitFor(() => {
      const historyList = screen.getByLabelText('کدهای رهگیری گزارش‌های مرتبط');
      expect(
        within(historyList).getAllByText('F-710001').length,
      ).toBeGreaterThan(0);
      expect(
        within(historyList).getAllByText('F-820001').length,
      ).toBeGreaterThan(0);
      expect(within(historyList).queryAllByText('F-930001')).toHaveLength(0);
      expect(within(historyList).getAllByText('رزروشده')).toHaveLength(2);
    });
  });

  it('shows duplicate candidate details before selecting a merge target', async () => {
    const server = createServer();
    renderPage(server);
    const details = await openDetails('F-710001');
    fireEvent.click(
      within(details).getByRole('button', { name: /بررسی گزارش‌های تکراری/ }),
    );

    expect(
      await within(details).findByText('نوع وسیله یکسان است'),
    ).not.toBeNull();
    expect(within(details).getByText('واژه‌های مشترک: هندزفری')).not.toBeNull();
    expect(
      within(details).getByText(/کیس هندزفری با بند پارچه‌ای کوتاه/),
    ).not.toBeNull();
    expect(
      within(details).getByText(/شباهت ظاهری به‌تنهایی مجوز ادغام نیست/),
    ).not.toBeNull();
  });

  it('shows a conflict error and keeps both reports unchanged when both have active reservations', async () => {
    const server = createServer({
      source: { ...baseSource, item_status: 'reserved' },
      target: { ...baseTarget, item_status: 'reserved' },
      conflictCode: 'ACTIVE_RESERVATION_CONFLICT',
    });
    const { details, confirmDialog } = await prepareMerge(server);

    expect(within(confirmDialog).getByRole('note').textContent).toContain(
      'هر دو گزارش رزرو فعال دارند',
    );

    fireEvent.click(
      within(confirmDialog).getByRole('checkbox', {
        name: /تأیید می‌کنم این دو گزارش مربوط به یک وسیله فیزیکی واحد هستند/,
      }),
    );
    fireEvent.click(
      within(confirmDialog).getByRole('button', { name: /تأیید و ادغام/ }),
    );

    expect(
      (await within(confirmDialog).findByRole('alert')).textContent,
    ).toContain(
      'هر دو گزارش رزرو فعال دارند. تا زمانی که یکی از رزروها لغو یا رفع تعارض نشود، ادغام ممکن نیست.',
    );
    expect(server.mergeRequests).toHaveLength(1);
    expect(screen.queryByText('گزارش‌ها با موفقیت ادغام شدند.')).toBeNull();

    const historyList = within(details).getByLabelText(
      'کدهای رهگیری گزارش‌های مرتبط',
    );
    expect(within(historyList).getAllByText('F-710001').length).toBeGreaterThan(
      0,
    );
    expect(within(historyList).queryAllByText('F-820001')).toHaveLength(0);
  });

  it('displays merged report history and keeps an independent report separate', async () => {
    const server = createServer({
      source: {
        ...baseSource,
        found_item_id: 'found-item-b',
        item_status: 'reserved',
        status: 'merged',
        merged_into_id: 'report-target',
      },
    });
    renderPage(server);
    const details = await openDetails('F-710001');

    const historyList = await within(details).findByLabelText(
      'کدهای رهگیری گزارش‌های مرتبط',
    );
    expect(within(historyList).getAllByText('F-710001').length).toBeGreaterThan(
      0,
    );
    expect(within(historyList).getAllByText('F-820001').length).toBeGreaterThan(
      0,
    );
    expect(within(historyList).queryAllByText('F-930001')).toHaveLength(0);
    expect(within(historyList).getAllByText('رزروشده')).toHaveLength(2);
    expect(within(details).getByText('وضعیت مشترک: رزروشده')).not.toBeNull();
    expect(within(historyList).getByText('ادغام‌شده')).not.toBeNull();
    expect(within(historyList).getByText(/ادغام‌شده در/)).not.toBeNull();
    expect(
      within(details).getByText('این گزارش در گزارش دیگری ادغام شده است.'),
    ).not.toBeNull();
    expect(
      within(details).queryByRole('button', {
        name: /بررسی گزارش‌های تکراری/,
      }),
    ).toBeNull();

    fireEvent.click(
      within(details).getByRole('button', { name: 'بستن پنجره' }),
    );
    const independentDetails = await openDetails('F-930001');
    const independentHistory = await within(independentDetails).findByLabelText(
      'کدهای رهگیری گزارش‌های مرتبط',
    );
    expect(
      within(independentHistory).getAllByText('F-930001').length,
    ).toBeGreaterThan(0);
    expect(within(independentHistory).queryAllByText('F-710001')).toHaveLength(
      0,
    );
    expect(within(independentHistory).queryAllByText('F-820001')).toHaveLength(
      0,
    );
    expect(
      within(independentHistory).getAllByText('آزاد برای بررسی').length,
    ).toBeGreaterThan(0);
  });

  it.each([
    'REPORT_ALREADY_MERGED',
    'TARGET_REPORT_MERGED',
    'DELIVERED_ITEM_MERGE',
    'SAME_REPORT',
    'FOUND_REPORT_NOT_FOUND',
  ])('maps merge error %s to a clear Persian message', (code) => {
    const message = getApiErrorMessage({
      status: 409,
      data: { error: { code, message: 'Merge rejected' } },
    });
    expect(message).not.toBe('درخواست انجام نشد. دوباره تلاش کنید.');
    expect(message.length).toBeGreaterThan(10);
  });
});
