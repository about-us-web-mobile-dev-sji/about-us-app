import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../auth/infrastructure/api/guard/auth.guard.js';
import { RolesGuard } from '../auth/infrastructure/api/guard/roles.guard.js';
import { UserDirectory } from '../user/application/user-directory.js';
import { SpaceMembershipController } from './infrastructure/api/controllers/space-membership.controller.js';
import { AddMemberUseCase } from './application/use-cases/commands/add-member/add-member.js';
import { RemoveMemberUseCase } from './application/use-cases/commands/remove-member/remove-member.js';
import { AssignManagerUseCase } from './application/use-cases/commands/assign-manager/assign-manager.js';
import { RemoveManagerUseCase } from './application/use-cases/commands/remove-manager/remove-manager.js';
import { GetMembersUseCase } from './application/use-cases/queries/get-members/get-members.js';
import { GetEffectiveManagersUseCase } from './application/use-cases/queries/get-effective-managers/get-effective-managers.js';
import { CanManageUseCase } from './application/use-cases/queries/can-manage/can-manage.js';
import { GetEffectiveMemberDesignationUseCase } from './application/use-cases/queries/get-effective-member-designation/get-effective-member-designation.js';
import { SpaceReadAccess } from './application/services/space-read-access.js';
import { SpaceExceptionFilter } from './infrastructure/api/space-exception.filter.js';
import { SpaceMembership } from './domain/entities/space-membership.js';
import { SpaceMembershipRole } from './domain/enums/space-membership-role.js';
import { SpaceMemberIsManagerException } from './domain/exceptions/space.exceptions.js';
import type { SpaceRepository } from './domain/repositories/i-space.repository.js';
import type { SpaceMembershipRepository } from './domain/repositories/i-space-membership.repository.js';
import type { SpaceAuthorizationGateway } from './application/ports/space-authorization.gateway.js';

const SPACE = randomUUID();
const ACTOR = randomUUID();

describe('Retrait du gérant d’un espace', () => {
  it('DELETE …/members/manager atteint le retrait du gérant, pas le retrait d’un membre', async () => {
    const removeManager = { handle: vi.fn(async () => ({ id: randomUUID(), spaceId: SPACE, userId: randomUUID() })) };
    const removeMember = { handle: vi.fn() };
    const noop = { handle: vi.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [SpaceMembershipController],
      providers: [
        { provide: AddMemberUseCase, useValue: noop },
        { provide: RemoveMemberUseCase, useValue: removeMember },
        { provide: AssignManagerUseCase, useValue: noop },
        { provide: RemoveManagerUseCase, useValue: removeManager },
        { provide: GetMembersUseCase, useValue: noop },
        { provide: GetEffectiveManagersUseCase, useValue: noop },
        { provide: CanManageUseCase, useValue: noop },
        { provide: GetEffectiveMemberDesignationUseCase, useValue: noop },
        { provide: UserDirectory, useValue: { summaries: vi.fn(async () => new Map()) } },
        { provide: SpaceReadAccess, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          ctx.switchToHttp().getRequest().auth = { subjectId: ACTOR, user: { id: ACTOR, globalRole: 'USER' } };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new SpaceExceptionFilter());
    await app.init();

    await request(app.getHttpServer()).delete(`/spaces/${SPACE}/members/manager`).expect(200);
    expect(removeManager.handle).toHaveBeenCalledWith({ spaceId: SPACE, actorId: ACTOR });
    expect(removeMember.handle).not.toHaveBeenCalled();

    // Un identifiant qui n'est pas un UUID est refusé proprement (400), sans atteindre la base.
    await request(app.getHttpServer()).delete(`/spaces/${SPACE}/members/pas-un-uuid`).expect(400);
    await app.close();
  });

  it('retirer le gérant comme simple membre répond par une erreur métier (409), pas une 500', async () => {
    const userId = randomUUID() as UUID;
    const manager = SpaceMembership.create({ spaceId: SPACE as UUID, userId, role: SpaceMembershipRole.MANAGER, grantedBy: ACTOR as UUID });
    const useCase = new RemoveMemberUseCase(
      { findByIdOrThrow: vi.fn(async () => ({ id: SPACE })) } as unknown as SpaceRepository,
      { findBySpaceAndUser: vi.fn(async () => manager) } as unknown as SpaceMembershipRepository,
      { canManageSpaceOrThrow: vi.fn(async () => undefined) } as unknown as SpaceAuthorizationGateway,
    );
    await expect(useCase.handle({ spaceId: SPACE as UUID, userId, actorId: ACTOR as UUID })).rejects.toBeInstanceOf(
      SpaceMemberIsManagerException,
    );
  });
});
