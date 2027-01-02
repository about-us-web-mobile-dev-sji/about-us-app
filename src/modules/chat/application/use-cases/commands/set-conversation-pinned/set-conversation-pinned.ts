import type { UUID } from 'node:crypto';
import type { Conversation } from '../../../../domain/entities/conversation.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';
import { ownConversation } from '../rename-conversation/rename-conversation.js';

/** Pins a conversation at the top of the actor's list, or unpins it. */
export class SetConversationPinned {
  constructor(private readonly conversations: ConversationRepository) {}

  async handle(
    actorId: UUID,
    conversationId: UUID,
    pinned: boolean,
  ): Promise<Conversation> {
    const conversation = await ownConversation(
      this.conversations,
      actorId,
      conversationId,
    );
    if (Boolean(conversation.pinnedAt) === pinned) return conversation;
    return this.conversations.setPinned(conversation.id, pinned);
  }
}
