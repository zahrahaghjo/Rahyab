import { createBrowserRouter, Navigate } from 'react-router-dom';

import { AppLayout } from '../components/layout/AppLayout';
import { AgentHomePage } from '../pages/AgentHomePage';
import { CaseDetailPage } from '../pages/CaseDetailPage';
import { CasesPage } from '../pages/CasesPage';
import { LoginPage } from '../pages/LoginPage';
import { NewCasePage } from '../pages/NewCasePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { TripsPage } from '../pages/TripsPage';
import { UnauthorizedPage } from '../pages/UnauthorizedPage';
import { ProtectedRoute } from './ProtectedRoute';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/unauthorized', element: <UnauthorizedPage /> },
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/trips" replace /> },
      {
        path: 'trips',
        element: (
          <ProtectedRoute allowedRoles={['passenger']}>
            <TripsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'cases',
        element: (
          <ProtectedRoute allowedRoles={['passenger']}>
            <CasesPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'trips/:tripId/cases/new',
        element: (
          <ProtectedRoute allowedRoles={['passenger']}>
            <NewCasePage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'cases/:caseId',
        element: (
          <ProtectedRoute allowedRoles={['passenger']}>
            <CaseDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'agent',
        element: (
          <ProtectedRoute allowedRoles={['agent', 'admin']}>
            <AgentHomePage />
          </ProtectedRoute>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
