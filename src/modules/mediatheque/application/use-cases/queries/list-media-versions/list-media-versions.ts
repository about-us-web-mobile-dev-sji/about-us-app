import type { UUID } from 'node:crypto';
import type { MediaVersion } from '../../../../domain/entities/media-version.js';
import { MediaNotFoundException } from '../../../../domain/exceptions/media-not-found.exception.js';
import type { MediaVersionRepository } from '../../../../domain/repositories/i-media-version.repository.js';
import type { MediaRepository } from '../../../../domain/repositories/i-media.repository.js';

export interface MediaVersionsOutput {
  current: { version: string; nom: string; url: string; taille: number; createdAt: Date };
  previous: MediaVersion[];
}

/** Current version of a document and its previous versions, newest first. */
export class ListMediaVersions {
  constructor(
    private readonly medias: MediaRepository,
    private readonly versions: MediaVersionRepository,
  ) {}

  async handle(id: UUID): Promise<MediaVersionsOutput> {
    const media = await this.medias.findById(id);
    if (!media) throw new MediaNotFoundException();
    const p = media.toPrimitives();
    return {
      current: { version: p.version, nom: p.nom, url: p.url, taille: p.taille, createdAt: p.createdAt },
      previous: await this.versions.listByMedia(id),
    };
  }
}
