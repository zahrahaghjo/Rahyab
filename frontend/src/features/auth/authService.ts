import { loginWithBackend } from '../../api/auth.api';
import { isMockAuthEnabled } from './authConfig';
import { loginWithMockCredentials, restoreMockUser } from './mockAuthService';
import type { StoredAuthToken } from './tokenStorage';
import type { AuthUser, LoginCredentials } from './types';

export interface AuthSessionResult {
  token: StoredAuthToken;
  user: AuthUser;
}

export async function authenticate(
  credentials: LoginCredentials,
): Promise<AuthSessionResult> {
  if (!isMockAuthEnabled) {
    await loginWithBackend();
  }

  const result = await loginWithMockCredentials(
    credentials.mobile,
    credentials.password,
  );

  if (!result) {
    throw new Error('شماره موبایل یا رمز عبور درست نیست.');
  }

  return {
    token: { source: 'mock', value: result.token },
    user: result.user,
  };
}

export function restoreAuthUser(token: StoredAuthToken): AuthUser | null {
  if (token.source !== 'mock' || !isMockAuthEnabled) return null;
  return restoreMockUser(token.value);
}
