export type AuthTokenSource = 'mock' | 'backend';

export interface StoredAuthToken {
  source: AuthTokenSource;
  value: string;
}

const AUTH_TOKEN_KEY = 'rahyab.auth-token';

export function readStoredAuthToken(): StoredAuthToken | null {
  try {
    const storedValue = window.sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (!storedValue) return null;

    const parsed: unknown = JSON.parse(storedValue);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('source' in parsed) ||
      !('value' in parsed) ||
      (parsed.source !== 'mock' && parsed.source !== 'backend') ||
      typeof parsed.value !== 'string' ||
      parsed.value.length === 0
    ) {
      return null;
    }

    return { source: parsed.source, value: parsed.value };
  } catch {
    return null;
  }
}

export function storeAuthToken(token: StoredAuthToken): void {
  window.sessionStorage.setItem(AUTH_TOKEN_KEY, JSON.stringify(token));
}

export function clearStoredAuthToken(): void {
  try {
    window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // Keep logout available if the browser blocks storage access.
  }
}
