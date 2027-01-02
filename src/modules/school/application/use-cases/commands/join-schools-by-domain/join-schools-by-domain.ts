import type { EventEmitter2 } from '@nestjs/event-emitter';
import { SchoolMembership } from '../../../../domain/entities/school-membership.entity.js';
import { SchoolRole } from '../../../../domain/enums/school-role.enum.js';
import { SchoolStatus } from '../../../../domain/enums/school-status.enum.js';
import type { SchoolMembershipRepository } from '../../../../domain/repositories/i-school-membership.repository.js';
import type { SchoolRepository } from '../../../../domain/repositories/i-school.repository.js';
import {
  SCHOOL_MEMBER_JOINED,
  SchoolMemberJoinedEvent,
} from '../../../events/school-member-joined.event.js';

/**
 * A person whose address belongs to a school's allowed domains may sign up alone:
 * once the account exists, it joins every ACTIVE school that admits its domain, as
 * a member (then the root space, through SCHOOL_MEMBER_JOINED). An existing
 * membership, whatever its status (suspended, revoked), is left as it is.
 */
export class JoinSchoolsByDomainUseCase {
  constructor(
    private readonly schools: SchoolRepository,
    private readonly memberships: SchoolMembershipRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** Schools whose allowed domains admit this address (sign-up rule). */
  async schoolsAdmitting(email: string) {
    const all = await this.schools.findAll();
    return all.filter(
      (school) =>
        school.status === SchoolStatus.ACTIVE && school.admitsByDomain(email),
    );
  }

  async handle(input: { userId: string; email: string }): Promise<string[]> {
    const joined: string[] = [];
    for (const school of await this.schoolsAdmitting(input.email)) {
      const schoolId = school.id as string;
      if (await this.memberships.findBySchoolAndUser(schoolId, input.userId))
        continue;
      await this.memberships.save(
        SchoolMembership.create({
          schoolId,
          userId: input.userId,
          role: SchoolRole.MEMBER,
          // Nobody let them in: the domain did. The member itself is recorded.
          grantedBy: input.userId,
        }),
      );
      this.eventEmitter.emit(
        SCHOOL_MEMBER_JOINED,
        new SchoolMemberJoinedEvent(schoolId, input.userId, input.userId),
      );
      joined.push(schoolId);
    }
    return joined;
  }
}
