export type AuthStatus =
  'authenticating' | 'anonymous' | 'unverified' | 'authenticated';

export type UserRole = 'passenger' | 'agent' | 'admin';

/** Frontend authorization principal; not a backend response schema. */
export interface AuthUser {
  id: string;
  role: UserRole;
}

export interface LoginCredentials {
  mobile: string;
  password: string;
}

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  isMockAuthEnabled: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthUser>;
  logout: () => void;
}
