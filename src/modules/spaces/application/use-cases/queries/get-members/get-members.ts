import type { SchoolMembershipGateway } from '../../../ports/school-membership.gateway.js';
import { SpaceMembership } from '../../../../domain/entities/space-membership.js';
import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from '../../../../domain/repositories/i-space-membership.repository.js';
import type { GetMembersInput, GetMembersOutput, GetMembersOutputItem } from '../../../dto/space-membership.dto.js';

export class GetMembersUseCase {
  constructor(
    private readonly spaces: SpaceRepository,
    private readonly memberships: SpaceMembershipRepository,
    private readonly schools?: SchoolMembershipGateway,
  ) {}

  async handle(input: GetMembersInput): Promise<GetMembersOutput> {
    // 1. Vérifier que l'espace existe
    const space = await this.spaces.findByIdOrThrow(input.spaceId);

    // 2. Récupérer les membres
    const page = input.page ?? 1;
    const limit = input.limit ?? 20;

    const all = await this.memberships.findMembers(space.id!, {
      status: input.status,
      role: input.role,
    });
    // Un membre suspendu ou retiré de l'école n'a plus accès : il n'apparaît plus dans l'espace.
    const members = this.schools
      ? (
          await Promise.all(
            all.map(async (m) => ((await this.schools!.isActiveMember(m.userId, space.schoolId)) ? m : null)),
          )
        ).filter((m): m is (typeof all)[number] => m !== null)
      : all;

    // Pagination manuelle (le repository n'a pas de pagination pour findMembers)
    const start = (page - 1) * limit;
    const paginated = members.slice(start, start + limit);

    return {
      items: paginated.map(this.toOutput),
      total: members.length,
      page,
      limit,
      totalPages: Math.ceil(members.length / limit),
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