import type { RevokeSchoolMemberInput } from './revoke-school-member.input.js';
import type { RevokeSchoolMemberOutput } from './revoke-school-member.output.js';
import type { SchoolMembershipRepository } from '../../../../domain/repositories/i-school-membership.repository.js';
import type { SchoolAuthorizationService } from '../../../services/school-authorization.service.js';
import { InvalidSchoolMembershipException } from '../../../../domain/exceptions/invalid-school-membership.exception.js';
import { SchoolMembershipNotFoundException } from '../../../../domain/exceptions/school-membership-not-found.exception.js';
import { toSchoolMembershipOutput } from '../../school.output.js';

export class RevokeSchoolMemberUseCase {
  constructor(
    private readonly memberships: SchoolMembershipRepository,
    private readonly authorization: SchoolAuthorizationService,
  ) {}

  async handle(input: RevokeSchoolMemberInput): Promise<RevokeSchoolMemberOutput> {
    if (!input.schoolId?.trim()) {
      throw new InvalidSchoolMembershipException('School ID is required');
    }
    if (!input.memberUserId?.trim()) {
      throw new InvalidSchoolMembershipException('Member user ID is required');
    }
    if (!input.performedBy?.trim()) {
      throw new InvalidSchoolMembershipException('PerformedBy is required');
    }

    const actor = { userId: input.performedBy, platformAdmin: input.platformAdmin };
    await this.authorization.assertSchoolAdmin(actor, input.schoolId);
    await this.authorization.assertSchoolWritable(input.schoolId);

    const targetMembership = await this.memberships.findBySchoolAndUser(
      input.schoolId,
      input.memberUserId,
    );
    this.authorization.assertCanManageTarget(actor, targetMembership);

    if (input.memberUserId === input.performedBy) {
      throw new InvalidSchoolMembershipException(
        'An administrator cannot revoke their own membership',
      );
    }

    if (!targetMembership) {
      throw new SchoolMembershipNotFoundException(
        input.schoolId,
        input.memberUserId,
      );
    }

    targetMembership.revoke(input.performedBy);

    const saved = await this.memberships.save(targetMembership);

    return { membership: toSchoolMembershipOutput(saved) };
  }
}
