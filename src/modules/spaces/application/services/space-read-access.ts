import type { UUID } from 'node:crypto';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import { SpaceAccessForbiddenException } from '../../domain/exceptions/space.exceptions.js';
import type { SpaceRepository } from '../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../domain/repositories/i-space-membership.repository.js';
import type { Space } from '../../domain/entities/space.js';
import type { SchoolMembershipGateway } from '../ports/school-membership.gateway.js';
import type { SpaceAuthorizationGateway } from '../ports/space-authorization.gateway.js';

export interface SpaceActor {
  id: UUID;
  globalRole: GlobalRole;
}

/**
 * Reading the tree of a school is reserved to its active members and to the
 * platform administrator; the member lists of a space to those who manage it.
 */
export class SpaceReadAccess {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
    private readonly schools: SchoolMembershipGateway,
    private readonly authorization: SpaceAuthorizationGateway,
  ) {}

  async assertCanReadSchool(actor: SpaceActor, schoolId: UUID): Promise<void> {
    if (actor.globalRole === GlobalRole.SUPER_ADMIN) return;
    if (!(await this.schools.isActiveMember(actor.id, schoolId))) {
      throw new SpaceAccessForbiddenException();
    }
  }

  async assertCanReadSpace(actor: SpaceActor, spaceId: UUID): Promise<void> {
    const space = await this.spaces.findByIdOrThrow(spaceId);
    await this.assertCanReadSchool(actor, space.schoolId);
  }

  async assertCanManage(actor: SpaceActor, spaceId: UUID): Promise<void> {
    await this.authorization.canManageSpaceOrThrow(actor.id, spaceId);
  }

  /**
   * Spaces the actor can administer, as entry points of the portal: the roots of
   * the schools it administers and the spaces where it is a direct MANAGER
   * (their descendants are reachable from them), in schools where it is still
   * an active member.
   */
  async managedSpaces(actor: SpaceActor): Promise<Space[]> {
    if (actor.globalRole === GlobalRole.SUPER_ADMIN) return this.spaces.findRoots();

    const administered = new Set(await this.schools.administeredSchoolIds(actor.id));
    const roots = administered.size > 0
      ? (await this.spaces.findRoots()).filter((root) => administered.has(root.schoolId))
      : [];
    const managedIds = (await this.memberships.findManagerMembershipsForUser(actor.id)).map((m) => m.spaceId);
    const candidates = (await this.spaces.findByIds(managedIds)).filter(
      (space) => !space.isDeleted() && !administered.has(space.schoolId),
    );
    // A manager who is no longer an active member of the school loses its spaces.
    const schoolIds = [...new Set(candidates.map((space) => space.schoolId))];
    const activeIn = new Set(
      (await Promise.all(schoolIds.map(async (id) => ((await this.schools.isActiveMember(actor.id, id)) ? id : null)))).filter(Boolean),
    );
    const managed = candidates.filter((space) => activeIn.has(space.schoolId));
    return [...roots, ...managed];
  }
}
