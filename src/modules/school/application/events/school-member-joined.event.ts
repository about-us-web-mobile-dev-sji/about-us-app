export const SCHOOL_MEMBER_JOINED = 'school.member.joined';

/**
 * Someone became an ACTIVE member of a school: by accepting an invitation or by
 * signing up with an address in the school's allowed domains. The spaces module
 * then adds them to the school's root space.
 */
export class SchoolMemberJoinedEvent {
  constructor(
    public readonly schoolId: string,
    public readonly userId: string,
    /** Who let them in: the inviter, or the member itself for a domain sign-up. */
    public readonly grantedBy: string,
  ) {}
}
