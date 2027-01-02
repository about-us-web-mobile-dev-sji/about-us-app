import { describe, expect, it, vi } from 'vitest';
import type { ObjectStorageGateway } from './application/gateways/i-object-storage.gateway.js';
import { MediaPersistenceService } from './application/services/media-persistence.service.js';
import type { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from './domain/exceptions/invalid-media.exception.js';
import type { MediaRepository } from './domain/repositories/i-media.repository.js';
import { mediathequeConfig } from './infrastructure/mediatheque.config.js';

function service() {
  const storage = {
    putObject: vi.fn(),
    publicUrl: (key: string) => `https://cdn/${key}`,
  } as unknown as ObjectStorageGateway;
  const medias = { save: vi.fn(async (m: unknown) => m) } as unknown as MediaRepository;
  const notifier = { notifyNewDocument: vi.fn() } as unknown as ResourceIndexNotifier;
  return { persistence: new MediaPersistenceService(storage, medias, mediathequeConfig({}), notifier), storage };
}

const photo = (mimeType: string, fileName: string) => ({
  nom: 'Photo de classe',
  categorie: MediaCategorie.PHOTO,
  mimeType,
  fileName,
  body: Buffer.from('image'),
});

describe('Formats de photo (§4.1)', () => {
  it.each([
    ['image/jpeg', 'classe.jpg', 'jpg'],
    ['image/png', 'classe.png', 'png'],
    ['image/heic', 'IMG_0001.HEIC', 'heic'],
    ['image/webp', 'classe.webp', 'webp'],
  ])('accepte %s tel quel', async (mimeType, fileName, ext) => {
    const { persistence, storage } = service();

    const output = await persistence.persist(photo(mimeType, fileName));

    expect(output.typeFichier).toBe(mimeType);
    expect(vi.mocked(storage.putObject).mock.calls[0][0].key.endsWith(`.${ext}`)).toBe(true);
  });

  it('refuse un PDF déclaré comme photo', async () => {
    await expect(service().persistence.persist(photo('application/pdf', 'a.pdf'))).rejects.toBeInstanceOf(
      InvalidMediaException,
    );
  });
});
