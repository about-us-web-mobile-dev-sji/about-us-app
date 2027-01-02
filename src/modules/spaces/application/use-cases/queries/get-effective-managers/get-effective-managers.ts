import { SpaceMembership } from '../../../../domain/entities/space-membership.js';
import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../../../domain/repositories/i-space-membership.repository.js';
import type { GetEffectiveManagersInput, GetEffectiveManagersOutput, GetMembersOutputItem } from '../../../dto/space-membership.dto.js';
import type { SchoolMembershipGateway } from '../../../ports/school-membership.gateway.js';
import type { UUID } from 'node:crypto';

export class GetEffectiveManagersUseCase {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
    private readonly schools: SchoolMembershipGateway,
  ) {}

  async handle(input: GetEffectiveManagersInput): Promise<GetEffectiveManagersOutput> {
    const space = await this.spaces.findByIdOrThrow(input.spaceId);
    // Même règle que l'autorisation : un gérant qui ne peut plus lire l'école ne gère plus rien.
    const stillManages = async (membership: SpaceMembership | null) =>
      membership !== null && (await this.schools.readableSchoolIds(membership.userId as UUID)).has(space.schoolId);

    const direct = await this.memberships.findDirectManager(space.id!);

    // Ancêtres de la racine vers le parent, chacun une seule fois.
    const ancestorIds = space.path.value.split('/').filter(Boolean).slice(0, -1);
    const inheritedManagers: GetMembersOutputItem[] = [];
    for (const ancestorId of ancestorIds) {
      const manager = await this.memberships.findDirectManager(ancestorId as UUID);
      if (await stillManages(manager)) inheritedManagers.push(this.toOutput(manager!));
    }

    return {
      spaceId: space.id!,
      directManager: (await stillManages(direct)) ? this.toOutput(direct!) : null,
      inheritedManagers,
    };
  }

  private toOutput(membership: SpaceMembership): GetMembersOutputItem {
    const p = membership.toPrimitives();
    return {
      id: p.id!,
      spaceId: p.spaceId,
      userId: p.userId,
      role: p.role,
      status: p.status,
      grantedBy: p.grantedBy,
      grantedAt: p.grantedAt,
      revokedAt: p.revokedAt,
      revokedBy: p.revokedBy,
    };
  }
}