import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

export class MediaAccessForbiddenException extends DomainException {
  constructor() {
    super('You cannot access the media of this space', 'MEDIA_ACCESS_FORBIDDEN', 403);
  }
}
