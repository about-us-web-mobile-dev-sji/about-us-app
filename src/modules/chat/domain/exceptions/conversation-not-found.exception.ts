import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

/** Also thrown for another user's conversation: its existence is not revealed. */
export class ConversationNotFoundException extends DomainException {
  constructor() {
    super('Conversation not found', 'CONVERSATION_NOT_FOUND', 404);
  }
}
