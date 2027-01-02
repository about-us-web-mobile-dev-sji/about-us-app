import type { UUID } from 'node:crypto';
import type { ConversationMessage } from '../../../../domain/entities/conversation.js';
import { MessageNotFoundException } from '../../../../domain/exceptions/message-not-found.exception.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';

/** Finds one of the actor's messages; another user's message is "not found". */
export async function ownMessage(
  conversations: ConversationRepository,
  actorId: UUID,
  messageId: UUID,
): Promise<ConversationMessage> {
  const message = await conversations.findMessage(messageId);
  const conversation = message ? await conversations.findById(message.conversationId) : null;
  if (!message || !conversation || conversation.userId !== actorId) throw new MessageNotFoundException();
  return message;
}

/** Saves (bookmarks) or un-saves an answer (cahier des charges §4.2). */
export class SetMessageSaved {
  constructor(private readonly conversations: ConversationRepository) {}

  async handle(actorId: UUID, messageId: UUID, saved: boolean): Promise<ConversationMessage> {
    const message = await ownMessage(this.conversations, actorId, messageId);
    return this.conversations.saveMessage({ ...message, saved });
  }
}
