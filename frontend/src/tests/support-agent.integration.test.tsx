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

function installSession(user: AuthUser) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(user), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
}

function renderApp(initialPath: string, user: AuthUser) {
  installSession(user);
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

  return router;
}

describe('support agent route infrastructure', () => {
  it('allows an authenticated agent to open the dashboard and agent routes', async () => {
    const router = renderApp('/agent', agent);

    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
    expect(
      screen.getByRole('navigation', { name: 'ناوبری کارشناس' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('list', { name: 'در انتظار کارشناس list' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('list', { name: 'پرونده‌های ارجاع‌شده به من list' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('list', { name: 'پرونده‌های بسته‌شده list' }),
    ).not.toBeNull();
    expect(
      screen.getByRole('link', { name: 'باز کردن پرونده RY-842615' }),
    ).not.toBeNull();

    await waitFor(() => expect(router.state.location.pathname).toBe('/agent'));
  });

  it('filters every case queue by tracking code', async () => {
    renderApp('/agent', agent);

    const search = await screen.findByRole('searchbox', {
      name: 'جست‌وجو بر اساس کد پیگیری',
    });
    fireEvent.change(search, { target: { value: 'ry-482913' } });

    expect(
      screen.getByRole('link', { name: 'باز کردن پرونده RY-482913' }),
    ).not.toBeNull();
    expect(
      screen.queryByRole('link', { name: 'باز کردن پرونده RY-842615' }),
    ).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'باز کردن پرونده RY-604817' }),
    ).toBeNull();
  });

  it('filters case queues by item type and shows empty queue feedback', async () => {
    renderApp('/agent', agent);

    const itemTypeFilter = await screen.findByRole('combobox', {
      name: 'فیلتر بر اساس نوع وسیله',
    });
    fireEvent.change(itemTypeFilter, { target: { value: 'electronics' } });

    expect(
      screen.getByRole('link', { name: 'باز کردن پرونده RY-693180' }),
    ).not.toBeNull();
    expect(
      screen.queryByRole('link', { name: 'باز کردن پرونده RY-842615' }),
    ).toBeNull();
    expect(screen.getAllByText('پرونده‌ای پیدا نشد')).toHaveLength(2);
  });

  it('keeps public replies and internal notes in separate conversations', async () => {
    renderApp('/agent/cases/agent-case-104', agent);

    const publicMessages = await screen.findByRole('list', {
      name: 'پیام‌های قابل مشاهده برای مسافر',
    });
    const internalNotes = screen.getByRole('list', {
      name: 'یادداشت‌های داخلی',
    });
    const replyText = 'I will check the latest driver report.';
    const noteText = 'Internal check: compare the notebook description.';

    fireEvent.change(
      screen.getByRole('textbox', { name: 'پاسخ عمومی به مسافر' }),
      {
        target: { value: replyText },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /ارسال پاسخ/ }));

    expect(within(publicMessages).getByText(replyText)).not.toBeNull();
    expect(within(internalNotes).queryByText(replyText)).toBeNull();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'افزودن یادداشت محرمانه' }),
      {
        target: { value: noteText },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /ثبت یادداشت/ }));

    expect(within(internalNotes).getByText(noteText)).not.toBeNull();
    expect(within(publicMessages).queryByText(noteText)).toBeNull();
    expect(
      within(publicMessages).queryByText(/پیش از پاسخ، گزارش راننده/),
    ).toBeNull();
  });

  it('shows conversation and note empty states when the static case has no entries', async () => {
    renderApp('/agent/cases/agent-case-105', agent);

    expect(await screen.findByText('هنوز پیامی ثبت نشده است.')).not.toBeNull();
    expect(screen.getByText('هنوز یادداشت داخلی ثبت نشده است.')).not.toBeNull();
  });

  it('searches and filters found-item reports independently from case queues', async () => {
    renderApp('/agent/found-items', agent);

    expect(await screen.findByTestId('agent-found-items-page')).not.toBeNull();
    const search = screen.getByRole('textbox', {
      name: 'جست‌وجوی گزارش‌های اشیای پیداشده',
    });
    fireEvent.change(search, { target: { value: 'FI-915638' } });

    expect(screen.getByText('هندزفری بی‌سیم سفید')).not.toBeNull();
    expect(screen.queryByText('پوشه مدارک آبی')).toBeNull();

    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(
      screen.getByRole('combobox', { name: 'فیلتر وضعیت وسیله' }),
      {
        target: { value: 'free' },
      },
    );
    expect(screen.getAllByText('آزاد برای بررسی')).toHaveLength(3);
    expect(screen.queryByText('چتر تاشوی مشکی')).toBeNull();
  });

  it('shows possible case matches and allows a temporary found-item preview entry', async () => {
    renderApp('/agent/found-items', agent);

    expect(
      (await screen.findAllByText('پرونده‌های مشابه')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/رنگ کوله‌پشتی و وجود دفترچه سبز/)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /ثبت شیء پیداشده/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /محل پیدا شدن/ }), {
      target: { value: 'کنار صندلی جلو' },
    });
    fireEvent.change(
      screen.getByRole('textbox', { name: /شرح وسیله و نشانه‌های قابل‌تشخیص/ }),
      { target: { value: 'کیف پارچه‌ای سبز با یک نشان زرد' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: /افزودن به نمونه‌های این صفحه/ }),
    );

    expect(screen.getByRole('status').textContent).toContain(
      'به فهرست همین صفحه اضافه شد',
    );
    expect(screen.getByText('کیف پارچه‌ای سبز با یک نشان زرد')).not.toBeNull();
  });

  it('previews reservation, reasoned cancellation, and handover transitions', async () => {
    renderApp('/agent/cases/agent-case-104', agent);

    fireEvent.change(
      await screen.findByRole('combobox', {
        name: 'انتخاب گزارشِ دارای مورد مشابه',
      }),
      { target: { value: 'found-report-201' } },
    );
    fireEvent.change(screen.getByRole('textbox', { name: /دلیل رزرو/ }), {
      target: { value: 'رنگ و نشانه‌های دفترچه با پرونده مطابقت دارد.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /رزرو نمایشی وسیله/ }));
    expect(screen.getByText('رزرو فعال')).not.toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: /دلیل لغو رزرو/ }), {
      target: { value: 'گزارش با وسیله مسافر مطابقت نداشت.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'لغو رزرو' }));
    expect(screen.getByText('رزرو لغوشده')).not.toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: /دلیل رزرو/ }), {
      target: { value: 'گزارش دیگری پس از بررسی دوباره تأیید شد.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /رزرو نمایشی وسیله/ }));
    fireEvent.click(screen.getByRole('button', { name: /ثبت تحویل نمایشی/ }));

    expect(screen.getByText('تحویل‌شده')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toContain(
      'تحویل در پیش‌نمایش ثبت شد',
    );
  });

  it('orders the case sections for mobile and keeps desktop columns independently scrollable', async () => {
    renderApp('/agent/cases/agent-case-104', agent);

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

  it('lets agents collapse internal notes without affecting the public conversation', async () => {
    renderApp('/agent/cases/agent-case-104', agent);

    const notesSection = await screen.findByTestId('internal-notes-section');
    const details = notesSection.querySelector('details');
    const summary = notesSection.querySelector('summary');
    expect(details?.open).toBe(true);
    expect(summary).not.toBeNull();

    fireEvent.click(summary!);

    expect(details?.open).toBe(false);
    expect(
      screen.getByText(
        'کوله‌پشتی مشکی‌ام را نزدیک صندلی ۱۲ جا گذاشتم. یک دفترچه سبز داخل آن است.',
      ),
    ).not.toBeNull();
  });

  it('shows an empty state when a case has no available matching item', async () => {
    renderApp('/agent/cases/agent-case-106', agent);

    expect(
      await screen.findByText(
        'برای این پرونده، مورد مشابهِ آزاد در داده‌های نمونه وجود ندارد.',
      ),
    ).not.toBeNull();
  });

  it.each([passenger, admin])(
    'does not allow the $role role into the agent panel',
    async (user) => {
      renderApp('/agent', user);

      await waitFor(() =>
        expect(screen.queryByTestId('agent-dashboard')).toBeNull(),
      );
      expect(await screen.findByText('دسترسی غیرمجاز')).not.toBeNull();
    },
  );

  it('redirects an authenticated agent opening the login page to the dashboard', async () => {
    const router = renderApp('/login', agent);

    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
    expect(router.state.location.pathname).toBe('/agent');
  });

  it('shows an agent-only support link in the passenger shell', async () => {
    const router = renderApp('/trips', agent);

    fireEvent.click(await screen.findByRole('link', { name: 'پنل پشتیبانی' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/agent'));
    expect(await screen.findByTestId('agent-dashboard')).not.toBeNull();
  });

  it('keeps the existing passenger trips and cases routes available', async () => {
    const router = renderApp('/trips', passenger);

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
