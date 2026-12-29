import { createBrowserRouter, Navigate } from 'react-router-dom';

import { AppLayout } from '../components/layout/AppLayout';
import { CaseDetailPage } from '../pages/CaseDetailPage';
import { CasesPage } from '../pages/CasesPage';
import { NewCasePage } from '../pages/NewCasePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { TripsPage } from '../pages/TripsPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/trips" replace /> },
      { path: 'trips', element: <TripsPage /> },
      { path: 'cases', element: <CasesPage /> },
      { path: 'trips/:tripId/cases/new', element: <NewCasePage /> },
      { path: 'cases/:caseId', element: <CaseDetailPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
