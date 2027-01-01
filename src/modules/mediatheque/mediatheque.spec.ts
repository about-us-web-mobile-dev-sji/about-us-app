import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectStorageGateway } from './application/gateways/i-object-storage.gateway.js';
import type { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import { ConfirmUpload } from './application/use-cases/commands/confirm-upload/confirm-upload.js';
import { DeleteMedia } from './application/use-cases/commands/delete-media/delete-media.js';
import { RegisterInternalResource } from './application/use-cases/commands/register-internal-resource/register-internal-resource.js';
import { RequestPresignedUrl } from './application/use-cases/commands/request-presigned-url/request-presigned-url.js';
import { Media } from './domain/entities/media.entity.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from './domain/exceptions/invalid-media.exception.js';
import { MediaNotFoundException } from './domain/exceptions/media-not-found.exception.js';
import type { MediaRepository } from './domain/repositories/i-media.repository.js';
import type { PendingUploadRepository } from './domain/repositories/i-pending-upload.repository.js';
import type { MediathequeConfig } from './infrastructure/mediatheque.config.js';

const config: MediathequeConfig = {
  configured: true,
  endpoint: 'https://example.storage.supabase.co/storage/v1/s3',
  region: 'eu-west-1',
  accessKeyId: 'key',
  secretAccessKey: 'secret',
  bucket: 'media',
  publicBaseUrl: 'https://example.supabase.co/storage/v1/object/public/media',
  maxFileSizeBytes: 1024,
  allowedMimeTypes: ['image/png', 'application/pdf'],
};

describe('RequestPresignedUrl', () => {
  it('rejects disallowed mime types', async () => {
    const storage = {
      createUploadUrl: vi.fn(),
    } as unknown as ObjectStorageGateway;
    const pending = { save: vi.fn() } as unknown as PendingUploadRepository;
    const useCase = new RequestPresignedUrl(storage, pending, config);

    await expect(
      useCase.handle({
        fileName: 'a.txt',
        mimeType: 'text/plain',
        size: 10,
      }),
    ).rejects.toBeInstanceOf(InvalidMediaException);
  });

  it('returns uploadUrl and key for a valid request', async () => {
    const storage = {
      createUploadUrl: vi.fn().mockResolvedValue('https://upload'),
    } as unknown as ObjectStorageGateway;
    const pending = {
      save: vi.fn().mockImplementation(async (p) => p),
    } as unknown as PendingUploadRepository;
    const useCase = new RequestPresignedUrl(storage, pending, config);

    const result = await useCase.handle({
      fileName: 'photo.png',
      mimeType: 'image/png',
      size: 100,
    });

    expect(result.uploadUrl).toBe('https://upload');
    expect(result.key).toContain('medias/');
    expect(pending.save).toHaveBeenCalledOnce();
  });
});

describe('ConfirmUpload', () => {
  it('creates a media entry from a pending upload', async () => {
    const key = `medias/${randomUUID()}-photo.png`;
    const storage = {
      publicUrl: (k: string) => `https://cdn/${k}`,
    } as unknown as ObjectStorageGateway;
    const pending = {
      findByKey: vi.fn().mockResolvedValue({
        key,
        mimeType: 'image/png',
        size: 100,
        espaceId: null,
        createdAt: new Date(),
      }),
      deleteByKey: vi.fn(),
    } as unknown as PendingUploadRepository;
    const medias = {
      findByStorageKey: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockImplementation(async (m: Media) =>
        Media.reconstitute({ ...m.toPrimitives(), id: randomUUID() }),
      ),
    } as unknown as MediaRepository;

    const notifier = {
      notifyNewDocument: vi.fn().mockResolvedValue(undefined),
    } as unknown as ResourceIndexNotifier;

    const result = await new ConfirmUpload(
      storage,
      pending,
      medias,
      notifier,
    ).handle({
      key,
      nom: 'Photo test',
      categorie: MediaCategorie.PHOTO,
    });
    expect(result.url).toBe(`https://cdn/${key}`);
    expect(result.nom).toBe('Photo test');
    expect(result.categorie).toBe(MediaCategorie.PHOTO);
    expect(result.taille).toBe(100);
    expect(pending.deleteByKey).toHaveBeenCalledWith(key);
    expect(notifier.notifyNewDocument).toHaveBeenCalledOnce();
  });
});

describe('DeleteMedia', () => {
  const props = {
    nom: 'a',
    url: 'https://cdn/a',
    taille: 1,
    typeFichier: 'application/pdf',
    categorie: MediaCategorie.PDF,
    storageKey: 'espaces/e/a',
    version: '1',
    createdAt: new Date(),
  };
  const indexer = () => ({ notifyResource: vi.fn(), removeResource: vi.fn(), statuses: vi.fn(async () => new Map()) });

  it('removes a resource from the RAG index, then soft-deletes it', async () => {
    const id = randomUUID();
    const aiIndexer = indexer();
    const order: string[] = [];
    aiIndexer.removeResource.mockImplementation(async () => void order.push('index'));
    const medias = {
      findById: vi.fn().mockResolvedValue(Ressource.reconstitute({ ...props, id, espaceId: randomUUID() })),
      softDeleteById: vi.fn(async () => (order.push('row'), true)),
    } as unknown as MediaRepository;

    await new DeleteMedia(aiIndexer, medias).handle({ id });

    expect(aiIndexer.removeResource).toHaveBeenCalledWith(id);
    expect(medias.softDeleteById).toHaveBeenCalledWith(id);
    expect(order).toEqual(['index', 'row']);
  });

  it('keeps the media when the AI service cannot remove it', async () => {
    const id = randomUUID();
    const aiIndexer = indexer();
    aiIndexer.removeResource.mockRejectedValue(new Error('AI down'));
    const medias = {
      findById: vi.fn().mockResolvedValue(Ressource.reconstitute({ ...props, id, espaceId: randomUUID() })),
      softDeleteById: vi.fn(),
    } as unknown as MediaRepository;

    await expect(new DeleteMedia(aiIndexer, medias).handle({ id })).rejects.toThrow('AI down');
    expect(medias.softDeleteById).not.toHaveBeenCalled();
  });

  it('soft-deletes a media outside any space without calling the AI service', async () => {
    const id = randomUUID();
    const aiIndexer = indexer();
    const medias = {
      findById: vi.fn().mockResolvedValue(Media.reconstitute({ ...props, id })),
      softDeleteById: vi.fn().mockResolvedValue(true),
    } as unknown as MediaRepository;

    await new DeleteMedia(aiIndexer, medias).handle({ id });

    expect(aiIndexer.removeResource).not.toHaveBeenCalled();
    expect(medias.softDeleteById).toHaveBeenCalledWith(id);
  });

  it('throws when media is missing', async () => {
    const medias = {
      findById: vi.fn().mockResolvedValue(null),
    } as unknown as MediaRepository;

    await expect(
      new DeleteMedia(indexer(), medias).handle({ id: randomUUID() }),
    ).rejects.toBeInstanceOf(MediaNotFoundException);
  });
});

describe('RegisterInternalResource', () => {
  it('registers a resource with the internal contract fields', async () => {
    const resourceId = randomUUID();
    const espaceId = randomUUID();
    const medias = {
      findById: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockImplementation(async (m: Ressource) => m),
    } as unknown as MediaRepository;

    const result = await new RegisterInternalResource(medias).handle({
      resource_id: resourceId,
      espace_id: espaceId,
      url: 'https://example.supabase.co/storage/v1/object/public/mediatheque/espaces/a/photo.webp',
      version: '1',
      mime_type: 'image/webp',
    });

    expect(result).toEqual({
      resource_id: resourceId,
      espace_id: espaceId,
      url: 'https://example.supabase.co/storage/v1/object/public/mediatheque/espaces/a/photo.webp',
      version: '1',
      mime_type: 'image/webp',
    });
    expect(medias.save).toHaveBeenCalledOnce();
  });
});
