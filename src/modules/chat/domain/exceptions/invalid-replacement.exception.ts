import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

/** Only a question of the same conversation can be rewritten. */
export class InvalidReplacementException extends DomainException {
  constructor() {
    super(
      'Only a question of this conversation can be rewritten',
      'CHAT_INVALID_REPLACEMENT',
      400,
    );
  }
}
