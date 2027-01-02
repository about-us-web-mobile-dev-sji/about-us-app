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

/**
 * Processing state of a document (cahier des charges §3.1):
 * pending, processing (download, OCR, chunking, embedding), indexed,
 * failed, deleted, or unknown (never received, or AI service unreachable).
 */
export type IndexingState =
  | 'pending'
  | 'processing'
  | 'indexed'
  | 'failed'
  | 'deleted'
  | 'unknown';

export interface IndexingStatus {
  status: IndexingState;
  version?: number | null;
  attempts?: number;
  error?: string | null;
}

export interface AiIndexerGateway {
  notifyResource(request: AiResourceIndexRequest): Promise<void>;
  /** Removes every passage of the resource from the RAG index. Idempotent. */
  removeResource(resourceId: UUID): Promise<void>;
  /** Processing state of each resource; never throws (unknown when unreachable). */
  statuses(resourceIds: UUID[]): Promise<Map<UUID, IndexingStatus>>;
}
