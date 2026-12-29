import { createBrowserRouter, Navigate } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';

import { AppLayout } from '../components/layout/AppLayout';
import { CaseDetailPage } from '../pages/CaseDetailPage';
import { CasesPage } from '../pages/CasesPage';
import { LoginPage } from '../pages/LoginPage';
import { NewCasePage } from '../pages/NewCasePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { TripsPage } from '../pages/TripsPage';
import { ProtectedRoute } from './ProtectedRoute';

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
        element: <ProtectedRoute allowedRoles={['passenger']} />,
        children: [
          { path: 'trips', element: <TripsPage /> },
          { path: 'cases', element: <CasesPage /> },
          { path: 'trips/:tripId/cases/new', element: <NewCasePage /> },
          { path: 'cases/:caseId', element: <CaseDetailPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(appRoutes);
