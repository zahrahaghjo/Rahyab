export type UserRole = 'passenger' | 'agent' | 'admin';

export interface AuthUser {
  id: string;
  username: string;
  role: UserRole;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface LoginResponse {
  expires_in: number;
  user: AuthUser;
}

export type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
}
