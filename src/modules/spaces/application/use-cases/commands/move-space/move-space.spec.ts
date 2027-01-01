import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Space } from '../../../../domain/entities/space.js';
import type { SpaceRepository } from '../../../../domain/repositories/i-space.repository.js';
import type { SpaceAuthorizationGateway } from '../../../ports/space-authorization.gateway.js';
import type { SpaceTreeTransaction, SpaceTreeWork } from '../../../ports/space-tree-transaction.js';
import { MoveSpaceUseCase } from './move-space.js';

describe('MoveSpaceUseCase', () => {
  const school = randomUUID();
  const root = Space.createRoot({ schoolId: school, name: 'École' });
  const a = Space.createStandard({ parent: root, name: 'A' });
  const b = Space.createStandard({ parent: root, name: 'B' });
  const byId = new Map([root, a, b].map((s) => [s.id!, s]));

  function build(failOnSubtree = false) {
    const spaces = {
      findByIdOrThrow: vi.fn(async (id: string) => byId.get(id as never)!),
      save: vi.fn(async (s: Space) => s),
      updateSubtreePath: vi.fn(async () => {
        if (failOnSubtree) throw new Error('db down');
        return 0;
      }),
    } as unknown as SpaceRepository;
    const lockSchoolTree = vi.fn(async () => undefined);
    const tree: SpaceTreeTransaction = {
      run: <T>(work: (tx: SpaceTreeWork) => Promise<T>) => work({ spaces, lockSchoolTree }),
    };
    const auth = { canManageSpaceOrThrow: vi.fn(async () => undefined) } as unknown as SpaceAuthorizationGateway;
    return { useCase: new MoveSpaceUseCase(auth, tree), spaces, lockSchoolTree, tree };
  }

  it('déplace dans une transaction, après avoir verrouillé l’arbre de l’école', async () => {
    const { useCase, spaces, lockSchoolTree } = build();

    const result = await useCase.handle({ spaceId: a.id!, newParentId: b.id!, actorId: randomUUID() });

    expect(lockSchoolTree).toHaveBeenCalledWith(school);
    expect(spaces.save).toHaveBeenCalledOnce();
    expect(spaces.updateSubtreePath).toHaveBeenCalledWith(result.oldPath, result.newPath, result.depthDelta);
  });

  it('propage l’échec de la mise à jour des descendants pour annuler la transaction', async () => {
    const { useCase } = build(true);
    const c = Space.createStandard({ parent: root, name: 'C' });
    byId.set(c.id!, c);

    await expect(useCase.handle({ spaceId: c.id!, newParentId: b.id!, actorId: randomUUID() })).rejects.toThrow('db down');
  });
});
