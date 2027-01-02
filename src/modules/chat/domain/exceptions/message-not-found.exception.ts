import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

export class MessageNotFoundException extends DomainException {
  constructor() {
    super('Message not found', 'CHAT_MESSAGE_NOT_FOUND', 404);
  }
}
