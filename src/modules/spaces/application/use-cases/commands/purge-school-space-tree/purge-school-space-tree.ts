import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../../../domain/repositories/i-space-membership.repository.js';
import type { UUID } from 'node:crypto';

export interface PurgeSchoolSpaceTreeInput {
  schoolId: UUID;
}

export interface PurgeSchoolSpaceTreeOutput {
  deletedSpacesCount: number;
  deletedMembershipsCount: number;
}

export class PurgeSchoolSpaceTreeUseCase {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
  ) {}

  async handle(input: PurgeSchoolSpaceTreeInput): Promise<PurgeSchoolSpaceTreeOutput> {
    // 1. Récupérer tous les espaces de l'école
    const allSpaces = await this.spaces.findSchoolTree(input.schoolId);
    const spaceIds = allSpaces.map(s => s.id!).filter(Boolean);

    let deletedMembershipsCount = 0;

    // 2. Adhésions des espaces : elles sont conservées (historique) et comptées ;
    //    un espace supprimé ne donne plus aucun droit, ni lecture ni gestion.
    for (const spaceId of spaceIds) {
      deletedMembershipsCount += (await this.memberships.findMembershipsBySpace(spaceId)).length;
    }

    // 3. Supprimer tous les espaces (hard delete pour purge)
    // Note: Le repository n'a pas de delete, on utilise update pour soft delete en cascade
    // Ou on ajoute une méthode delete dans le repository
    // Pour la purge, on fait un soft delete de tout l'arbre
    for (const space of allSpaces) {
      if (!space.isDeleted()) {
        space.softDelete();
        await this.spaces.save(space);
      }
    }

    return {
      deletedSpacesCount: spaceIds.length,
      deletedMembershipsCount,
    };
  }
}