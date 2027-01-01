import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import type { MediaPersistenceService } from './application/services/media-persistence.service.js';
import { ReplaceMedia } from './application/use-cases/commands/replace-media/replace-media.js';
import { ListMediaVersions } from './application/use-cases/queries/list-media-versions/list-media-versions.js';
import type { MediaVersion } from './domain/entities/media-version.js';
import { Media } from './domain/entities/media.entity.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from './domain/exceptions/invalid-media.exception.js';
import type { MediaAggregate, MediaRepository } from './domain/repositories/i-media.repository.js';
import type { MediaVersionRepository } from './domain/repositories/i-media-version.repository.js';

const ESPACE = randomUUID();
const ACTOR = randomUUID();

function setup(media: MediaAggregate | null) {
  const saved: MediaAggregate[] = [];
  const history: MediaVersion[] = [];
  const medias = {
    findById: vi.fn(async () => media),
    save: vi.fn(async (m: MediaAggregate) => (saved.push(m), m)),
  } as unknown as MediaRepository;
  const versions: MediaVersionRepository = {
    save: vi.fn(async (v: MediaVersion) => (history.push(v), v)),
    listByMedia: vi.fn(async () => [...history].reverse()),
  };
  const persistence = {
    store: vi.fn(async (input: { nom: string; categorie: MediaCategorie; espaceId?: UUID }) => ({
      nom: input.nom,
      url: 'https://example.supabase.co/v2.pdf',
      taille: 2048,
      typeFichier: 'application/pdf',
      categorie: input.categorie,
      storageKey: `espaces/${input.espaceId}/v2.pdf`,
    })),
  } as unknown as MediaPersistenceService;
  const notifier = { notifyNewDocument: vi.fn() } as unknown as ResourceIndexNotifier;
  return {
    replace: new ReplaceMedia(medias, versions, persistence, notifier),
    list: new ListMediaVersions(medias, versions),
    saved,
    history,
    persistence,
    notifier,
  };
}

const v1 = () =>
  Ressource.reconstitute({
    id: randomUUID(),
    espaceId: ESPACE,
    nom: 'Règlement.pdf',
    url: 'https://example.supabase.co/v1.pdf',
    taille: 1024,
    typeFichier: 'application/pdf',
    categorie: MediaCategorie.PDF,
    storageKey: `espaces/${ESPACE}/v1.pdf`,
    version: '1',
    createdAt: new Date('2026-12-01T00:00:00Z'),
  });

const body = {
  categorie: MediaCategorie.PDF,
  fileName: 'reglement-2027.pdf',
  mimeType: 'application/pdf',
  contentBase64: Buffer.from('%PDF-1.7').toString('base64'),
};

describe('ReplaceMedia', () => {
  it('crée la version 2 du même document, garde la version 1 et réindexe', async () => {
    const media = v1();
    const { replace, saved, history, persistence, notifier } = setup(media);

    const output = await replace.handle({ ...body, id: media.id!, actorId: ACTOR });

    expect(output).toMatchObject({ id: media.id, version: '2', previousVersion: '1', nom: 'Règlement.pdf' });
    expect(persistence.store).toHaveBeenCalledWith(
      expect.objectContaining({ espaceId: ESPACE, nom: 'Règlement.pdf' }),
      { replacing: media.id },
    );
    expect(history[0]).toMatchObject({
      mediaId: media.id,
      version: '1',
      url: 'https://example.supabase.co/v1.pdf',
      replacedBy: ACTOR,
    });
    expect(saved[0].toPrimitives()).toMatchObject({ version: '2', url: 'https://example.supabase.co/v2.pdf', taille: 2048 });
    expect(notifier.notifyNewDocument).toHaveBeenCalledWith(saved[0]);
  });

  it('refuse un média hors espace', async () => {
    const loose = Media.create({
      nom: 'logo.webp',
      url: 'https://x/logo.webp',
      taille: 1,
      typeFichier: 'image/webp',
      categorie: MediaCategorie.PHOTO,
      storageKey: 'medias/logo.webp',
    });
    const { replace } = setup(loose);

    await expect(replace.handle({ ...body, id: loose.id!, actorId: ACTOR })).rejects.toBeInstanceOf(
      InvalidMediaException,
    );
  });
});

describe('ListMediaVersions', () => {
  it('donne la version courante et les précédentes, la plus récente d’abord', async () => {
    const media = v1();
    const { replace, list } = setup(media);
    await replace.handle({ ...body, id: media.id!, actorId: ACTOR });
    await replace.handle({ ...body, id: media.id!, actorId: ACTOR });

    const versions = await list.handle(media.id!);

    expect(versions.current.version).toBe('3');
    expect(versions.previous.map((v) => v.version)).toEqual(['2', '1']);
  });
});
