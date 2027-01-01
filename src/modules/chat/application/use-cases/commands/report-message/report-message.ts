import type { UUID } from 'node:crypto';
import type { ConversationMessage } from '../../../../domain/entities/conversation.js';
import { DomainException } from '../../../../../../shared/domain/exceptions/domain.exception.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';
import { ownMessage } from '../set-message-saved/set-message-saved.js';

/** Reports an incorrect answer (cahier des charges §4.2). Only answers can be reported. */
export class ReportMessage {
  constructor(private readonly conversations: ConversationRepository) {}

  async handle(actorId: UUID, messageId: UUID, reason: string): Promise<ConversationMessage> {
    const message = await ownMessage(this.conversations, actorId, messageId);
    if (message.role !== 'model') {
      throw new DomainException('Only an answer can be reported', 'CHAT_REPORT_NOT_AN_ANSWER', 422);
    }
    return this.conversations.saveMessage({
      ...message,
      reportedAt: new Date(),
      reportReason: reason.trim(),
    });
  }
}
