import type { UUID } from 'node:crypto';

export const SCHOOL_MEMBERSHIP_GATEWAY = Symbol('SCHOOL_MEMBERSHIP_GATEWAY');

/** What the Espace module needs to know about the user's attachment to a school. */
export interface SchoolMembershipGateway {
  /** Schools whose content the user may read (active member, school not disabled). */
  readableSchoolIds(userId: UUID): Promise<Set<string>>;
  /** True when the user is an active member of the school. */
  isActiveMember(userId: UUID, schoolId: UUID): Promise<boolean>;
  /** True when the user is the active administrator of the school: it manages the whole tree. */
  isSchoolAdmin(userId: UUID, schoolId: UUID): Promise<boolean>;
  administeredSchoolIds(userId: UUID): Promise<string[]>;
  /** False for a school whose content is frozen (BLOCKED, or not active): read-only. */
  isSchoolWritable(schoolId: UUID): Promise<boolean>;
}
