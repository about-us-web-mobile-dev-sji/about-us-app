import type { UUID } from 'node:crypto';
import type { Conversation } from '../../../../domain/entities/conversation.js';
import { ConversationNotFoundException } from '../../../../domain/exceptions/conversation-not-found.exception.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';

/** Finds one of the actor's conversations; another user's one is "not found". */
export async function ownConversation(
  conversations: ConversationRepository,
  actorId: UUID,
  conversationId: UUID,
): Promise<Conversation> {
  const conversation = await conversations.findById(conversationId);
  if (!conversation || conversation.userId !== actorId)
    throw new ConversationNotFoundException();
  return conversation;
}

/** Renames one of the actor's conversations; its place in the list does not change. */
export class RenameConversation {
  constructor(private readonly conversations: ConversationRepository) {}

  async handle(
    actorId: UUID,
    conversationId: UUID,
    title: string,
  ): Promise<Conversation> {
    const conversation = await ownConversation(
      this.conversations,
      actorId,
      conversationId,
    );
    return this.conversations.rename(
      conversation.id,
      title.replace(/\s+/g, ' ').trim(),
    );
  }
}
