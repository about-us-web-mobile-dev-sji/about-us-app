import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route (or a whole controller) as reachable without an access token.
 * Every other route is protected by the global AuthGuard: forgetting a guard
 * can no longer expose a route.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
