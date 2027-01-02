export interface AcceptSchoolInvitationInput {
  schoolId: string;
  token: string;
  userId: string;
  /** Set by the HTTP layer for the platform administrator, who never joins a school. */
  platformAdmin?: boolean;
}
