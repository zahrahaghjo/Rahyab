import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { baseApi } from '../../api/baseApi';
import { realtimeConnection } from '../../api/realtime';
import { useAppDispatch } from '../../app/hooks';
import { useAuth } from '../auth';

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!isAuthenticated) {
      realtimeConnection.stop();
      return;
    }
    realtimeConnection.start();
    return () => {
      realtimeConnection.stop();
    };
  }, [isAuthenticated, user?.id]);

  useEffect(
    () =>
      realtimeConnection.onResync(() => {
        dispatch(baseApi.util.invalidateTags(['Case', 'Message']));
      }),
    [dispatch],
  );

  return <>{children}</>;
}
