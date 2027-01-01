import type { SchoolActor } from '../../../services/school-authorization.service.js';

export interface UpdateSchoolInput {
  /**
   * Who asks. Absent for internal calls. A platform administrator may edit any school;
   * otherwise only the ACTIVE administrator of the school, while it is not blocked.
   */
  actor?: SchoolActor;
  schoolId: string;
  name?: string;
  phoneNumber?: string | null;
  email?: string | null;
  website?: string | null;
  logo?: string | null;
  allowedDomains?: string[];
}
