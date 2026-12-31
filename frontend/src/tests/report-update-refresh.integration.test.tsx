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
import type {
  FoundReport,
  ReportCaseMatch,
} from '../features/lost-items/types';
import { appRoutes } from '../routes/AppRoutes';

const agent: AuthUser = {
  id: 'agent-id',
  username: 'agent-a',
  role: 'agent',
};

const privateClue = 'نشانه خصوصی راننده: زیپ قرمز';

const initialReport: FoundReport = {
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

function makeMatch(
  caseId: string,
  trackingCode: string,
  explanation: string,
): ReportCaseMatch {
  return {
    case_id: caseId,
    tracking_code: trackingCode,
    title: 'کوله پشتی مشکی',
    item_type: 'bag',
    status: 'in_progress',
    passenger_username: 'سارا م.',
    score: 80,
    reasons: [{ field: 'description', message: explanation }],
  };
}

const oldMatch = makeMatch('case-old', 'RY-OLD111', 'دلیل قدیمی تطبیق');
const firstNewMatch = makeMatch(
  'case-new-1',
  'RY-NEW111',
  'دلیل جدید تطبیق اول',
);
const secondNewMatch = makeMatch(
  'case-new-2',
  'RY-NEW222',
  'دلیل جدید تطبیق دوم',
);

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
  failPatchCount?: number;
  failListAfterPatch?: boolean;
  holdPatch?: Promise<void>;
  holdSecondMatches?: Promise<void>;
  holdStaleSecondMatches?: Promise<void>;
  matchesAfterPatch?: (patchIndex: number) => ReportCaseMatch[];
}) {
  let report: FoundReport = { ...initialReport };
  let matches: ReportCaseMatch[] = [oldMatch];
  let matchesRequests = 0;
  let failPatchCount = options?.failPatchCount ?? 0;
  const patchBodies: Array<Record<string, unknown>> = [];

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
          { id: 'vehicle-1', model: 'سمند', plate_number: 'TEST-1' },
          { id: 'vehicle-2', model: 'پژو', plate_number: 'TEST-2' },
        ]);
      }

      if (path === '/api/v1/found-reports' && method === 'GET') {
        if (options?.failListAfterPatch && patchBodies.length > 0) {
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
        matchesRequests += 1;
        if (matchesRequests === 2 && options?.holdStaleSecondMatches) {
          const staleMatches = matches;
          await options.holdStaleSecondMatches;
          return jsonResponse({
            report_id: 'report-1',
            items: staleMatches,
            total: staleMatches.length,
          });
        }
        if (matchesRequests === 2 && options?.holdSecondMatches) {
          await options.holdSecondMatches;
        }
        const responseMatches = matches;
        return jsonResponse({
          report_id: 'report-1',
          items: responseMatches,
          total: responseMatches.length,
        });
      }

      if (path === '/api/v1/found-reports/report-1' && method === 'PATCH') {
        const body = await readJsonBody(input, init);
        patchBodies.push(body);
        if (options?.holdPatch) await options.holdPatch;
        if (failPatchCount > 0) {
          failPatchCount -= 1;
          return jsonResponse(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Request validation failed',
                details: [],
              },
            },
            422,
          );
        }
        report = {
          ...report,
          ...('vehicle_id' in body
            ? { vehicle_id: String(body.vehicle_id) }
            : {}),
          ...('item_type' in body
            ? { item_type: body.item_type as FoundReport['item_type'] }
            : {}),
          ...('description' in body
            ? { description: String(body.description) }
            : {}),
          ...('location' in body ? { location: String(body.location) } : {}),
          ...('found_at' in body ? { found_at: String(body.found_at) } : {}),
        };
        const nextMatches = options?.matchesAfterPatch
          ? options.matchesAfterPatch(patchBodies.length)
          : [firstNewMatch];
        matches = nextMatches;
        return jsonResponse(report);
      }

      if (path === '/api/v1/found-items/found-item-1' && method === 'GET') {
        return jsonResponse({
          id: 'found-item-1',
          vehicle_id: report.vehicle_id,
          item_type: report.item_type,
          description: report.description,
          location: report.location,
          private_marker: privateClue,
          status: 'free',
          found_at: report.found_at,
          created_at: report.found_at,
          reports: [report],
        });
      }

      if (
        /^\/api\/v1\/found-reports\/[^/]+\/(matches|duplicates)$/.test(path) &&
        method === 'GET'
      ) {
        return jsonResponse({
          report_id: 'report-1',
          items: matches,
          total: matches.length,
          source_report: report,
          candidates: [],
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
    getReport: () => report,
    getMatchesRequests: () => matchesRequests,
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

async function openDetails() {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'نمایش جزئیات گزارش F-123456',
    }),
  );
  return screen.findByRole('dialog', {
    name: 'جزئیات گزارش F-123456',
  });
}

function closeDetails() {
  const dialog = screen.getByRole('dialog', {
    name: 'جزئیات گزارش F-123456',
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'بستن پنجره' }));
}

async function openReportEditor() {
  await screen.findByText('F-123456');
  fireEvent.click(screen.getByRole('button', { name: /ویرایش گزارش/ }));
  return screen.findByLabelText(/شرح گزارش F-123456/);
}

describe('Driver report update and matching refresh', () => {
  it('updates a report, refreshes matching results, and keeps the private clue support-only', async () => {
    const server = createServer();
    renderPage(server);
    await openDetails();

    expect(
      await screen.findByText('نشانه خصوصی راننده: زیپ قرمز'),
    ).not.toBeNull();
    expect(screen.getByText('RY-OLD111')).not.toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'نمایش جزئیات نتیجه ۱' }),
    );
    expect(screen.getByText('دلیل قدیمی تطبیق')).not.toBeNull();
    closeDetails();

    const description = await openReportEditor();
    fireEvent.change(description, {
      target: { value: 'کوله‌پشتی مشکی با بند چرمی' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    expect(
      await screen.findByText('کوله‌پشتی مشکی با بند چرمی'),
    ).not.toBeNull();
    expect(screen.queryByText('کوله‌پشتی مشکی')).toBeNull();

    await openDetails();
    expect(await screen.findByText('RY-NEW111')).not.toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
    expect(screen.queryByText('دلیل قدیمی تطبیق')).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: 'نمایش جزئیات نتیجه ۱' }),
    );
    expect(await screen.findByText('دلیل جدید تطبیق اول')).not.toBeNull();

    expect(server.patchBodies).toHaveLength(1);
    expect(server.patchBodies[0]).toEqual({
      description: 'کوله‌پشتی مشکی با بند چرمی',
    });
    expect(server.getReport().found_at).toBe(initialReport.found_at);
    expect(server.patchBodies[0]).not.toHaveProperty('private_marker');
    expect(JSON.stringify(server.patchBodies[0])).not.toContain(privateClue);
    expect(server.getMatchesRequests()).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('نشانه خصوصی راننده: زیپ قرمز')).not.toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it('validates edited fields with the backend schema before submitting', async () => {
    const server = createServer();
    renderPage(server);
    await openReportEditor();

    fireEvent.change(screen.getByLabelText(/شرح گزارش F-123456/), {
      target: { value: '   ' },
    });
    fireEvent.change(screen.getByLabelText(/محل گزارش F-123456/), {
      target: { value: '' },
    });
    fireEvent.change(
      screen.getByRole('combobox', {
        name: 'وسیله نقلیه گزارش F-123456',
      }),
      {
        target: { value: '' },
      },
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'پاک کردن زمان پیدا شدن گزارش F-123456',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(await screen.findByText('شرح گزارش را وارد کنید.')).not.toBeNull();
    expect(screen.getByText('محل گزارش را وارد کنید.')).not.toBeNull();
    expect(
      screen.getByText('وسیله نقلیه را انتخاب کنید.'),
    ).not.toBeNull();
    expect(screen.getByText('زمان پیدا شدن را وارد کنید.')).not.toBeNull();
    expect(server.patchBodies).toHaveLength(0);
  });

  it('keeps edited values and stale-current matches when update fails', async () => {
    const server = createServer({ failPatchCount: 1 });
    renderPage(server);
    await openDetails();
    expect(await screen.findByText('RY-OLD111')).not.toBeNull();
    closeDetails();

    const description = await openReportEditor();
    const matchesBeforeFailure = server.getMatchesRequests();
    fireEvent.change(description, { target: { value: 'شرح اصلاح‌شده' } });
    fireEvent.change(screen.getByLabelText(/محل گزارش F-123456/), {
      target: { value: 'محل جدید' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(
      await screen.findByText('اطلاعات واردشده کامل یا درست نیست.'),
    ).not.toBeNull();
    expect(
      (screen.getByLabelText(/شرح گزارش F-123456/) as HTMLTextAreaElement)
        .value,
    ).toBe('شرح اصلاح‌شده');
    expect(
      (screen.getByLabelText(/محل گزارش F-123456/) as HTMLInputElement).value,
    ).toBe('محل جدید');
    expect(server.getMatchesRequests()).toBe(matchesBeforeFailure);

    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));
    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    await openDetails();
    expect(await screen.findByText('RY-NEW111')).not.toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
    expect(server.patchBodies).toHaveLength(2);
  });

  it('supports multiple consecutive updates and shows only the latest matches', async () => {
    const server = createServer({
      matchesAfterPatch: (patchIndex) =>
        patchIndex === 1 ? [firstNewMatch] : [secondNewMatch],
    });
    renderPage(server);

    let description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'توضیح اول' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));
    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    await openDetails();
    expect(await screen.findByText('RY-NEW111')).not.toBeNull();
    closeDetails();

    fireEvent.click(screen.getByRole('button', { name: /ویرایش گزارش/ }));
    description = await screen.findByLabelText(/شرح گزارش F-123456/);
    expect((description as HTMLTextAreaElement).value).toBe('توضیح اول');
    fireEvent.change(description, { target: { value: 'توضیح دوم' } });
    fireEvent.change(screen.getByLabelText(/نوع وسیله گزارش F-123456/), {
      target: { value: 'electronics' },
    });
    fireEvent.change(screen.getByLabelText(/محل گزارش F-123456/), {
      target: { value: 'صندلی جلو' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));
    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();

    expect(await screen.findByText('توضیح دوم')).not.toBeNull();
    expect(screen.getByText('صندلی جلو')).not.toBeNull();
    await waitFor(() =>
      expect(screen.getAllByText('وسایل الکترونیکی').length).toBeGreaterThan(0),
    );
    await openDetails();
    expect(await screen.findByText('RY-NEW222')).not.toBeNull();
    expect(screen.queryByText('RY-NEW111')).toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
    expect(server.patchBodies).toHaveLength(2);
    expect(server.patchBodies[1]).toMatchObject({
      description: 'توضیح دوم',
      item_type: 'electronics',
      location: 'صندلی جلو',
    });
  });

  it('does not present outdated matching results while refreshed results load', async () => {
    let releaseMatches: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseMatches = resolve;
    });
    const server = createServer({ holdSecondMatches: gate });
    renderPage(server);
    await openDetails();
    expect(await screen.findByText('RY-OLD111')).not.toBeNull();
    closeDetails();

    const description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'شرح تازه' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));
    await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.');

    await openDetails();
    expect(
      await screen.findByText('در حال به‌روزرسانی نتایج تطبیق…'),
    ).not.toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
    expect(screen.queryByText('دلیل قدیمی تطبیق')).toBeNull();

    releaseMatches();
    expect(await screen.findByText('RY-NEW111')).not.toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
  });

  it('does not let an older matching response overwrite newer results', async () => {
    let releaseStaleMatches: () => void = () => undefined;
    const staleGate = new Promise<void>((resolve) => {
      releaseStaleMatches = resolve;
    });
    const server = createServer({
      holdStaleSecondMatches: staleGate,
      matchesAfterPatch: (patchIndex) =>
        patchIndex === 1 ? [firstNewMatch] : [secondNewMatch],
    });
    renderPage(server);
    await openDetails();
    expect(await screen.findByText('RY-OLD111')).not.toBeNull();
    closeDetails();

    let description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'ویرایش اول' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));
    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();

    await openDetails();
    closeDetails();

    fireEvent.click(screen.getByRole('button', { name: /ویرایش گزارش/ }));
    description = await screen.findByLabelText(/شرح گزارش F-123456/);
    fireEvent.change(description, { target: { value: 'ویرایش دوم' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(await screen.findByText('ویرایش دوم')).not.toBeNull();
    await openDetails();
    expect(await screen.findByText('RY-NEW222')).not.toBeNull();
    expect(screen.queryByText('RY-NEW111')).toBeNull();

    releaseStaleMatches();
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    expect(screen.getByText('RY-NEW222')).not.toBeNull();
    expect(screen.queryByText('RY-NEW111')).toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
  });

  it('removes an old match after an update and keeps the driver report accessible', async () => {
    const server = createServer({ matchesAfterPatch: () => [] });
    renderPage(server);
    await openDetails();
    expect(await screen.findByText('RY-OLD111')).not.toBeNull();
    closeDetails();

    const description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'شرح بدون تطبیق' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    expect(screen.getByText('شرح بدون تطبیق')).not.toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();

    await openDetails();
    expect(
      await screen.findByText(
        'پرونده مشابهی پیدا نشد. گزارش برای بررسی باقی می‌ماند.',
      ),
    ).not.toBeNull();
    expect(screen.queryByText('RY-OLD111')).toBeNull();
    expect(screen.queryByText('دلیل قدیمی تطبیق')).toBeNull();
    expect(screen.getByText('0 مورد مشابه')).not.toBeNull();
    expect(screen.getByText('نشانه خصوصی راننده: زیپ قرمز')).not.toBeNull();
    expect(screen.getByRole('button', { name: /ویرایش گزارش/ })).not.toBeNull();
  });

  it('shows the updated report immediately even when the list refetch fails', async () => {
    const server = createServer({ failListAfterPatch: true });
    renderPage(server);

    const description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'شرح نمایش فوری' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره گزارش' }));

    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    expect(await screen.findByText('شرح نمایش فوری')).not.toBeNull();
    expect(screen.queryByText('کوله‌پشتی مشکی')).toBeNull();
    expect(screen.getByText('F-123456')).not.toBeNull();
    await openDetails();
    expect(
      await screen.findByText('نشانه خصوصی راننده: زیپ قرمز'),
    ).not.toBeNull();
  });

  it('prevents duplicate update requests while a save is in flight', async () => {
    let releasePatch: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releasePatch = resolve;
    });
    const server = createServer({ holdPatch: gate });
    renderPage(server);

    const description = await openReportEditor();
    fireEvent.change(description, { target: { value: 'شرح تازه' } });
    const saveButton = screen.getByRole('button', { name: 'ذخیره گزارش' });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);

    await waitFor(() => expect(server.patchBodies).toHaveLength(1));
    expect(
      (
        screen.getByRole('button', {
          name: /در حال ذخیره گزارش/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    releasePatch();
    expect(
      await screen.findByText('گزارش به‌روزرسانی شد و نتایج تطبیق تازه شد.'),
    ).not.toBeNull();
    expect(server.patchBodies).toHaveLength(1);
  });
});
