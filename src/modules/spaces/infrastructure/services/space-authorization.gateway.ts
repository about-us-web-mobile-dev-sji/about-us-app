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
    if (await this.isAdminOfSpaceSchool(actorId, spaceId)) return true;
    if (!(await this.canManage.handle(actorId, spaceId)).canManage) return false;
    return this.isActiveMemberOfSpaceSchool(actorId, spaceId);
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

  private async isActiveMemberOfSpaceSchool(actorId: UUID, spaceId: UUID): Promise<boolean> {
    if (!this.spaces || !this.schools) return true;
    const space = await this.spaces.findById(spaceId);
    return space ? this.schools.isActiveMember(actorId, space.schoolId) : false;
  }

  private async isSuperAdmin(actorId: UUID): Promise<boolean> {
    const profile = await this.users.authenticationProfile(actorId);
    return profile?.globalRole === GlobalRole.SUPER_ADMIN;
  }
}
