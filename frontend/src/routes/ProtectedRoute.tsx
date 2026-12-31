import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { useAuth } from '../features/auth';
import type { UserRole } from '../features/auth';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <LoadingState label="در حال بررسی وضعیت ورود..." />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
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
