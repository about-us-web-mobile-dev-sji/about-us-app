/**
 * Origins allowed to call the API from a browser with cookies (CORS).
 * - the web portal (AUTH_WEB_ORIGIN) and any extra origin in CORS_ORIGINS (comma-separated);
 * - outside production, any http://localhost:<port> and http://127.0.0.1:<port> for development;
 * - requests without Origin (mobile app, server-to-server, curl) are not browser requests: allowed.
 * The "null" origin (sandboxed iframes, file://) is refused.
 */
export function corsOriginAllowed(
  origin: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (origin === undefined) return true;
  const allowed = new Set(
    [env.AUTH_WEB_ORIGIN || 'http://localhost:4200', ...(env.CORS_ORIGINS ?? '').split(',')]
      .map((value) => normalize(value))
      .filter((value): value is string => Boolean(value)),
  );
  if (allowed.has(normalize(origin) ?? '')) return true;
  return env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function normalize(value: string): string | null {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}
