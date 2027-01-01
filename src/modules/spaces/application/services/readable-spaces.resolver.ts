import { Inject, Injectable } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import type { Space } from '../../domain/entities/space.js';
import {
  SPACE_REPOSITORY,
  type SpaceRepository,
} from '../../domain/repositories/i-space.repository.js';
import {
  SPACE_MEMBERSHIP_REPOSITORY,
  type SpaceMembershipRepository,
} from '../../domain/repositories/i-space-membership.repository.js';
import {
  SCHOOL_MEMBERSHIP_GATEWAY,
  type SchoolMembershipGateway,
} from '../ports/school-membership.gateway.js';

@Injectable()
export class ReadableSpacesResolver {
  constructor(
    @Inject(SPACE_REPOSITORY)
    private readonly spaces: SpaceRepository,
    @Inject(SPACE_MEMBERSHIP_REPOSITORY)
    private readonly memberships: SpaceMembershipRepository,
    @Inject(SCHOOL_MEMBERSHIP_GATEWAY)
    private readonly schools: SchoolMembershipGateway,
  ) {}

  /**
   * Espaces dont l'utilisateur peut lire le contenu (chat RAG, médiathèque) : tous les espaces actifs pour un SUPER_ADMIN ;
   * sinon, pour chaque membership ACTIVE, l'espace et tous ses ancêtres jusqu'à
   * la racine de l'école (segments de space.path). Les descendants ne sont pas
   * inclus. Les espaces supprimés ou archivés sont exclus, ainsi que ceux des
   * écoles où l'utilisateur n'est pas membre ACTIVE ou dont l'école est désactivée.
   */
  async resolve(userId: UUID, globalRole: GlobalRole): Promise<UUID[]> {
    const allSpaces = await this.spaces.findAll();
    if (globalRole === GlobalRole.SUPER_ADMIN) {
      return allSpaces.filter(isReadable).map((space) => space.id!);
    }

    const activeMemberships = (await this.memberships.findMembershipsByUser(userId))
      .filter((membership) => membership.isActive());
    if (activeMemberships.length === 0) return [];

    const readableSchools = await this.schools.readableSchoolIds(userId);
    if (readableSchools.size === 0) return [];

    const byId = new Map<string, Space>(
      allSpaces.map((space) => [space.id as string, space]),
    );

    const allowed = new Set<UUID>();
    for (const membership of activeMemberships) {
      const space = byId.get(membership.spaceId);
      if (!space || !isReadable(space) || !readableSchools.has(space.schoolId)) continue;

      // Le path contient les identifiants de la racine jusqu'à l'espace lui-même.
      for (const segment of space.path.value.split('/').filter(Boolean)) {
        const ancestor = byId.get(segment);
        if (ancestor && isReadable(ancestor)) allowed.add(ancestor.id!);
      }
    }
    return [...allowed];
  }
}

function isReadable(space: Space): boolean {
  return !space.isDeleted() && !space.isArchived();
}
