import { DomainException } from '../../../../shared/domain/exceptions/domain.exception.js';

/** The same file already exists in this space (same SHA-256). */
export class DuplicateMediaException extends DomainException {
  constructor(existing: { id: string; nom: string }) {
    super(`This file already exists in the space: ${existing.nom}`, 'MEDIA_DUPLICATE', 409, existing);
  }
}

/** The antivirus found a threat: the file is not stored. */
export class InfectedMediaException extends DomainException {
  constructor(signature: string) {
    super(`The file was rejected by the antivirus (${signature})`, 'MEDIA_INFECTED', 422, { signature });
  }
}

/** The antivirus is configured but unreachable: nothing is stored without a scan. */
export class VirusScanUnavailableException extends DomainException {
  constructor() {
    super('The antivirus is unavailable, try again later', 'VIRUS_SCAN_UNAVAILABLE', 503);
  }
}
