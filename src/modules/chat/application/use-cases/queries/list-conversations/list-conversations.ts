import type { UUID } from 'node:crypto';
import type { PaginatedResult } from '../../../../../../shared/domain/pagination.js';
import type { Conversation } from '../../../../domain/entities/conversation.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';

/** The actor's own conversations, most recent first. */
export class ListConversations {
  constructor(private readonly conversations: ConversationRepository) {}

  handle(actorId: UUID, page = 1, limit = 20): Promise<PaginatedResult<Conversation>> {
    return this.conversations.listByUser(actorId, {
      page: Math.max(1, page),
      limit: Math.min(100, Math.max(1, limit)),
    });
  }
}
