import type { SchoolRepository } from '../../../../domain/repositories/i-school.repository.js';
import { InvalidSchoolException } from '../../../../domain/exceptions/invalid-school.exception.js';
import { SchoolNameAlreadyExistsException } from '../../../../domain/exceptions/school-name-already-exists.exception.js';
import { SchoolNotFoundException } from '../../../../domain/exceptions/school-not-found.exception.js';
import { toSchoolOutput } from '../../school.output.js';
import type { UpdateSchoolInput } from './update-school.input.js';
import type { UpdateSchoolOutput } from './update-school.output.js';
import type { UUID } from 'node:crypto';
import type { SchoolAuthorizationService } from '../../../services/school-authorization.service.js';
import type { UserEmailLookup } from '../../../services/school-access.service.js';
import { SchoolEmailDomainNotAllowedException } from '../../../../domain/exceptions/school-email-domain-not-allowed.exception.js';

export class UpdateSchoolUseCase {
  constructor(
    private readonly schools: SchoolRepository,
    private readonly authorization?: SchoolAuthorizationService,
    private readonly users?: UserEmailLookup,
  ) {}

  async handle(input: UpdateSchoolInput): Promise<UpdateSchoolOutput> {
    if (!input.schoolId?.trim()) {
      throw new InvalidSchoolException('School ID is required');
    }
    if (
      input.name === undefined &&
      input.phoneNumber === undefined &&
      input.email === undefined &&
      input.website === undefined &&
      input.logo === undefined &&
      input.allowedDomains === undefined
    ) {
      throw new InvalidSchoolException('At least one school field must be provided');
    }

    const school = await this.schools.findById(input.schoolId as UUID);
    if (!school) {
      throw new SchoolNotFoundException(input.schoolId);
    }
    await this.assertMayEdit(input);

    if (input.name !== undefined) {
      const normalizedName = input.name.trim();
      const duplicate = await this.schools.findByName(normalizedName);
      if (duplicate && duplicate.id !== school.id) {
        throw new SchoolNameAlreadyExistsException();
      }
    }

    school.updateDetails({
      name: input.name,
      phoneNumber: input.phoneNumber,
      email: input.email,
      website: input.website,
      logo: input.logo,
      allowedDomains: input.allowedDomains,
    });
    return { school: toSchoolOutput(await this.schools.save(school)) };
  }

  /**
   * The school administrator edits its own school, not a blocked one, and cannot
   * restrict the allowed domains so that its own address falls outside them
   * (it would lose access to the school).
   */
  private async assertMayEdit(input: UpdateSchoolInput): Promise<void> {
    const actor = input.actor;
    if (!actor || actor.platformAdmin) return;
    if (!this.authorization) throw new Error('UpdateSchoolUseCase needs SchoolAuthorizationService');
    await this.authorization.assertSchoolAdmin(actor, input.schoolId);
    await this.authorization.assertSchoolWritable(input.schoolId);
    const domains = input.allowedDomains?.map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
    if (domains && domains.length > 0) {
      const email = (await this.users?.authenticationProfile(actor.userId))?.email ?? '';
      const own = email.trim().toLowerCase().split('@').pop() ?? '';
      if (!domains.includes(own)) throw new SchoolEmailDomainNotAllowedException();
    }
  }
}
