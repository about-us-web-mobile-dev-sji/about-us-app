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
    if (globalRole === GlobalRole.SUPER_ADMIN) return this.spaces.findReadableIds();

    const memberSpaceIds = (await this.memberships.findMembershipsByUser(userId))
      .filter((membership) => membership.isActive())
      .map((membership) => membership.spaceId);
    if (memberSpaceIds.length === 0) return [];

    const readableSchools = await this.schools.readableSchoolIds(userId);
    if (readableSchools.size === 0) return [];

    // Le path contient les identifiants de la racine jusqu'à l'espace lui-même :
    // deux requêtes ciblées suffisent, sans charger toute la table des espaces.
    const memberSpaces = (await this.spaces.findByIds(memberSpaceIds)).filter(
      (space) => isReadable(space) && readableSchools.has(space.schoolId),
    );
    const ancestorIds = memberSpaces.flatMap(
      (space) => space.path.value.split('/').filter(Boolean) as UUID[],
    );
    const ancestors = await this.spaces.findByIds(ancestorIds);
    return ancestors.filter(isReadable).map((space) => space.id!);
  }
}

function isReadable(space: Space): boolean {
  return !space.isDeleted() && !space.isArchived();
}
