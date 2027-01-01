import { SpaceAuthorizationGateway } from '../../application/ports/space-authorization.gateway.js';
import type { SchoolMembershipGateway } from '../../application/ports/school-membership.gateway.js';
import { CanManageUseCase } from '../../application/use-cases/queries/can-manage/can-manage.js';
import type { SpaceRepository } from '../../domain/repositories/i-space.repository.js';
import { SpaceManagementForbiddenException } from '../../domain/exceptions/space.exceptions.js';
import { UserAccountService } from '../../../user/application/user-account.service.js';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import type { UUID } from 'node:crypto';

/**
 * Who manages a space (cahier des charges §4.5, délégation):
 * - the platform administrator (SUPER_ADMIN), everywhere;
 * - the school administrator, every space of its school;
 * (both only while the school is ACTIVE: a BLOCKED school is read-only)
 * - a space MANAGER, its space and all its descendants (canManage), as long as
 *   it stays an ACTIVE member of the school: a suspended or revoked member, or a
 *   replaced administrator, loses the spaces it managed.
 */
export class SpaceAuthorizationGatewayImpl implements SpaceAuthorizationGateway {
  constructor(
    private readonly canManage: CanManageUseCase,
    private readonly users: UserAccountService,
    private readonly spaces?: SpaceRepository,
    private readonly schools?: SchoolMembershipGateway,
  ) {}

  async canManageSpace(actorId: UUID, spaceId: UUID): Promise<boolean> {
    if (await this.isSuperAdmin(actorId)) return true;
    // Une école bloquée (ou non active) est en lecture seule pour ses administrateurs et gérants.
    if (!(await this.isSpaceSchoolWritable(spaceId))) return false;
    if (await this.isAdminOfSpaceSchool(actorId, spaceId)) return true;
    // canManage already requires the manager to still be able to read the school.
    return (await this.canManage.handle(actorId, spaceId)).canManage;
  }

  async canManageSpaceOrThrow(actorId: UUID, spaceId: UUID): Promise<void> {
    if (!(await this.canManageSpace(actorId, spaceId))) {
      // Mapped to 403 by the Space exception filter.
      throw new SpaceManagementForbiddenException();
    }
  }

  private async isAdminOfSpaceSchool(actorId: UUID, spaceId: UUID): Promise<boolean> {
    if (!this.spaces || !this.schools) return false;
    const space = await this.spaces.findById(spaceId);
    return space ? this.schools.isSchoolAdmin(actorId, space.schoolId) : false;
  }

  private async isSpaceSchoolWritable(spaceId: UUID): Promise<boolean> {
    if (!this.spaces || !this.schools) return false;
    const space = await this.spaces.findById(spaceId);
    return space ? this.schools.isSchoolWritable(space.schoolId) : false;
  }

  private async isSuperAdmin(actorId: UUID): Promise<boolean> {
    const profile = await this.users.authenticationProfile(actorId);
    return profile?.globalRole === GlobalRole.SUPER_ADMIN;
  }
}
