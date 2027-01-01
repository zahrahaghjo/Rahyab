import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Toaster } from '@yusufceng1z/ding-react';

import { baseApi } from '../../api/baseApi';
import { realtimeConnection } from '../../api/realtime';
import { useAppDispatch } from '../../app/hooks';
import { useAuth } from '../auth';
import { useCaseNotifications } from './useCaseNotifications';
import { useRealtimeEvent } from './useRealtime';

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

  useRealtimeEvent((event) => {
    if (
      event.event_type === 'case.assignment_changed' &&
      user &&
      event.assigned_agent?.id === user.id &&
      event.previous_assigned_agent_id !== user.id
    ) {
      dispatch(
        baseApi.util.invalidateTags([{ type: 'Case', id: 'LIST' }]),
      );
    }
  });

  useCaseNotifications(user);

  return (
    <>
      {children}
      <Toaster
        position="bottom-center"
        theme="light"
        labels={{ region: 'اعلان‌ها', dismiss: 'بستن اعلان' }}
      />
    </>
  );
}
