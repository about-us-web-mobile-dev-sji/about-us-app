import type { UUID } from 'node:crypto';

export const AI_INDEXER = Symbol('AI_INDEXER');

export interface AiResourceIndexRequest {
  resourceId: UUID;
  espaceId: UUID;
  nom: string;
  url: string;
  version: number;
  mimeType: string;
}

export interface AiIndexerGateway {
  notifyResource(request: AiResourceIndexRequest): Promise<void>;
  /** Removes every passage of the resource from the RAG index. Idempotent. */
  removeResource(resourceId: UUID): Promise<void>;
}
