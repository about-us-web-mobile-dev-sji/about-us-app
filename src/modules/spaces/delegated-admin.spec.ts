import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { UserAccountService } from '../user/application/user-account.service.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { SchoolMembershipGateway } from './application/ports/school-membership.gateway.js';
import { SpaceReadAccess } from './application/services/space-read-access.js';
import { CanManageUseCase } from './application/use-cases/queries/can-manage/can-manage.js';
import { Space } from './domain/entities/space.js';
import { SpaceAccessForbiddenException, SpaceManagementForbiddenException } from './domain/exceptions/space.exceptions.js';
import type { SpaceMembershipRepository } from './domain/repositories/i-space-membership.repository.js';
import type { SpaceRepository } from './domain/repositories/i-space.repository.js';
import { SpaceAuthorizationGatewayImpl } from './infrastructure/services/space-authorization.gateway.js';

const SCHOOL = randomUUID();
const OTHER_SCHOOL = randomUUID();
const ADMIN = randomUUID();
const MANAGER = randomUUID();
const STUDENT = randomUUID();
/** Gérant de l'espace enfant, mais suspendu ou révoqué de l'école. */
const FORMER_MANAGER = randomUUID();

const root = Space.reconstitute({ ...Space.createRoot({ schoolId: SCHOOL, name: 'École' }).toPrimitives(), id: randomUUID() });
const child = Space.createStandard({ parent: root, name: 'ISI' });
const childWithId = Space.reconstitute({ ...child.toPrimitives(), id: randomUUID() });
const otherRoot = Space.reconstitute({ ...Space.createRoot({ schoolId: OTHER_SCHOOL, name: 'Autre' }).toPrimitives(), id: randomUUID() });
const all = [root, childWithId, otherRoot];

const spaces = {
  // Le périmètre ne doit plus charger toute la table des espaces.
    findAll: vi.fn(async () => {
      throw new Error('findAll ne doit pas être appelé');
    }),
    findByIds: vi.fn(async (ids: UUID[]) => all.filter((space) => ids.includes(space.id!))),
    findReadableIds: vi.fn(async () =>
      all.filter((space) => !space.isDeleted() && !space.isArchived()).map((space) => space.id!),
    ),
    findRoots: vi.fn(async () => all.filter((space) => space.isRoot() && !space.isDeleted())),
  findById: vi.fn(async (id: UUID) => all.find((s) => s.id === id) ?? null),
  findByIdOrThrow: vi.fn(async (id: UUID) => all.find((s) => s.id === id)!),
} as unknown as SpaceRepository;

const schools: SchoolMembershipGateway = {
  readableSchoolIds: vi.fn(async (userId: UUID) => new Set<string>(userId === FORMER_MANAGER ? [] : [SCHOOL])),
  isActiveMember: vi.fn(async (userId: UUID, schoolId: UUID) => schoolId === SCHOOL && userId !== FORMER_MANAGER),
  isSchoolAdmin: vi.fn(async (userId: UUID, schoolId: UUID) => userId === ADMIN && schoolId === SCHOOL),
  administeredSchoolIds: vi.fn(async (userId: UUID) => (userId === ADMIN ? [SCHOOL] : [])),
  isSchoolWritable: vi.fn(async () => true),
};

const memberships = {
  findManagerMembershipsForUser: vi.fn(async (userId: UUID) =>
    userId === MANAGER || userId === FORMER_MANAGER ? [{ spaceId: childWithId.id }] : [],
  ),
} as unknown as SpaceMembershipRepository;

const canManage = {
  handle: vi.fn(async (userId: UUID, spaceId: UUID) => ({
    canManage: userId === MANAGER && spaceId === childWithId.id,
  })),
} as unknown as CanManageUseCase;
const users = {
  authenticationProfile: vi.fn(async () => ({ globalRole: GlobalRole.USER })),
} as unknown as UserAccountService;

const authorization = new SpaceAuthorizationGatewayImpl(canManage, users, spaces, schools);
const access = new SpaceReadAccess(spaces, memberships, schools, authorization, canManage);
const actor = (id: UUID) => ({ id, globalRole: GlobalRole.USER });

describe('Délégation de l’administration (§4.5)', () => {
  it('l’administrateur d’école gère tout l’arbre de son école, pas celui d’une autre', async () => {
    expect(await authorization.canManageSpace(ADMIN, root.id!)).toBe(true);
    expect(await authorization.canManageSpace(ADMIN, childWithId.id!)).toBe(true);
    expect(await authorization.canManageSpace(ADMIN, otherRoot.id!)).toBe(false);
  });

  it('le gestionnaire d’un espace le gère, mais pas ses parents', async () => {
    expect(await authorization.canManageSpace(MANAGER, childWithId.id!)).toBe(true);
    await expect(authorization.canManageSpaceOrThrow(MANAGER, root.id!)).rejects.toBeInstanceOf(
      SpaceManagementForbiddenException,
    );
  });

  it('donne à chacun ses points d’entrée dans le portail', async () => {
    expect((await access.managedSpaces(actor(ADMIN))).map((s) => s.id)).toEqual([root.id]);
    expect((await access.managedSpaces(actor(MANAGER))).map((s) => s.id)).toEqual([childWithId.id]);
    expect(await access.managedSpaces(actor(STUDENT))).toEqual([]);
    expect(
      (await access.managedSpaces({ id: STUDENT, globalRole: GlobalRole.SUPER_ADMIN })).map((s) => s.id),
    ).toEqual([root.id, otherRoot.id]);
  });

  it('marque les écoles administrées ; le gérant d’un espace ne passe pas pour administrateur', async () => {
    expect((await access.managedScope(actor(ADMIN))).map((e) => [e.space.id, e.administered])).toEqual([[root.id, true]]);
    expect((await access.managedScope(actor(MANAGER))).map((e) => [e.space.id, e.administered])).toEqual([[childWithId.id, false]]);
  });

  it('réserve la lecture de l’arbre aux membres de l’école', async () => {
    await expect(access.assertCanReadSchool(actor(STUDENT), SCHOOL)).resolves.toBeUndefined();
    await expect(access.assertCanReadSchool(actor(STUDENT), OTHER_SCHOOL)).rejects.toBeInstanceOf(
      SpaceAccessForbiddenException,
    );
    await expect(access.assertCanReadSpace(actor(STUDENT), otherRoot.id!)).rejects.toBeInstanceOf(
      SpaceAccessForbiddenException,
    );
  });

  it('l’arbre entier d’une école est réservé à ses administrateurs : un gérant ne voit pas les espaces au-dessus du sien', async () => {
    await expect(access.assertCanReadSchoolTree(actor(ADMIN), SCHOOL)).resolves.toBeUndefined();
    await expect(access.assertCanReadSchoolTree({ id: STUDENT, globalRole: GlobalRole.SUPER_ADMIN }, SCHOOL)).resolves.toBeUndefined();
    for (const id of [MANAGER, STUDENT]) {
      await expect(access.assertCanReadSchoolTree(actor(id), SCHOOL)).rejects.toBeInstanceOf(SpaceAccessForbiddenException);
    }
    await expect(access.assertCanReadSchoolTree(actor(ADMIN), OTHER_SCHOOL)).rejects.toBeInstanceOf(SpaceAccessForbiddenException);
  });

  it('le gérant lit le sous-arbre de son espace, pas celui de la racine ; un simple membre ne lit aucun sous-arbre', async () => {
    await expect(access.assertCanReadBelow(actor(MANAGER), childWithId.id!)).resolves.toBeUndefined();
    await expect(access.assertCanReadBelow(actor(MANAGER), root.id!)).rejects.toBeInstanceOf(SpaceAccessForbiddenException);
    await expect(access.assertCanReadBelow(actor(ADMIN), root.id!)).resolves.toBeUndefined();
    await expect(access.assertCanReadBelow(actor(ADMIN), otherRoot.id!)).rejects.toBeInstanceOf(SpaceAccessForbiddenException);
    await expect(access.assertCanReadBelow(actor(STUDENT), childWithId.id!)).rejects.toBeInstanceOf(SpaceAccessForbiddenException);
  });

  it('un gérant qui ne peut plus lire l’école (suspendu, révoqué, admin remplacé) perd la gestion et son entrée dans le portail', async () => {
    const realCanManage = new CanManageUseCase(
      spaces,
      { findManagerMembershipsForUser: memberships.findManagerMembershipsForUser } as unknown as SpaceMembershipRepository,
      schools,
    );
    expect((await realCanManage.handle(MANAGER, childWithId.id!)).canManage).toBe(true);
    expect((await realCanManage.handle(FORMER_MANAGER, childWithId.id!)).canManage).toBe(false);
    expect(await access.managedSpaces(actor(FORMER_MANAGER))).toEqual([]);
  });

  it('une école bloquée est en lecture seule pour son administrateur et ses gérants, pas pour le super-administrateur', async () => {
    vi.mocked(schools.isSchoolWritable).mockResolvedValue(false);
    try {
      expect(await authorization.canManageSpace(ADMIN, root.id!)).toBe(false);
      expect(await authorization.canManageSpace(MANAGER, childWithId.id!)).toBe(false);
      vi.mocked(users.authenticationProfile).mockResolvedValueOnce({ globalRole: GlobalRole.SUPER_ADMIN } as never);
      expect(await authorization.canManageSpace(ADMIN, root.id!)).toBe(true);
    } finally {
      vi.mocked(schools.isSchoolWritable).mockResolvedValue(true);
    }
  });
});
