import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { SpaceAccessGateway } from './application/gateways/i-space-access.gateway.js';
import { MediaAccessPolicy } from './application/services/media-access.policy.js';
import { Media } from './domain/entities/media.entity.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import { MediaAccessForbiddenException } from './domain/exceptions/media-access-forbidden.exception.js';
import { MediaNotFoundException } from './domain/exceptions/media-not-found.exception.js';
import type { MediaAggregate, MediaRepository } from './domain/repositories/i-media.repository.js';
import type { PendingUploadRepository } from './domain/repositories/i-pending-upload.repository.js';

const PARENT = randomUUID();
const OWN = randomUUID();
const OTHER = randomUUID();
const USER = { id: randomUUID(), globalRole: GlobalRole.USER };
const ADMIN = { id: randomUUID(), globalRole: GlobalRole.SUPER_ADMIN };

const props = {
  nom: 'doc.pdf',
  url: 'https://example.supabase.co/doc.pdf',
  taille: 1,
  typeFichier: 'application/pdf',
  categorie: MediaCategorie.PDF,
  storageKey: 'key',
};

function build(options: { readable?: UUID[]; managed?: UUID[]; medias?: MediaAggregate[]; pendingSpace?: UUID | null } = {}) {
  const spaces: SpaceAccessGateway = {
    readableSpaceIds: vi.fn(async () => options.readable ?? []),
    canManageSpace: vi.fn(async (_actor, spaceId: UUID) => (options.managed ?? []).includes(spaceId)),
  };
  const medias = {
    findById: vi.fn(async (id: UUID) => (options.medias ?? []).find((media) => media.id === id) ?? null),
    findByStorageKey: vi.fn(async () => null),
  } as unknown as MediaRepository;
  const pending = {
    findByKey: vi.fn(async () =>
      options.pendingSpace === undefined
        ? null
        : { key: 'k', mimeType: 'application/pdf', size: 1, espaceId: options.pendingSpace, createdAt: new Date() },
    ),
  } as unknown as PendingUploadRepository;
  return new MediaAccessPolicy(spaces, medias, pending);
}

describe('MediaAccessPolicy — lecture', () => {
  it('donne les espaces lisibles de l’utilisateur, et seulement eux', async () => {
    await expect(build({ readable: [PARENT, OWN] }).readableEspaceIds(USER)).resolves.toEqual([PARENT, OWN]);
  });

  it('laisse un membre lire les ressources d’un espace parent', async () => {
    await expect(build({ readable: [PARENT, OWN] }).assertCanRead(USER, PARENT)).resolves.toBeUndefined();
  });

  it('refuse un espace hors du périmètre de lecture', async () => {
    await expect(build({ readable: [PARENT, OWN] }).assertCanRead(USER, OTHER)).rejects.toBeInstanceOf(
      MediaAccessForbiddenException,
    );
  });

  it('laisse le SUPER_ADMIN tout lire', async () => {
    await expect(build().assertCanRead(ADMIN, OTHER)).resolves.toBeUndefined();
  });
});

describe('MediaAccessPolicy — écriture', () => {
  it('laisse le gestionnaire de l’espace importer', async () => {
    await expect(build({ managed: [OWN] }).assertCanWrite(USER, OWN)).resolves.toBeUndefined();
  });

  it('refuse un simple membre, même si l’espace est lisible', async () => {
    await expect(build({ readable: [OWN] }).assertCanWrite(USER, OWN)).rejects.toBeInstanceOf(
      MediaAccessForbiddenException,
    );
  });

  it('réserve les médias hors espace au SUPER_ADMIN', async () => {
    await expect(build({ managed: [OWN] }).assertCanWrite(USER, undefined)).rejects.toBeInstanceOf(
      MediaAccessForbiddenException,
    );
    await expect(build().assertCanWrite(ADMIN, undefined)).resolves.toBeUndefined();
  });

  it('vérifie l’espace de l’upload en attente à la confirmation', async () => {
    await expect(build({ managed: [OWN], pendingSpace: OTHER }).assertCanConfirm(USER, 'k')).rejects.toBeInstanceOf(
      MediaAccessForbiddenException,
    );
    await expect(build({ managed: [OWN], pendingSpace: OWN }).assertCanConfirm(USER, 'k')).resolves.toBeUndefined();
  });
});

describe('MediaAccessPolicy — suppression', () => {
  const inOwn = Ressource.create({ ...props, espaceId: OWN });
  const inOther = Ressource.create({ ...props, espaceId: OTHER });
  const loose = Media.create(props);

  it('laisse le gestionnaire supprimer une ressource de son espace', async () => {
    await expect(build({ managed: [OWN], medias: [inOwn] }).assertCanDelete(USER, inOwn.id!)).resolves.toBeUndefined();
  });

  it('refuse la suppression dans un autre espace ou hors espace', async () => {
    const policy = build({ managed: [OWN], medias: [inOther, loose] });
    await expect(policy.assertCanDelete(USER, inOther.id!)).rejects.toBeInstanceOf(MediaAccessForbiddenException);
    await expect(policy.assertCanDelete(USER, loose.id!)).rejects.toBeInstanceOf(MediaAccessForbiddenException);
  });

  it('répond 404 pour un média inconnu', async () => {
    await expect(build().assertCanDelete(USER, randomUUID())).rejects.toBeInstanceOf(MediaNotFoundException);
  });
});
