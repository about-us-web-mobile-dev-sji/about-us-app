import { json, urlencoded } from 'express';

/** Routes that carry a whole file as base64 (~20 Mo raw) in their JSON body. */
export const LARGE_BODY_ROUTES = ['/mediatheque/import-local', '/mediatheque/:id/replace'];
export const LARGE_BODY_LIMIT = '28mb';
export const DEFAULT_BODY_LIMIT = '1mb';

/**
 * Large bodies only where a file is expected; every other route keeps a small
 * limit, so a client cannot make the API parse 28 Mo of JSON anywhere.
 * body-parser skips a body that was already parsed, so the order matters.
 */
export function registerBodyParsers(app: { use(...handlers: unknown[]): unknown }): void {
  app.use(LARGE_BODY_ROUTES, json({ limit: LARGE_BODY_LIMIT }));
  app.use(json({ limit: DEFAULT_BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: DEFAULT_BODY_LIMIT }));
}
