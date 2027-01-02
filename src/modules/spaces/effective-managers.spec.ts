import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { GetEffectiveManagersUseCase } from './application/use-cases/queries/get-effective-managers/get-effective-managers.js';
import { Space } from './domain/entities/space.js';
import { SpaceMembership } from './domain/entities/space-membership.js';
import { SpaceMembershipRole } from './domain/enums/space-membership-role.js';
import type { SpaceRepository } from './domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from './domain/repositories/i-space-membership.repository.js';
import type { SchoolMembershipGateway } from './application/ports/school-membership.gateway.js';

const SCHOOL = randomUUID();
// L'identifiant d'un espace est le dernier segment de son chemin.
const withId = (space: Space) => Space.reconstitute({ ...space.toPrimitives(), id: space.path.getLastSegment() as UUID });
const root = withId(Space.createRoot({ schoolId: SCHOOL, name: 'École' }));
const middle = withId(Space.createStandard({ parent: root, name: 'Cycle' }));
const leaf = withId(Space.createStandard({ parent: middle, name: 'Classe' }));
const manager = (spaceId: UUID, userId: UUID) =>
  SpaceMembership.create({ spaceId, userId, role: SpaceMembershipRole.MANAGER, grantedBy: randomUUID() as UUID });

const ROOT_MANAGER = randomUUID() as UUID;
const SUSPENDED_MANAGER = randomUUID() as UUID;
const byId: Record<string, SpaceMembership> = {
  [root.id!]: manager(root.id!, ROOT_MANAGER),
  [middle.id!]: manager(middle.id!, SUSPENDED_MANAGER),
};

describe('Gérants effectifs d’un espace', () => {
  it('liste chaque ancêtre une fois, de la racine au parent, sans les gérants qui ne peuvent plus lire l’école', async () => {
    const useCase = new GetEffectiveManagersUseCase(
      { findByIdOrThrow: vi.fn(async () => leaf) } as unknown as SpaceRepository,
      { findDirectManager: vi.fn(async (id: UUID) => byId[id] ?? null) } as unknown as SpaceMembershipRepository,
      {
        readableSchoolIds: vi.fn(async (userId: UUID) => new Set<string>(userId === SUSPENDED_MANAGER ? [] : [SCHOOL])),
      } as unknown as SchoolMembershipGateway,
    );
    const out = await useCase.handle({ spaceId: leaf.id! });
    expect(out.directManager).toBeNull();
    expect(out.inheritedManagers.map((m) => m.userId)).toEqual([ROOT_MANAGER]);
  });
});
