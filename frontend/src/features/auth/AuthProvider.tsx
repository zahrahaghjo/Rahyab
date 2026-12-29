import { useCallback, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import {
  useGetMeQuery,
  useLoginMutation,
  useLogoutMutation,
} from '../../api/authApi';
import { baseApi } from '../../api/baseApi';
import { useAppDispatch, useAppSelector } from '../../app/hooks';
import { AuthContext } from './authContext';
import {
  selectAuthStatus,
  selectAuthUser,
  sessionCleared,
  sessionResolved,
} from './authSlice';
import { setUnauthorizedHandler } from './sessionEvents';
import type { LoginCredentials, AuthUser } from './types';

export function AuthProvider({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectAuthUser);
  const status = useAppSelector(selectAuthStatus);
  const meQuery = useGetMeQuery();
  const [loginRequest, loginState] = useLoginMutation();
  const [logoutRequest, logoutState] = useLogoutMutation();

  useEffect(() => {
    // The /auth/me query only owns the initial session check. A login (or
    // another auth transition) may resolve while that request is in flight.
    // Do not let its stale result replace the newer auth state.
    if (status !== 'checking') return;

    if (meQuery.isSuccess) dispatch(sessionResolved(meQuery.data));
    else if (meQuery.isError) dispatch(sessionResolved(null));
  }, [dispatch, meQuery.data, meQuery.isError, meQuery.isSuccess, status]);

  useEffect(() => {
    return setUnauthorizedHandler(() => {
      dispatch(sessionCleared());
      dispatch(baseApi.util.resetApiState());
    });
  }, [dispatch]);

  const login = useCallback(
    async (credentials: LoginCredentials): Promise<AuthUser> => {
      const response = await loginRequest(credentials).unwrap();
      dispatch(sessionResolved(response.user));
      return response.user;
    },
    [dispatch, loginRequest],
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest().unwrap();
    } catch {
      // Clear local state even when the server logout request fails.
    } finally {
      dispatch(sessionCleared());
      dispatch(baseApi.util.resetApiState());
    }
  }, [dispatch, logoutRequest]);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === 'authenticated' && user !== null,
      isLoading: status === 'checking',
      isLoggingIn: loginState.isLoading,
      isLoggingOut: logoutState.isLoading,
      login,
      logout,
    }),
    [user, status, loginState.isLoading, logoutState.isLoading, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
