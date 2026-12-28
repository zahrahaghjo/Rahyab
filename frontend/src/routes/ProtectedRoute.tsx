import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { LoadingState } from '../components/common/LoadingState';
import { useAuth } from '../features/auth/useAuth';
import { getRoleHomePath, roleCanAccess } from './authRoutes';
import type { UserRole } from '../features/auth/types';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles: UserRole[];
}

export function ProtectedRoute({
  children,
  allowedRoles,
}: ProtectedRouteProps) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'authenticating') {
    return <LoadingState label="در حال آماده‌سازی نشست..." />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (!roleCanAccess(user.role, allowedRoles)) {
    return (
      <Navigate
        to="/unauthorized"
        replace
        state={{ fallback: getRoleHomePath(user.role) }}
      />
    );
  }

  return children;
}
