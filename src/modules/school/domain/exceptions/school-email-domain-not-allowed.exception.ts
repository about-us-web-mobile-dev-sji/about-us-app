import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

/** The email's domain is not one of the school's allowed Google Workspace domains (§4.6). */
export class SchoolEmailDomainNotAllowedException extends DomainException {
  constructor() {
    super(
      "This email's domain is not allowed in this school",
      'SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED',
      422,
    );
  }
}
