import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';

import { AppLayout } from '../components/layout/AppLayout';
import { AgentLayout } from '../components/layout/AgentLayout';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { CaseDetailPage } from '../pages/CaseDetailPage';
import { CasesPage } from '../pages/CasesPage';
import { FoundItemsPage } from '../pages/FoundItemsPage';
import { LoginPage } from '../pages/LoginPage';
import { NewCasePage } from '../pages/NewCasePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { SupportCasePage } from '../pages/SupportCasePage';
import { SupportDashboardPage } from '../pages/SupportDashboardPage';
import { TripsPage } from '../pages/TripsPage';
import { useAuth } from '../features/auth';
import { ProtectedRoute } from './ProtectedRoute';

export function PassengerTripsRoute() {
  const { user } = useAuth();
  if (!user) return <LoadingState label="Checking your session..." />;
  return <TripsPage />;
}

export function RoleHomeRedirect() {
  const { user, status } = useAuth();
  if (status === 'checking') {
    return <LoadingState label="Checking your session..." />;
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'agent' ? '/agent' : '/trips'} replace />;
}

export function PassengerOnlyRoute() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <LoadingState label="در حال بررسی وضعیت ورود..." />
      </div>
    );
  }

  if (!user) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (user.role === 'agent') {
    const suffix =
      location.pathname.startsWith('/cases/')
        ? location.pathname.slice('/cases'.length)
        : '';
    return (
      <Navigate
        to={`${suffix ? `/agent/cases${suffix}` : '/agent'}${location.search}${location.hash}`}
        replace
      />
    );
  }

  if (user.role !== 'passenger') {
    return (
      <div className="mx-auto max-w-lg py-10">
        <ErrorState
          title="دسترسی غیرمجاز"
          message="حساب کاربری شما به این بخش دسترسی ندارد."
        />
      </div>
    );
  }

  return <Outlet />;
}

export const appRoutes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <RoleHomeRedirect /> },
      {
        element: <ProtectedRoute allowedRoles={['passenger', 'agent']} />,
        children: [{ path: 'trips', element: <PassengerTripsRoute /> }],
      },
      {
        element: <PassengerOnlyRoute />,
        children: [
          { path: 'cases', element: <CasesPage /> },
          { path: 'trips/:tripId/cases/new', element: <NewCasePage /> },
          { path: 'cases/:caseId', element: <CaseDetailPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    element: <ProtectedRoute allowedRoles={['agent']} />,
    children: [
      {
        path: '/agent',
        element: <AgentLayout />,
        children: [
          { index: true, element: <SupportDashboardPage /> },
          { path: 'cases/:caseId', element: <SupportCasePage /> },
          { path: 'found-items', element: <FoundItemsPage /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
