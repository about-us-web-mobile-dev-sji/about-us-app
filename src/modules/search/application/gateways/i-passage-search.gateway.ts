import type { UUID } from 'node:crypto';
import type { AiChatReference } from '../../../chat/application/gateways/i-ai-chat.gateway.js';

export const PASSAGE_SEARCH = Symbol('PASSAGE_SEARCH');

export interface PassageSearchRequest {
  query: string;
  allowedEspaceIds: UUID[];
  espaceId?: UUID;
  limit: number;
}

export interface PassageSearchGateway {
  /** Hybrid (lexical + vector) search in the AI service, restricted to the given spaces. */
  search(request: PassageSearchRequest): Promise<AiChatReference[]>;
}
