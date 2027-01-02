import { Ressource } from '../../../../domain/entities/ressource.entity.js';
import { MediaNotFoundException } from '../../../../domain/exceptions/media-not-found.exception.js';
import type { MediaRepository } from '../../../../domain/repositories/i-media.repository.js';
import type { AiIndexerGateway } from '../../../gateways/i-ai-indexer.gateway.js';
import type { DeleteMediaInput } from './delete-media.input.js';

/**
 * Logical deletion (cahier des charges §4.1): the row is marked deleted and
 * disappears from every query; the stored file is kept for history.
 * A resource of a space is first removed from the RAG index, so it can no
 * longer feed new answers (§9). If that fails, nothing is deleted.
 */
export class DeleteMedia {
  constructor(
    private readonly aiIndexer: AiIndexerGateway,
    private readonly medias: MediaRepository,
  ) {}

  async handle(input: DeleteMediaInput): Promise<void> {
    const media = await this.medias.findById(input.id);
    if (!media) throw new MediaNotFoundException();

    if (media instanceof Ressource) {
      await this.aiIndexer.removeResource(input.id);
    }
    await this.medias.softDeleteById(input.id);
  }
}
