const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

export function resolveApiBaseUrl(
  configured = import.meta.env.VITE_API_BASE_URL ??
    'http://localhost:8000/api/v1',
  pageHost = typeof window === 'undefined'
    ? undefined
    : window.location.hostname,
): string {
  if (!pageHost) return configured;

  try {
    const url = new URL(configured);
    if (LOOPBACK_HOSTS.has(url.hostname) && LOOPBACK_HOSTS.has(pageHost)) {
      url.hostname = pageHost;
    }
    return url.href.replace(/\/$/, '');
  } catch {
    return configured;
  }
}
