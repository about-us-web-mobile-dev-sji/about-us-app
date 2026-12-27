import { Inject, Injectable } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import type { Space } from '../../../spaces/domain/entities/space.js';
import {
  SPACE_REPOSITORY,
  type SpaceRepository,
} from '../../../spaces/domain/repositories/i-space.repository.js';
import {
  SPACE_MEMBERSHIP_REPOSITORY,
  type SpaceMembershipRepository,
} from '../../../spaces/domain/repositories/i-space-membership.repository.js';

@Injectable()
export class ChatScopeResolver {
  constructor(
    @Inject(SPACE_REPOSITORY)
    private readonly spaces: SpaceRepository,
    @Inject(SPACE_MEMBERSHIP_REPOSITORY)
    private readonly memberships: SpaceMembershipRepository,
  ) {}

  /**
   * Périmètre de lecture RAG : tous les espaces pour un SUPER_ADMIN, sinon les
   * espaces des memberships ACTIVE et tous leurs descendants (via space.path).
   */
  async resolve(userId: UUID, globalRole: GlobalRole): Promise<UUID[]> {
    const allSpaces = await this.spaces.findAll();
    if (globalRole === GlobalRole.SUPER_ADMIN) {
      return allSpaces
        .filter((space) => !space.isDeleted())
        .map((space) => space.id!);
    }

    const activeMemberships = (await this.memberships.findMembershipsByUser(userId))
      .filter((membership) => membership.isActive());

    const roots: Space[] = [];
    for (const membership of activeMemberships) {
      const space = allSpaces.find((candidate) => candidate.id === membership.spaceId);
      if (space && !space.isDeleted()) roots.push(space);
    }
    if (roots.length === 0) return [];

    const allowed = new Set<UUID>();
    for (const space of allSpaces) {
      if (space.isDeleted()) continue;
      if (roots.some((root) => space.path.isDescendantOf(root.path))) {
        allowed.add(space.id!);
      }
    }
    return [...allowed];
  }
}
