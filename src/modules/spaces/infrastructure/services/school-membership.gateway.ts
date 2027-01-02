import type { UUID } from 'node:crypto';
import type { SchoolAccessService } from '../../../school/application/services/school-access.service.js';
import type { SchoolMembershipGateway } from '../../application/ports/school-membership.gateway.js';

/** Adapter over the School module's public service. */
export class SchoolMembershipGatewayImpl implements SchoolMembershipGateway {
  constructor(private readonly schools: SchoolAccessService) {}

  readableSchoolIds(userId: UUID): Promise<Set<string>> {
    return this.schools.readableSchoolIds(userId);
  }

  isActiveMember(userId: UUID, schoolId: UUID): Promise<boolean> {
    return this.schools.isActiveMember(userId, schoolId);
  }

  isSchoolAdmin(userId: UUID, schoolId: UUID): Promise<boolean> {
    return this.schools.isSchoolAdmin(userId, schoolId);
  }

  administeredSchoolIds(userId: UUID): Promise<string[]> {
    return this.schools.administeredSchoolIds(userId);
  }

  isSchoolWritable(schoolId: UUID): Promise<boolean> {
    return this.schools.isSchoolWritable(schoolId);
  }
}
