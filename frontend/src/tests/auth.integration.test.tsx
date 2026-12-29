import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { baseApi } from '../api/baseApi';
import { createAppStore } from '../app/store';
import { AuthProvider, useAuth } from '../features/auth';
import type { AuthUser } from '../features/auth';
import { ProtectedRoute } from '../routes/ProtectedRoute';
import { appRoutes } from '../routes/AppRoutes';
import { authApi } from '../api/authApi';

const passenger: AuthUser = {
  id: 'passenger-id',
  username: 'passenger-a',
  role: 'passenger',
};

const accounts = [
  { username: 'passenger-a', password: 'passenger-password', user: passenger },
];

const protectedCheckApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    protectedCheck: builder.query<void, void>({
      query: () => '/protected',
    }),
  }),
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readBody(input: RequestInfo | URL, init?: RequestInit) {
  if (typeof init?.body === 'string') return JSON.parse(init.body) as unknown;
  if (input instanceof Request) return input.clone().text().then(JSON.parse);
  return undefined;
}

function createAuthServer(
  initialUser: AuthUser | null = null,
  delayedMe?: () => Promise<Response>,
) {
  let currentUser = initialUser;

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      if (path === '/api/v1/auth/me' && method === 'GET') {
        if (delayedMe) return delayedMe();
        if (currentUser) return jsonResponse(currentUser);
        return jsonResponse(
          {
            error: {
              code: 'UNAUTHORIZED',
              message: 'Authentication required',
              details: null,
            },
          },
          401,
        );
      }

      if (path === '/api/v1/auth/login' && method === 'POST') {
        const body = (await readBody(input, init)) as {
          username?: string;
          password?: string;
        };
        const account = accounts.find(
          (item) =>
            item.username === body?.username &&
            item.password === body?.password,
        );
        if (!account) {
          return jsonResponse(
            {
              error: {
                code: 'INVALID_CREDENTIALS',
                message: 'Username or password is incorrect',
                details: null,
              },
            },
            401,
          );
        }
        currentUser = account.user;
        return jsonResponse({ expires_in: 900, user: account.user });
      }

      if (path === '/api/v1/auth/logout' && method === 'POST') {
        currentUser = null;
        return new Response(null, { status: 204 });
      }

      if (path === '/api/v1/protected' && method === 'GET') {
        if (currentUser) return jsonResponse({ ok: true });
        return jsonResponse(
          {
            error: {
              code: 'UNAUTHORIZED',
              message: 'Authentication required',
              details: null,
            },
          },
          401,
        );
      }

      return jsonResponse(
        { error: { code: 'NOT_FOUND', message: 'Not found', details: null } },
        404,
      );
    },
  );

  return {
    fetchMock,
    setCurrentUser(user: AuthUser | null) {
      currentUser = user;
    },
  };
}

function ConcurrentLoginHarness() {
  const { login } = useAuth();

  return (
    <button
      type="button"
      onClick={() => {
        void login({
          username: 'passenger-a',
          password: 'passenger-password',
        });
      }}
    >
      Complete login
    </button>
  );
}

function renderApp(
  initialEntries: string[],
  options?: {
    server?: ReturnType<typeof createAuthServer>;
    routes?: RouteObject[];
  },
) {
  const server = options?.server ?? createAuthServer();
  vi.stubGlobal('fetch', server.fetchMock);
  const store = createAppStore();
  const router = createMemoryRouter(options?.routes ?? appRoutes, {
    initialEntries,
  });

  render(
    <Provider store={store}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </Provider>,
  );

  return { router, server, store };
}

async function fillAndSubmitLogin(
  username = 'passenger-a',
  password = 'passenger-password',
) {
  fireEvent.change(screen.getByLabelText('نام کاربری'), {
    target: { value: username },
  });
  fireEvent.change(screen.getByLabelText('رمز عبور'), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole('button', { name: 'ورود' }));
}

describe('authentication routing', () => {
  it('keeps a successful login when the initial /auth/me later returns 401', async () => {
    let resolveMe!: (response: Response) => void;
    const pendingMe = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });
    const server = createAuthServer(null, () => pendingMe);
    const routes: RouteObject[] = [
      { path: '/login', element: <ConcurrentLoginHarness /> },
    ];
    const { store } = renderApp(['/login'], { server, routes });

    await waitFor(() =>
      expect(
        server.fetchMock.mock.calls.some(([input]) =>
          new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith(
            '/auth/me',
          ),
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }));
    await waitFor(() =>
      expect(store.getState().auth.status).toBe('authenticated'),
    );

    await act(async () => {
      resolveMe(
        jsonResponse(
          {
            error: {
              code: 'UNAUTHORIZED',
              message: 'Authentication is required',
              details: null,
            },
          },
          401,
        ),
      );
      await pendingMe;
    });

    await waitFor(() =>
      expect(authApi.endpoints.getMe.select()(store.getState()).isError).toBe(
        true,
      ),
    );
    expect(store.getState().auth.status).toBe('authenticated');
    expect(store.getState().auth.user).toEqual(passenger);
  });

  it('keeps the login response user when the initial /auth/me later returns another user', async () => {
    let resolveMe!: (response: Response) => void;
    const pendingMe = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });
    const server = createAuthServer(null, () => pendingMe);
    const routes: RouteObject[] = [
      { path: '/login', element: <ConcurrentLoginHarness /> },
    ];
    const { store } = renderApp(['/login'], { server, routes });

    await waitFor(() =>
      expect(
        server.fetchMock.mock.calls.some(([input]) =>
          new URL(input instanceof Request ? input.url : String(input)).pathname.endsWith(
            '/auth/me',
          ),
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }));
    await waitFor(() =>
      expect(store.getState().auth.status).toBe('authenticated'),
    );

    await act(async () => {
      resolveMe(
        jsonResponse({
          id: 'different-user-id',
          username: 'different-user',
          role: 'agent',
        }),
      );
      await pendingMe;
    });

    await waitFor(() =>
      expect(authApi.endpoints.getMe.select()(store.getState()).isSuccess).toBe(
        true,
      ),
    );
    expect(store.getState().auth.status).toBe('authenticated');
    expect(store.getState().auth.user).toEqual(passenger);
  });

  it('redirects unauthenticated /trips requests to /login', async () => {
    const { router } = renderApp(['/trips']);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(
      await screen.findByRole('heading', { name: 'ورود به حساب کاربری' }),
    ).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'سفرهای من' })).toBeNull();
  });

  it('redirects unauthenticated /cases requests to /login and preserves destination', async () => {
    const { router } = renderApp(['/cases']);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.state).toEqual({ from: '/cases' });
  });

  it('redirects to the originally requested page after login', async () => {
    const { router } = renderApp(['/cases']);

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    await screen.findByRole('heading', { name: 'ورود به حساب کاربری' });
    await fillAndSubmitLogin();

    await waitFor(() => expect(router.state.location.pathname).toBe('/cases'));
    expect(
      await screen.findByRole('heading', { name: 'پرونده‌های من' }),
    ).not.toBeNull();
  });

  it('redirects to /trips after login without a previous destination', async () => {
    const { router } = renderApp(['/login']);

    await screen.findByRole('heading', { name: 'ورود به حساب کاربری' });
    await fillAndSubmitLogin();

    await waitFor(() => expect(router.state.location.pathname).toBe('/trips'));
    expect(
      await screen.findByRole('heading', { name: 'سفرهای من' }),
    ).not.toBeNull();
  });

  it('allows an authenticated passenger to navigate between protected pages', async () => {
    const server = createAuthServer(passenger);
    const { router } = renderApp(['/trips'], { server });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'سفرهای من' })).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole('link', { name: 'پرونده‌ها' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cases'));
    expect(
      screen.getByRole('heading', { name: 'پرونده‌های من' }),
    ).not.toBeNull();

    fireEvent.click(screen.getByRole('link', { name: 'سفرهای من' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/trips'));
  });

  it('clears authentication state and redirects to login on logout', async () => {
    const server = createAuthServer(passenger);
    const { router, store } = renderApp(['/trips'], { server });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'سفرهای من' })).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'خروج از حساب' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(store.getState().auth.user).toBeNull();
    expect(store.getState().auth.status).toBe('unauthenticated');
    expect(screen.queryByRole('heading', { name: 'سفرهای من' })).toBeNull();
  });

  it('restores the session on refresh for a valid cookie', async () => {
    const server = createAuthServer(passenger);
    const { router } = renderApp(['/trips'], { server });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'سفرهای من' })).not.toBeNull(),
    );
    expect(router.state.location.pathname).toBe('/trips');
    expect(screen.getByText('passenger-a')).not.toBeNull();
    expect(
      server.fetchMock.mock.calls.some(
        ([input]) =>
          new URL(input instanceof Request ? input.url : String(input))
            .pathname === '/api/v1/auth/me',
      ),
    ).toBe(true);
  });

  it('does not expose protected content when the session is invalid', async () => {
    const server = createAuthServer(null);
    const { router } = renderApp(['/cases'], { server });

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByText('پرونده‌های من')).toBeNull();
    expect(
      await screen.findByRole('heading', { name: 'ورود به حساب کاربری' }),
    ).not.toBeNull();
  });

  it('clears authentication when a protected API returns 401', async () => {
    const server = createAuthServer(passenger);
    const { router, store } = renderApp(['/trips'], { server });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'سفرهای من' })).not.toBeNull(),
    );

    server.setCurrentUser(null);
    await act(async () => {
      try {
        await store
          .dispatch(protectedCheckApi.endpoints.protectedCheck.initiate())
          .unwrap();
      } catch {
        // Expected 401 from the mocked protected endpoint.
      }
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(store.getState().auth.user).toBeNull();
    expect(screen.queryByRole('heading', { name: 'سفرهای من' })).toBeNull();
  });

  it('blocks a passenger from an agent-only route', async () => {
    const server = createAuthServer(passenger);
    const agentRoutes: RouteObject[] = [
      {
        element: <ProtectedRoute allowedRoles={['agent']} />,
        children: [
          {
            path: '/support',
            element: <div>Agent-only panel</div>,
          },
        ],
      },
    ];
    const { router } = renderApp(['/support'], { server, routes: agentRoutes });

    await waitFor(() =>
      expect(screen.getByText('دسترسی غیرمجاز')).not.toBeNull(),
    );
    expect(screen.queryByText('Agent-only panel')).toBeNull();
    expect(router.state.location.pathname).toBe('/support');
  });

  it('shows an invalid-credentials error and stays on login', async () => {
    const { router } = renderApp(['/login']);

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'ورود به حساب کاربری' }),
      ).not.toBeNull(),
    );
    await fillAndSubmitLogin('passenger-a', 'wrong-password');

    await waitFor(() =>
      expect(
        screen.getByText('نام کاربری یا رمز عبور نادرست است.'),
      ).not.toBeNull(),
    );
    expect(router.state.location.pathname).toBe('/login');
  });

  it('validates required login fields without calling the API', async () => {
    const { server } = renderApp(['/login']);

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'ورود به حساب کاربری' }),
      ).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'ورود' }));

    await waitFor(() =>
      expect(screen.getByText('نام کاربری را وارد کنید.')).not.toBeNull(),
    );
    expect(screen.getByText('رمز عبور را وارد کنید.')).not.toBeNull();
    expect(
      server.fetchMock.mock.calls.some(
        ([input]) =>
          new URL(input instanceof Request ? input.url : String(input))
            .pathname === '/api/v1/auth/login',
      ),
    ).toBe(false);
  });
});
