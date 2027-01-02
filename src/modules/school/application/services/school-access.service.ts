import type { UUID } from 'node:crypto';
import { MembershipStatus } from '../../domain/enums/membership-status.enum.js';
import { SchoolStatus } from '../../domain/enums/school-status.enum.js';
import type { SchoolMembershipRepository } from '../../domain/repositories/i-school-membership.repository.js';
import type { SchoolRepository } from '../../domain/repositories/i-school.repository.js';

/** Only the email of a user is needed here. */
export interface UserEmailLookup {
  authenticationProfile(id: string): Promise<{ email: string } | null | undefined>;
}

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
    private readonly users?: UserEmailLookup,
  ) {}

  /**
   * Schools whose content the user may read: ACTIVE membership, school ACTIVE
   * or BLOCKED, and the user's email in the school's allowed domains (§4.6).
   */
  async readableSchoolIds(userId: string): Promise<Set<string>> {
    const memberships = await this.memberships.findActiveByUser(userId);
    if (memberships.length === 0) return new Set();
    const schools = await this.schools.findByIds(memberships.map((m) => m.schoolId));
    const email = (await this.users?.authenticationProfile(userId))?.email;
    // An external person admitted by an administrator is not cut by the domain rule.
    const outside = new Set(memberships.filter((m) => m.outsideDomains).map((m) => m.schoolId));
    return new Set(
      schools
        .filter((school) => READABLE_SCHOOL_STATUSES.has(school.status))
        .filter((school) => !email || school.acceptsEmail(email) || outside.has(school.id as string))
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

  /**
   * True when the content of the school may still be changed: only an ACTIVE school.
   * A BLOCKED school stays readable but read-only; other statuses are closed.
   */
  async isSchoolWritable(schoolId: string): Promise<boolean> {
    return (await this.schools.findById(schoolId as UUID))?.status === SchoolStatus.ACTIVE;
  }
}
