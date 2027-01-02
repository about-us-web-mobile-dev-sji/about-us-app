import type { UUID } from 'node:crypto';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import { SpaceAccessForbiddenException } from '../../domain/exceptions/space.exceptions.js';
import type { SpaceRepository } from '../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../domain/repositories/i-space-membership.repository.js';
import type { Space } from '../../domain/entities/space.js';
import type { SchoolMembershipGateway } from '../ports/school-membership.gateway.js';
import type { SpaceAuthorizationGateway } from '../ports/space-authorization.gateway.js';
import type { CanManageUseCase } from '../use-cases/queries/can-manage/can-manage.js';

export interface SpaceActor {
  id: UUID;
  globalRole: GlobalRole;
}

/**
 * Reading a space is reserved to the active members of its school and to the
 * platform administrator. The tree is an administration view: the whole tree of
 * a school to its administrators, the part below a space to those who manage
 * it (a space manager never sees the spaces above the one it manages). The
 * member lists of a space go to those who manage it.
 */
export class SpaceReadAccess {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
    private readonly schools: SchoolMembershipGateway,
    private readonly authorization: SpaceAuthorizationGateway,
    private readonly canManage?: CanManageUseCase,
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

  /** The whole tree of a school: its administrators and the platform administrator. */
  async assertCanReadSchoolTree(actor: SpaceActor, schoolId: UUID): Promise<void> {
    if (actor.globalRole === GlobalRole.SUPER_ADMIN) return;
    if (!(await this.schools.isSchoolAdmin(actor.id, schoolId))) {
      throw new SpaceAccessForbiddenException();
    }
  }

  /**
   * The spaces below a space (children, subtree): whoever administers it, the
   * administrator of its school or the manager of it or of one of its
   * ancestors. Reading stays allowed in a blocked school, unlike managing.
   */
  async assertCanReadBelow(actor: SpaceActor, spaceId: UUID): Promise<void> {
    if (actor.globalRole === GlobalRole.SUPER_ADMIN) return;
    const space = await this.spaces.findByIdOrThrow(spaceId);
    if (await this.schools.isSchoolAdmin(actor.id, space.schoolId)) return;
    if (this.canManage && (await this.canManage.handle(actor.id, spaceId)).canManage) return;
    throw new SpaceAccessForbiddenException();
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
    return (await this.managedScope(actor)).map((entry) => entry.space);
  }

  /**
   * Same entry points, each marked `administered` when it is the root of a school
   * the actor administers (or the platform administrator). The manager of a school
   * root is not its administrator: the portal must show it the manager screens.
   */
  async managedScope(actor: SpaceActor): Promise<{ space: Space; administered: boolean }[]> {
    if (actor.globalRole === GlobalRole.SUPER_ADMIN) {
      return (await this.spaces.findRoots()).map((space) => ({ space, administered: true }));
    }

    const administered = new Set(await this.schools.administeredSchoolIds(actor.id));
    const roots = administered.size > 0
      ? (await this.spaces.findRoots()).filter((root) => administered.has(root.schoolId))
      : [];
    const managedIds = (await this.memberships.findManagerMembershipsForUser(actor.id)).map((m) => m.spaceId);
    const candidates = (await this.spaces.findByIds(managedIds)).filter(
      (space) => !space.isDeleted() && !administered.has(space.schoolId),
    );
    // A manager who can no longer read the school (suspended, revoked, replaced
    // administrator, address outside the allowed domains) loses its spaces.
    const readable = candidates.length > 0 ? await this.schools.readableSchoolIds(actor.id) : new Set<string>();
    const managed = candidates.filter((space) => readable.has(space.schoolId));
    return [
      ...roots.map((space) => ({ space, administered: true })),
      ...managed.map((space) => ({ space, administered: false })),
    ];
  }
}
