/**
 * Decides whether the server may download a URL given by a user.
 * Throws InvalidMediaException when the target is not allowed.
 */
export interface UrlFetchPolicy {
  assertAllowed(url: URL): Promise<void>;
}
