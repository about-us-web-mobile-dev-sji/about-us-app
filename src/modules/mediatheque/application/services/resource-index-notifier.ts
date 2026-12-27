import { Logger } from '@nestjs/common';
import { Ressource } from '../../domain/entities/ressource.entity.js';
import type { MediaAggregate } from '../../domain/repositories/i-media.repository.js';
import type { AiIndexerGateway } from '../gateways/i-ai-indexer.gateway.js';

export class ResourceIndexNotifier {
  private readonly logger = new Logger(ResourceIndexNotifier.name);

  constructor(private readonly aiIndexer: AiIndexerGateway) {}

  async notifyNewDocument(media: MediaAggregate): Promise<void> {
    // Le service IA exige un espaceId (UUID) : seules les Ressource d'un espace sont indexées.
    if (!(media instanceof Ressource)) return;

    const p = media.toPrimitives();
    if (!p.id || !p.espaceId) return;

    try {
      await this.aiIndexer.notifyResource({
        resourceId: p.id,
        espaceId: p.espaceId,
        url: p.url,
        version: parseVersion(p.version),
        mimeType: p.typeFichier,
      });
    } catch (error) {
      // Le document est déjà persisté : ne pas faire échouer l'import de l'utilisateur.
      this.logger.error(
        `Failed to notify AI service for resource ${p.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function parseVersion(value: string): number {
  const parsed = Number(value?.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
}
