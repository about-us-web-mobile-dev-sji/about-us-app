import type { UUID } from 'node:crypto';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';
import { ownConversation } from '../rename-conversation/rename-conversation.js';

/**
 * Deletes one of the actor's conversations. It disappears for its owner, but an
 * answer reported in it stays in the platform's follow-up (§4.5).
 */
export class DeleteConversation {
  constructor(private readonly conversations: ConversationRepository) {}

  async handle(actorId: UUID, conversationId: UUID): Promise<void> {
    const conversation = await ownConversation(
      this.conversations,
      actorId,
      conversationId,
    );
    await this.conversations.delete(conversation.id);
  }
}
