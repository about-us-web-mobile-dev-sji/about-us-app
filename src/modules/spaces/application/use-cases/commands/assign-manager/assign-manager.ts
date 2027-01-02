import { SpaceRootManagerForbiddenException } from '../../../../domain/exceptions/space.exceptions.js';
import { SpaceMembership } from '../../../../domain/entities/space-membership.js';
import { SpaceMembershipRole } from '../../../../domain/enums/space-membership-role.js';
import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../../../domain/repositories/i-space-membership.repository.js';
import type { SpaceAuthorizationGateway } from '../../../ports/space-authorization.gateway.js';
import { currentDirectManager } from '../../../services/direct-manager.js';
import type { SchoolMembershipGateway } from '../../../ports/school-membership.gateway.js';
import type { AssignManagerInput, AssignManagerOutput } from '../../../dto/space-membership.dto.js';
import { SpaceManagerAlreadyAssignedException, SpaceMemberNotInSchoolException } from '../../../../domain/exceptions/space.exceptions.js';

export class AssignManagerUseCase {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
    private readonly auth: SpaceAuthorizationGateway,
    private readonly schools: SchoolMembershipGateway,
  ) {}

  async handle(input: AssignManagerInput): Promise<AssignManagerOutput> {
    // 1. Vérifier que l'espace existe
    const space = await this.spaces.findByIdOrThrow(input.spaceId);
    // 1b. La racine de l'école n'a pas de gérant : c'est le rôle de l'administrateur.
    if (space.isRoot()) throw new SpaceRootManagerForbiddenException();

    // 2. Vérifier les droits de l'acteur
    await this.auth.canManageSpaceOrThrow(input.actorId, space.id!);

    // 2b. Comme pour l'ajout d'un membre : le gérant doit être membre actif de l'école de l'espace
    if (!(await this.schools.isActiveMember(input.userId, space.schoolId))) {
      throw new SpaceMemberNotInSchoolException(input.userId, space.schoolId);
    }

    // 3. Vérifier s'il y a déjà un manager direct
    const currentManager = await currentDirectManager(this.memberships, this.schools, { id: space.id!, schoolId: space.schoolId }, input.actorId);
    if (currentManager) {
      throw new SpaceManagerAlreadyAssignedException(space.id!);
    }

    // 4. Trouver ou créer la membership
    let membership = await this.memberships.findBySpaceAndUser(space.id!, input.userId);

    if (membership) {
      if (!membership.isActive()) {
        // Réactiver et promouvoir
        membership.reactivate(input.actorId);
        membership.promoteToManager();
      } else if (membership.isMember()) {
        // Promouvoir
        membership.promoteToManager();
      } else {
        // Déjà manager (ne devrait pas arriver vu la vérification ci-dessus)
        throw new SpaceManagerAlreadyAssignedException(space.id!);
      }
    } else {
      // Créer nouvelle membership MANAGER
      membership = SpaceMembership.create({
        spaceId: space.id!,
        userId: input.userId,
        role: SpaceMembershipRole.MANAGER,
        grantedBy: input.actorId,
      });
    }

    const saved = await this.memberships.save(membership);
    return this.toOutput(saved);
  }

  private toOutput(membership: SpaceMembership): AssignManagerOutput {
    const p = membership.toPrimitives();
    return {
      id: p.id!,
      spaceId: p.spaceId,
      userId: p.userId,
      role: p.role,
      status: p.status,
      grantedBy: p.grantedBy,
      grantedAt: p.grantedAt,
    };
  }
}