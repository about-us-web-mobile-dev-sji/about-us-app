import { MembershipStatus } from '../../domain/enums/membership-status.enum.js';
import { SchoolStatus } from '../../domain/enums/school-status.enum.js';
import type { SchoolMembershipRepository } from '../../domain/repositories/i-school-membership.repository.js';
import type { SchoolRepository } from '../../domain/repositories/i-school.repository.js';

/** School statuses whose content stays readable (a BLOCKED school is read-only). */
const READABLE_SCHOOL_STATUSES = new Set([SchoolStatus.ACTIVE, SchoolStatus.BLOCKED]);

/**
 * What other modules may ask the School module about a user's attachment.
 * Only an ACTIVE membership counts: a suspended or revoked member reads nothing.
 */
export class SchoolAccessService {
  constructor(
    private readonly memberships: SchoolMembershipRepository,
    private readonly schools: SchoolRepository,
  ) {}

  /** Schools whose content the user may read: ACTIVE membership, school ACTIVE or BLOCKED. */
  async readableSchoolIds(userId: string): Promise<Set<string>> {
    const memberships = await this.memberships.findActiveByUser(userId);
    if (memberships.length === 0) return new Set();
    const schools = await this.schools.findByIds(memberships.map((m) => m.schoolId));
    return new Set(
      schools
        .filter((school) => READABLE_SCHOOL_STATUSES.has(school.status))
        .map((school) => school.id as string),
    );
  }

  /** True when the user is the ACTIVE administrator of the school. */
  async isSchoolAdmin(userId: string, schoolId: string): Promise<boolean> {
    const membership = await this.memberships.findBySchoolAndUser(schoolId, userId);
    return membership?.status === MembershipStatus.ACTIVE && membership.isAdmin;
  }

  /** Schools the user administers (ACTIVE admin membership). */
  async administeredSchoolIds(userId: string): Promise<string[]> {
    const memberships = await this.memberships.findActiveByUser(userId);
    return memberships.filter((m) => m.isAdmin).map((m) => m.schoolId);
  }

  /** True when the user holds an ACTIVE membership in the school. */
  async isActiveMember(userId: string, schoolId: string): Promise<boolean> {
    const membership = await this.memberships.findBySchoolAndUser(schoolId, userId);
    return membership?.status === MembershipStatus.ACTIVE;
  }
}
