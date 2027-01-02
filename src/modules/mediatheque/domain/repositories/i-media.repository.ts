import type { UUID } from 'node:crypto';
import type { Media } from '../entities/media.entity.js';
import type { Ressource } from '../entities/ressource.entity.js';

export const MEDIA_REPOSITORY = Symbol('MEDIA_REPOSITORY');

export type MediaAggregate = Media | Ressource;

export interface MediaRepository {
  save(media: MediaAggregate): Promise<MediaAggregate>;
  findById(id: UUID): Promise<MediaAggregate | null>;
  findByStorageKey(storageKey: string): Promise<MediaAggregate | null>;
  /** A live resource of the space with this content hash, if any. */
  findBySha256InEspace(espaceId: UUID, sha256: string): Promise<MediaAggregate | null>;
  /** Resources of these spaces, most recent first, optionally filtered by a term. */
  findByEspaceIds(
    espaceIds: UUID[],
    search?: string,
  ): Promise<MediaAggregate[]>;
  /** Resources of several spaces whose name matches, most recent first. */
  searchInEspaces(
    espaceIds: UUID[],
    term: string,
    options?: { categorie?: string; limit?: number },
  ): Promise<MediaAggregate[]>;
  /** Marks the media deleted; it then disappears from every query. */
  softDeleteById(id: UUID): Promise<boolean>;
}
