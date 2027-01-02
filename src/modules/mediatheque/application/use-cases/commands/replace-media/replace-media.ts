import { randomUUID, type UUID } from 'node:crypto';
import { Ressource } from '../../../../domain/entities/ressource.entity.js';
import type { MediaCategorie } from '../../../../domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from '../../../../domain/exceptions/invalid-media.exception.js';
import { MediaNotFoundException } from '../../../../domain/exceptions/media-not-found.exception.js';
import type { MediaVersionRepository } from '../../../../domain/repositories/i-media-version.repository.js';
import type { MediaRepository } from '../../../../domain/repositories/i-media.repository.js';
import type { MediaPersistenceService } from '../../../services/media-persistence.service.js';
import type { ResourceIndexNotifier } from '../../../services/resource-index-notifier.js';

export interface ReplaceMediaInput {
  id: UUID;
  actorId: UUID;
  nom?: string;
  categorie: MediaCategorie;
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export interface ReplaceMediaOutput {
  id: UUID;
  nom: string;
  url: string;
  version: string;
  previousVersion: string;
}

/**
 * Replaces a document of a space by a new version (cahier des charges §4.1):
 * same id, version + 1, previous version kept in the history. The AI service
 * indexes the new version; the chat only uses the latest indexed one.
 */
export class ReplaceMedia {
  constructor(
    private readonly medias: MediaRepository,
    private readonly versions: MediaVersionRepository,
    private readonly persistence: MediaPersistenceService,
    private readonly notifier: ResourceIndexNotifier,
  ) {}

  async handle(input: ReplaceMediaInput): Promise<ReplaceMediaOutput> {
    const media = await this.medias.findById(input.id);
    if (!media) throw new MediaNotFoundException();
    if (!(media instanceof Ressource)) {
      throw new InvalidMediaException('Only a document of a space can be replaced');
    }

    const raw = input.contentBase64?.trim() ?? '';
    const body = Buffer.from(raw.includes(',') ? raw.split(',').pop()! : raw, 'base64');
    const previous = media.toPrimitives();

    const stored = await this.persistence.store({
      nom: input.nom?.trim() || previous.nom,
      categorie: input.categorie,
      mimeType: input.mimeType,
      fileName: input.fileName,
      body,
      espaceId: previous.espaceId,
    }, { replacing: previous.id });

    await this.versions.save({
      id: randomUUID(),
      mediaId: previous.id!,
      version: previous.version,
      nom: previous.nom,
      url: previous.url,
      taille: previous.taille,
      typeFichier: previous.typeFichier,
      categorie: previous.categorie,
      storageKey: previous.storageKey,
      createdAt: previous.createdAt,
      replacedAt: new Date(),
      replacedBy: input.actorId,
    });

    media.replaceFile(stored);
    const saved = await this.medias.save(media);
    await this.notifier.notifyNewDocument(saved);

    const p = saved.toPrimitives();
    return { id: p.id!, nom: p.nom, url: p.url, version: p.version, previousVersion: previous.version };
  }
}
