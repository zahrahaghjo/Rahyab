import { useState } from 'react';

const PREFIX = 'rahyab:draft';

function storageKey(accountId: string | undefined, scope: string) {
  return `${PREFIX}:${accountId ?? 'anonymous'}:${scope}`;
}

function readDraft(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in private mode. Keep the in-memory draft.
  }
}

export function useScopedDraft(accountId: string | undefined, scope: string) {
  const key = storageKey(accountId, scope);
  const [override, setOverride] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const value = override?.key === key ? override.value : readDraft(key);

  function update(next: string) {
    writeDraft(key, next);
    setOverride({ key, value: next });
  }

  function clear() {
    writeDraft(key, '');
    setOverride({ key, value: '' });
  }

  return [value, update, clear] as const;
}
