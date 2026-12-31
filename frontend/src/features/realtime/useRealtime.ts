import { useEffect, useRef } from 'react';

import { realtimeConnection } from '../../api/realtime';
import type { RealtimeEvent } from '../../api/realtime';

export function useRealtimeEvent(listener: (event: RealtimeEvent) => void) {
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  }, [listener]);
  useEffect(() => {
    return realtimeConnection.subscribe((event) => {
      listenerRef.current(event);
    });
  }, []);
}

export function useRealtimeResync(listener: () => void) {
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  }, [listener]);
  useEffect(() => {
    return realtimeConnection.onResync(() => {
      listenerRef.current();
    });
  }, []);
}
