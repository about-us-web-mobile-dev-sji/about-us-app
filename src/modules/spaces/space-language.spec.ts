import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Space } from './domain/entities/space.js';

describe('Langue d’un espace (§4.1)', () => {
  const root = Space.reconstitute({ ...Space.createRoot({ schoolId: randomUUID(), name: 'École' }).toPrimitives(), id: randomUUID() });

  it('vaut fr par défaut et se transmet aux sous-espaces', () => {
    const english = Space.createStandard({ parent: root, name: 'English section', langue: 'EN' });
    const child = Space.createStandard({ parent: english, name: 'Grade 6' });

    expect(root.langue).toBe('fr');
    expect(english.langue).toBe('en');
    expect(child.langue).toBe('en');
  });
});
