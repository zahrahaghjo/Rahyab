import { useCallback, useMemo, useState, type ReactNode } from 'react';

import { baseApi } from '../../api/baseApi';
import { useAppDispatch } from '../../app/hooks';
import { AuthContext } from './context';
import { isMockAuthEnabled } from './authConfig';
import { authenticate, restoreAuthUser } from './authService';
import {
  clearStoredAuthToken,
  readStoredAuthToken,
  storeAuthToken,
} from './tokenStorage';
import type { AuthStatus, AuthUser, LoginCredentials } from './types';

interface AuthProviderProps {
  children: ReactNode;
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
}

function restoreInitialAuthState(): AuthState {
  const storedToken = readStoredAuthToken();

  if (!storedToken) return { status: 'anonymous', user: null };
  if (storedToken.source === 'backend') {
    return { status: 'unverified', user: null };
  }

  const user = restoreAuthUser(storedToken);
  if (user) return { status: 'authenticated', user };

  clearStoredAuthToken();
  return { status: 'anonymous', user: null };
}

export function AuthProvider({ children }: AuthProviderProps) {
  const dispatch = useAppDispatch();
  const [authState, setAuthState] = useState<AuthState>(
    restoreInitialAuthState,
  );
  const { status, user } = authState;

  const login = useCallback(
    async (credentials: LoginCredentials): Promise<AuthUser> => {
      setAuthState({ status: 'authenticating', user: null });

      try {
        const session = await authenticate(credentials);
        storeAuthToken(session.token);
        dispatch(baseApi.util.resetApiState());
        setAuthState({ status: 'authenticated', user: session.user });
        return session.user;
      } catch (error) {
        setAuthState({ status: 'anonymous', user: null });
        throw error;
      }
    },
    [dispatch],
  );

  const logout = useCallback(() => {
    clearStoredAuthToken();
    dispatch(baseApi.util.resetApiState());
    setAuthState({ status: 'anonymous', user: null });
  }, [dispatch]);

  const value = useMemo(
    () => ({ status, user, isMockAuthEnabled, login, logout }),
    [status, user, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
