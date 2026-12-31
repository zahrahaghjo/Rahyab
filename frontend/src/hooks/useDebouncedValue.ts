import { useCallback, useEffect, useRef, useState } from 'react';

export function useDebouncedValue<T>(value: T, delayMs: number) {
  const [debounced, setDebounced] = useState(value);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    timerRef.current = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timerRef.current);
  }, [value, delayMs]);

  const setImmediately = useCallback((next: T) => {
    window.clearTimeout(timerRef.current);
    setDebounced(next);
  }, []);

  return [debounced, setImmediately] as const;
}
