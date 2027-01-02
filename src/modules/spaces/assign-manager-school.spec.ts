import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AssignManagerUseCase } from './application/use-cases/commands/assign-manager/assign-manager.js';
import { SpaceManagerAlreadyAssignedException, SpaceMemberNotInSchoolException } from './domain/exceptions/space.exceptions.js';
import { SpaceMembership } from './domain/entities/space-membership.js';
import { SpaceMembershipRole } from './domain/enums/space-membership-role.js';
import type { SpaceRepository } from './domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from './domain/repositories/i-space-membership.repository.js';
import type { SpaceAuthorizationGateway } from './application/ports/space-authorization.gateway.js';
import type { SchoolMembershipGateway } from './application/ports/school-membership.gateway.js';

const SCHOOL = randomUUID();
const SPACE = randomUUID();
const ACTOR = randomUUID() as UUID;
const MEMBER = randomUUID() as UUID;
const OUTSIDER = randomUUID() as UUID;
/** Ancien gérant, révoqué de l'école depuis. */
const FORMER = randomUUID() as UUID;

const setup = (directManager: SpaceMembership | null = null) => {
  const memberships = {
    findDirectManager: vi.fn(async () => directManager),
    findBySpaceAndUser: vi.fn(async () => null),
    save: vi.fn(async (m: unknown) => m),
  };
  const useCase = new AssignManagerUseCase(
    { findByIdOrThrow: vi.fn(async () => ({ id: SPACE, schoolId: SCHOOL, isRoot: () => false })) } as unknown as SpaceRepository,
    memberships as unknown as SpaceMembershipRepository,
    { canManageSpaceOrThrow: vi.fn(async () => undefined) } as unknown as SpaceAuthorizationGateway,
    {
      isActiveMember: vi.fn(async (userId: UUID) => userId === MEMBER),
      readableSchoolIds: vi.fn(async (userId: UUID) => new Set<string>(userId === FORMER ? [] : [SCHOOL])),
    } as unknown as SchoolMembershipGateway,
  );
  return { useCase, memberships };
};

describe('Nomination du gérant d’un espace', () => {
  it('refuse une personne qui n’est pas membre actif de l’école (autre école, compte inconnu, suspendu, révoqué)', async () => {
    const { useCase, memberships } = setup();
    await expect(useCase.handle({ spaceId: SPACE as UUID, userId: OUTSIDER, actorId: ACTOR })).rejects.toBeInstanceOf(
      SpaceMemberNotInSchoolException,
    );
    expect(memberships.save).not.toHaveBeenCalled();
  });

  it('nomme un membre actif de l’école', async () => {
    const { useCase, memberships } = setup();
    const out = await useCase.handle({ spaceId: SPACE as UUID, userId: MEMBER, actorId: ACTOR });
    expect(out.userId).toBe(MEMBER);
    expect(memberships.save).toHaveBeenCalledOnce();
  });

  it('un ancien gérant qui ne peut plus lire l’école libère la place au lieu de la bloquer', async () => {
    const stale = SpaceMembership.create({ spaceId: SPACE as UUID, userId: FORMER, role: SpaceMembershipRole.MANAGER, grantedBy: ACTOR });
    const { useCase, memberships } = setup(stale);
    const out = await useCase.handle({ spaceId: SPACE as UUID, userId: MEMBER, actorId: ACTOR });
    expect(out.userId).toBe(MEMBER);
    expect(stale.isActive()).toBe(false);
    expect(memberships.save).toHaveBeenCalledTimes(2);
  });

  it('un gérant toujours membre garde sa place', async () => {
    const current = SpaceMembership.create({ spaceId: SPACE as UUID, userId: randomUUID() as UUID, role: SpaceMembershipRole.MANAGER, grantedBy: ACTOR });
    const { useCase } = setup(current);
    await expect(useCase.handle({ spaceId: SPACE as UUID, userId: MEMBER, actorId: ACTOR })).rejects.toBeInstanceOf(
      SpaceManagerAlreadyAssignedException,
    );
  });

  it('refuse un gérant sur la racine de l’école', async () => {
    const assign = new AssignManagerUseCase(
      { findByIdOrThrow: vi.fn(async () => ({ id: SPACE, schoolId: SCHOOL, isRoot: () => true })) } as unknown as SpaceRepository,
      {} as never,
      { canManageSpaceOrThrow: vi.fn(async () => undefined) } as never,
      {} as never,
    );
    await expect(
      assign.handle({ spaceId: SPACE, userId: SPACE, actorId: SPACE } as never),
    ).rejects.toMatchObject({ code: 'SPACE_ROOT_MANAGER_FORBIDDEN' });
  });
});
