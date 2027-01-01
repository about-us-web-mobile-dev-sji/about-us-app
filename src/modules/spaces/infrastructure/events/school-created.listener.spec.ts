import { describe, expect, it, vi } from 'vitest';
import { SchoolCreatedEvent } from '../../../school/application/events/school-created.event.js';
import type { EnsureSchoolRootUseCase } from '../../application/use-cases/commands/ensure-school-root/ensure-school-root.js';
import { SchoolCreatedListener } from './school-created.listener.js';

describe('SchoolCreatedListener', () => {
  it('crée l’espace racine de l’école créée', async () => {
    const ensure = { handle: vi.fn(async () => ({})) } as unknown as EnsureSchoolRootUseCase;
    await new SchoolCreatedListener(ensure).handle(new SchoolCreatedEvent('11111111-1111-4111-8111-111111111111', 'École'));
    expect(ensure.handle).toHaveBeenCalledWith({ schoolId: '11111111-1111-4111-8111-111111111111', name: 'École' });
  });

  it('ne fait pas échouer la création de l’école si la racine échoue', async () => {
    const ensure = { handle: vi.fn(async () => { throw new Error('db'); }) } as unknown as EnsureSchoolRootUseCase;
    await expect(new SchoolCreatedListener(ensure).handle(new SchoolCreatedEvent('x', 'École'))).resolves.toBeUndefined();
  });
});
