export interface InviteSchoolMemberInput {
  schoolId: string;
  email: string;
  performedBy: string;
  /** See SchoolActor.platformAdmin. */
  platformAdmin?: boolean;
  /**
   * Space the invitation also opens. With `spaceManager`, the HTTP layer of the
   * spaces module has checked that the actor manages this space: the actor then
   * acts for that space only, without being the school administrator.
   */
  spaceId?: string;
  spaceManager?: boolean;
}
