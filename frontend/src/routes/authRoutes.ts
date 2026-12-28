import type { UserRole } from '../features/auth/types';

export function getRoleHomePath(role: UserRole): string {
  return role === 'passenger' ? '/trips' : '/agent';
}

export function roleCanAccess(
  role: UserRole,
  allowedRoles: UserRole[],
): boolean {
  return allowedRoles.includes(role);
}

export function roleCanAccessPath(role: UserRole, pathname: string): boolean {
  if (
    pathname === '/trips' ||
    pathname.startsWith('/trips/') ||
    pathname === '/cases' ||
    pathname.startsWith('/cases/')
  ) {
    return role === 'passenger';
  }

  if (pathname === '/agent' || pathname.startsWith('/agent/')) {
    return role === 'agent' || role === 'admin';
  }

  return true;
}
