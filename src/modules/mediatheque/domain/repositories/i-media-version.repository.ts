import type { UUID } from 'node:crypto';
import type { MediaVersion } from '../entities/media-version.js';

export const MEDIA_VERSION_REPOSITORY = Symbol('MEDIA_VERSION_REPOSITORY');

export interface MediaVersionRepository {
  save(version: MediaVersion): Promise<MediaVersion>;
  /** Previous versions of a media, newest first. */
  listByMedia(mediaId: UUID): Promise<MediaVersion[]>;
}
