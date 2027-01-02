export interface CancelSchoolMemberSuspensionInput {
  schoolId: string;
  memberUserId: string;
  performedBy: string;
  /** See SchoolActor.platformAdmin: the platform administrator acts in any school. */
  platformAdmin?: boolean;
}
