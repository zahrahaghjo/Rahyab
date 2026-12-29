import { createBrowserRouter, Navigate } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';

import { AppLayout } from '../components/layout/AppLayout';
import { AgentLayout } from '../components/layout/AgentLayout';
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
  return user?.role === 'agent' ? (
    <Navigate to="/agent" replace />
  ) : (
    <TripsPage />
  );
}

export const appRoutes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/trips" replace /> },
      {
        element: <ProtectedRoute allowedRoles={['passenger', 'agent']} />,
        children: [{ path: 'trips', element: <PassengerTripsRoute /> }],
      },
      {
        element: <ProtectedRoute allowedRoles={['passenger']} />,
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
