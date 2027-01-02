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
   * sinon :
   * - pour chaque membership ACTIVE, l'espace et tous ses ancêtres jusqu'à la racine (la lecture monte) ;
   * - pour chaque espace qu'il gère (MANAGER), aussi ses descendants : on lit ce qu'on gère ;
   * - pour chaque école qu'il administre, tous ses espaces.
   * Les espaces supprimés ou archivés sont exclus, ainsi que ceux des écoles où l'utilisateur
   * n'est pas membre ACTIVE ou dont l'école est désactivée.
   */
  async resolve(userId: UUID, globalRole: GlobalRole): Promise<UUID[]> {
    if (globalRole === GlobalRole.SUPER_ADMIN) return this.spaces.findReadableIds();

    const readableSchools = await this.schools.readableSchoolIds(userId);
    if (readableSchools.size === 0) return [];
    const inReadableSchool = (space: Space) => isReadable(space) && readableSchools.has(space.schoolId);

    const active = (await this.memberships.findMembershipsByUser(userId)).filter((m) => m.isActive());
    const memberSpaces = (await this.spaces.findByIds(active.map((m) => m.spaceId))).filter(inReadableSchool);

    // Le path contient les identifiants de la racine jusqu'à l'espace lui-même.
    const ancestorIds = memberSpaces.flatMap(
      (space) => space.path.value.split('/').filter(Boolean) as UUID[],
    );
    const ancestors = ancestorIds.length ? await this.spaces.findByIds(ancestorIds) : [];

    const managedIds = new Set(active.filter((m) => m.isManager()).map((m) => m.spaceId));
    const managedSubtrees = await Promise.all(
      memberSpaces.filter((space) => managedIds.has(space.id!)).map((space) => this.spaces.findSubtree(space.id!)),
    );

    const administered = (await this.schools.administeredSchoolIds(userId)).filter((id) => readableSchools.has(id));
    const schoolTrees = await Promise.all(administered.map((id) => this.spaces.findSchoolTree(id as UUID)));

    const readable = [...ancestors, ...managedSubtrees.flat(), ...schoolTrees.flat()].filter(inReadableSchool);
    return [...new Set(readable.map((space) => space.id!))];
  }
}

function isReadable(space: Space): boolean {
  return !space.isDeleted() && !space.isArchived();
}
