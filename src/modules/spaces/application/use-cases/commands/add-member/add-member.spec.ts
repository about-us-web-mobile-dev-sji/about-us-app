import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Space } from '../../../../domain/entities/space.js';
import { SpaceMembership } from '../../../../domain/entities/space-membership.js';
import { SpaceMembershipRole } from '../../../../domain/enums/space-membership-role.js';
import { SpaceMemberNotInSchoolException } from '../../../../domain/exceptions/space.exceptions.js';
import type { SpaceMembershipRepository } from '../../../../domain/repositories/i-space-membership.repository.js';
import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SchoolMembershipGateway } from '../../../ports/school-membership.gateway.js';
import type { SpaceAuthorizationGateway } from '../../../ports/space-authorization.gateway.js';
import { AddMemberUseCase } from './add-member.js';

const SCHOOL = randomUUID();
const root = Space.createRoot({ schoolId: SCHOOL, name: 'École' });

function build(isActiveMember: boolean) {
  const spaces = { findByIdOrThrow: vi.fn(async () => root) } as unknown as SpaceRepository;
  const memberships = {
    findBySpaceAndUser: vi.fn(async () => null),
    findDirectManager: vi.fn(async () => null),
    save: vi.fn(async (membership: unknown) => membership),
  } as unknown as SpaceMembershipRepository;
  const auth = { canManageSpaceOrThrow: vi.fn(async () => undefined) } as unknown as SpaceAuthorizationGateway;
  const schools: SchoolMembershipGateway = {
    readableSchoolIds: vi.fn(async () => new Set<string>()),
    isActiveMember: vi.fn(async () => isActiveMember),
    isSchoolAdmin: vi.fn(async () => false),
    administeredSchoolIds: vi.fn(async () => []),
    isSchoolWritable: vi.fn(async () => true),
  };
  return { useCase: new AddMemberUseCase(spaces, memberships, auth, schools), memberships, schools };
}

describe('AddMemberUseCase', () => {
  const input = (userId: UUID) => ({
    spaceId: randomUUID(),
    userId,
    role: SpaceMembershipRole.MEMBER,
    actorId: randomUUID(),
  });

  it('refuse un utilisateur qui n’est pas membre actif de l’école de l’espace', async () => {
    const { useCase, memberships, schools } = build(false);
    const userId = randomUUID();

    await expect(useCase.handle(input(userId))).rejects.toBeInstanceOf(SpaceMemberNotInSchoolException);
    expect(schools.isActiveMember).toHaveBeenCalledWith(userId, SCHOOL);
    expect(memberships.save).not.toHaveBeenCalled();
  });

  it('ajoute un membre actif de l’école', async () => {
    const { useCase, memberships } = build(true);

    await useCase.handle(input(randomUUID()));

    expect(memberships.save).toHaveBeenCalledOnce();
  });

  it.each([
    [SpaceMembershipRole.MEMBER, SpaceMembershipRole.MANAGER, SpaceMembershipRole.MEMBER],
    [SpaceMembershipRole.MANAGER, SpaceMembershipRole.MEMBER, SpaceMembershipRole.MANAGER],
  ])('réactive un membre retiré avec le rôle demandé (%s), pas l’ancien (%s)', async (requested, previous, expected) => {
    const { useCase, memberships } = build(true);
    const request = { ...input(randomUUID()), role: requested };
    const removed = SpaceMembership.create({
      spaceId: request.spaceId,
      userId: request.userId,
      role: previous,
      grantedBy: randomUUID(),
    });
    removed.remove(randomUUID());
    vi.mocked(memberships.findBySpaceAndUser).mockResolvedValue(removed);

    const result = await useCase.handle(request);

    expect(result.role).toBe(expected);
    expect(result.status).toBe('ACTIVE');
  });
});
