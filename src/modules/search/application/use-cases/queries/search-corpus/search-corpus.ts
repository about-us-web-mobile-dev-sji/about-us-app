import type { UUID } from 'node:crypto';
import type { AiChatReference } from '../../../../../chat/application/gateways/i-ai-chat.gateway.js';
import { Ressource } from '../../../../../mediatheque/domain/entities/ressource.entity.js';
import type { MediaRepository } from '../../../../../mediatheque/domain/repositories/i-media.repository.js';
import type { ReadableSpacesResolver } from '../../../../../spaces/application/services/readable-spaces.resolver.js';
import type { GlobalRole } from '../../../../../user/domain/enum/global-role.enum.js';
import type { PassageSearchGateway } from '../../../gateways/i-passage-search.gateway.js';

export interface SearchCorpusInput {
  query: string;
  espaceId?: UUID;
  categorie?: string;
  limit?: number;
}

export interface DocumentHit {
  id: UUID;
  nom: string;
  url: string;
  version: string;
  categorie: string;
  typeFichier: string;
  espaceId: UUID;
  createdAt: Date;
}

export interface SearchCorpusOutput {
  documents: DocumentHit[];
  passages: AiChatReference[];
}

/**
 * Direct search in the corpus, independent from the chat (cahier des charges §4.4):
 * documents by name and passages by hybrid search, both limited to the spaces the
 * user may read (its spaces and their ancestors).
 */
export class SearchCorpus {
  constructor(
    private readonly scope: ReadableSpacesResolver,
    private readonly medias: MediaRepository,
    private readonly passages: PassageSearchGateway,
  ) {}

  async handle(
    actor: { id: UUID; globalRole: GlobalRole },
    input: SearchCorpusInput,
  ): Promise<SearchCorpusOutput> {
    const query = input.query.trim();
    const readable = await this.scope.resolve(actor.id, actor.globalRole);
    const espaceIds = input.espaceId
      ? readable.filter((id) => id === input.espaceId)
      : readable;
    if (!query || espaceIds.length === 0) return { documents: [], passages: [] };

    const limit = Math.min(20, Math.max(1, input.limit ?? 10));
    const [documents, passages] = await Promise.all([
      this.medias.searchInEspaces(espaceIds, query, { categorie: input.categorie, limit }),
      this.passages.search({ query, allowedEspaceIds: espaceIds, espaceId: input.espaceId, limit }),
    ]);

    return {
      documents: documents
        .filter((media): media is Ressource => media instanceof Ressource)
        .map((media) => {
          const p = media.toPrimitives();
          return {
            id: p.id!,
            nom: p.nom,
            url: p.url,
            version: p.version,
            categorie: p.categorie,
            typeFichier: p.typeFichier,
            espaceId: p.espaceId,
            createdAt: p.createdAt,
          };
        }),
      // Defensive: never return a passage outside the scope, whatever the AI service says.
      passages: passages.filter((passage) => espaceIds.includes(passage.espaceId)),
    };
  }
}
