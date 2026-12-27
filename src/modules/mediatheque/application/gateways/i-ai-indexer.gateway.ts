import type { UUID } from 'node:crypto';

export const AI_INDEXER = Symbol('AI_INDEXER');

export interface AiResourceIndexRequest {
  resourceId: UUID;
  espaceId: UUID;
  url: string;
  version: number;
  mimeType: string;
}

export interface AiIndexerGateway {
  notifyResource(request: AiResourceIndexRequest): Promise<void>;
}
