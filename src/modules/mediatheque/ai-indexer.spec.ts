import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectStorageGateway } from './application/gateways/i-object-storage.gateway.js';
import { MediaPersistenceService } from './application/services/media-persistence.service.js';
import { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import { ConfirmUpload } from './application/use-cases/commands/confirm-upload/confirm-upload.js';
import { ImportFromUrl } from './application/use-cases/commands/import-from-url/import-from-url.js';
import { ImportLocal } from './application/use-cases/commands/import-local/import-local.js';
import { Media } from './domain/entities/media.entity.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import type {
  MediaAggregate,
  MediaRepository,
} from './domain/repositories/i-media.repository.js';
import type { PendingUploadRepository } from './domain/repositories/i-pending-upload.repository.js';
import { aiServiceConfig } from './infrastructure/ai-service.config.js';
import { HttpAiIndexer } from './infrastructure/http/http-ai-indexer.js';
import {
  mediathequeConfig,
  type MediathequeConfig,
} from './infrastructure/mediatheque.config.js';

const PUBLIC_BASE_URL =
  'https://example.supabase.co/storage/v1/object/public/mediatheque';

function storageConfig(): MediathequeConfig {
  return {
    ...mediathequeConfig({
      SUPABASE_URL: 'https://example.supabase.co',
      S3_ENDPOINT: 'https://example.storage.supabase.co/storage/v1/s3',
      S3_REGION: 'eu-west-1',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_BUCKET: 'mediatheque',
      S3_ALLOWED_MIME_TYPES: 'application/pdf,image/webp',
    }),
    publicBaseUrl: PUBLIC_BASE_URL,
  };
}

function stubFetch(status = 202, body: unknown = { status: 'accepted' }) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('aiServiceConfig / mediathequeConfig', () => {
  it('derives the Supabase public object URL expected by the AI service', () => {
    expect(storageConfig().publicBaseUrl).toBe(PUBLIC_BASE_URL);
  });

  it('is enabled only when both URL and token are set', () => {
    expect(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000/',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    ).toMatchObject({
      baseUrl: 'http://localhost:8000',
      enabled: true,
      timeoutMs: 10000,
    });
    expect(
      aiServiceConfig({ AI_SERVICE_URL: 'http://localhost:8000' }).enabled,
    ).toBe(false);
  });
});

describe('HttpAiIndexer', () => {
  it('posts the camelCase contract with the internal Bearer token', async () => {
    const fetchMock = stubFetch(202, {
      resourceId: randomUUID(),
      version: 2,
      status: 'accepted',
    });
    const resourceId = randomUUID();
    const espaceId = randomUUID();

    await new HttpAiIndexer(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    ).notifyResource({
      resourceId,
      espaceId,
      nom: 'Règlement.pdf',
      url: `${PUBLIC_BASE_URL}/espaces/${espaceId}/doc.pdf`,
      version: 2,
      mimeType: 'application/pdf',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/internal/resources');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-internal-token-0123456789',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      resourceId,
      espaceId,
      nom: 'Règlement.pdf',
      url: `${PUBLIC_BASE_URL}/espaces/${espaceId}/doc.pdf`,
      version: 2,
      mimeType: 'application/pdf',
    });
  });

  it('throws on a definitive AI service error and does nothing when disabled', async () => {
    const fetchMock = stubFetch(422, { detail: 'Source URL not allowed' });
    const indexer = new HttpAiIndexer(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    );
    await expect(
      indexer.notifyResource({
        resourceId: randomUUID(),
        espaceId: randomUUID(),
        nom: 'doc.pdf',
        url: 'http://bad',
        version: 1,
        mimeType: 'application/pdf',
      }),
    ).rejects.toThrow(/HTTP 422/);

    fetchMock.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await new HttpAiIndexer(aiServiceConfig({})).notifyResource({
      resourceId: randomUUID(),
      espaceId: randomUUID(),
      nom: 'doc.pdf',
      url: 'http://bad',
      version: 1,
      mimeType: 'application/pdf',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('HttpAiIndexer.removeResource', () => {
  const enabled = () =>
    new HttpAiIndexer(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    );

  it('sends DELETE /internal/resources/:id with the internal Bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204, text: async () => '' });
    vi.stubGlobal('fetch', fetchMock);
    const resourceId = randomUUID();

    await enabled().removeResource(resourceId);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:8000/internal/resources/${resourceId}`);
    expect(init.method).toBe('DELETE');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer test-internal-token-0123456789' });
  });

  it('throws when the AI service refuses, and does nothing when disabled', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(enabled().removeResource(randomUUID())).rejects.toThrow(/could not remove/);

    fetchMock.mockClear();
    await new HttpAiIndexer(aiServiceConfig({})).removeResource(randomUUID());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('ResourceIndexNotifier', () => {
  it('skips medias without an espaceId', async () => {
    const gateway = { notifyResource: vi.fn(), removeResource: vi.fn(), statuses: vi.fn(async () => new Map()) };
    await new ResourceIndexNotifier(gateway).notifyNewDocument(
      Media.reconstitute({
        id: randomUUID(),
        nom: 'doc',
        url: `${PUBLIC_BASE_URL}/medias/doc.pdf`,
        taille: 10,
        typeFichier: 'application/pdf',
        categorie: MediaCategorie.PDF,
        storageKey: 'medias/doc.pdf',
        version: '1',
        createdAt: new Date(),
      }),
    );
    expect(gateway.notifyResource).not.toHaveBeenCalled();
  });

  it('converts a string version to a positive integer', async () => {
    const gateway = { notifyResource: vi.fn().mockResolvedValue(undefined), removeResource: vi.fn(), statuses: vi.fn(async () => new Map()) };
    const espaceId = randomUUID();
    const resource = Ressource.reconstitute({
      id: randomUUID(),
      nom: 'doc',
      url: `${PUBLIC_BASE_URL}/espaces/${espaceId}/doc.pdf`,
      taille: 10,
      typeFichier: 'application/pdf',
      categorie: MediaCategorie.PDF,
      storageKey: `espaces/${espaceId}/doc.pdf`,
      version: '3',
      createdAt: new Date(),
      espaceId,
    });
    await new ResourceIndexNotifier(gateway).notifyNewDocument(resource);
    expect(gateway.notifyResource).toHaveBeenCalledWith(
      expect.objectContaining({ version: 3, espaceId, nom: 'doc' }),
    );
  });

  it('swallows AI service failures so the import still succeeds', async () => {
    const errorSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const gateway = {
      notifyResource: vi.fn().mockRejectedValue(new Error('HTTP 503')),
      removeResource: vi.fn(),
      statuses: vi.fn(async () => new Map()),
    };
    const espaceId = randomUUID();
    const resource = Ressource.reconstitute({
      id: randomUUID(),
      nom: 'doc',
      url: `${PUBLIC_BASE_URL}/espaces/${espaceId}/doc.pdf`,
      taille: 10,
      typeFichier: 'application/pdf',
      categorie: MediaCategorie.PDF,
      storageKey: `espaces/${espaceId}/doc.pdf`,
      version: '1',
      createdAt: new Date(),
      espaceId,
    });
    await expect(
      new ResourceIndexNotifier(gateway).notifyNewDocument(resource),
    ).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe('mediatheque -> AI service communication', () => {
  const espaceId = randomUUID();

  function wiring() {
    const fetchMock = stubFetch();
    const storage = {
      putObject: vi.fn().mockResolvedValue(undefined),
      publicUrl: (key: string) => `${PUBLIC_BASE_URL}/${key}`,
      deleteObject: vi.fn(),
    } as unknown as ObjectStorageGateway;
    const medias = {
      findBySha256InEspace: vi.fn(async () => null),
      save: vi.fn().mockImplementation(async (m: MediaAggregate) => m),
      findByStorageKey: vi.fn().mockResolvedValue(null),
    } as unknown as MediaRepository;
    const pending = {
      findByKey: vi.fn(),
      deleteByKey: vi.fn(),
    } as unknown as PendingUploadRepository;
    const notifier = new ResourceIndexNotifier(
      new HttpAiIndexer(
        aiServiceConfig({
          AI_SERVICE_URL: 'http://localhost:8000',
          AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
        }),
      ),
    );
    const persistence = new MediaPersistenceService(
      storage,
      medias,
      storageConfig(),
      notifier,
    );
    return {
      fetchMock,
      storage,
      medias,
      pending,
      notifier,
      persistence,
    };
  }

  it('posts on import-local when the document belongs to an espace', async () => {
    const { fetchMock, persistence } = wiring();
    const result = await new ImportLocal(persistence).handle({
      nom: 'Règlement',
      categorie: MediaCategorie.PDF,
      fileName: 'reglement.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4').toString('base64'),
      espaceId,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      resourceId: result.id,
      espaceId,
      url: result.url,
      version: 1,
      mimeType: 'application/pdf',
    });
  });

  it('posts on import-url with the persisted public Supabase URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: URL | string) => {
        const url = input.toString();
        if (url === 'https://source.example.com/doc.pdf') {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/pdf' }),
            arrayBuffer: async () => Buffer.from('%PDF-1.4').buffer,
          });
        }
        return Promise.resolve({
          ok: true,
          status: 202,
          json: async () => ({ status: 'accepted' }),
          text: async () => '',
        });
      }),
    );

    const storage = {
      putObject: vi.fn().mockResolvedValue(undefined),
      publicUrl: (key: string) => `${PUBLIC_BASE_URL}/${key}`,
    } as unknown as ObjectStorageGateway;
    const medias = {
      findBySha256InEspace: vi.fn(async () => null),
      save: vi.fn().mockImplementation(async (m: MediaAggregate) => m),
    } as unknown as MediaRepository;
    const persistence = new MediaPersistenceService(
      storage,
      medias,
      storageConfig(),
      new ResourceIndexNotifier(
        new HttpAiIndexer(
          aiServiceConfig({
            AI_SERVICE_URL: 'http://localhost:8000',
            AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
          }),
        ),
      ),
    );
    const result = await new ImportFromUrl(persistence, {
      assertAllowed: async () => undefined,
    }).handle({
      nom: 'Règlement',
      categorie: MediaCategorie.PDF,
      sourceUrl: 'https://source.example.com/doc.pdf',
      espaceId,
    });

    const aiCalls = (
      globalThis.fetch as ReturnType<typeof vi.fn>
    ).mock.calls.filter(
      ([url]) => url === 'http://localhost:8000/internal/resources',
    );
    expect(aiCalls).toHaveLength(1);
    expect(JSON.parse(aiCalls[0][1].body as string)).toMatchObject({
      resourceId: result.id,
      espaceId,
      url: result.url,
      mimeType: 'application/pdf',
    });
    expect(aiCalls[0][1].headers).toMatchObject({
      Authorization: 'Bearer test-internal-token-0123456789',
    });
    expect(result.espaceId).toBe(espaceId);
  });

  it('posts once on confirm-upload and not on duplicate confirm', async () => {
    const { fetchMock, storage, medias, pending, notifier } = wiring();
    const key = `espaces/${espaceId}/${randomUUID()}-doc.pdf`;
    pending.findByKey = vi.fn().mockResolvedValue({
      key,
      mimeType: 'application/pdf',
      size: 100,
      espaceId,
      createdAt: new Date(),
    });
    const confirmUpload = new ConfirmUpload(storage, pending, medias, notifier);
    const first = await confirmUpload.handle({
      key,
      nom: 'Règlement',
      categorie: MediaCategorie.PDF,
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    medias.findByStorageKey = vi.fn().mockResolvedValue(
      Ressource.reconstitute({
        id: first.id,
        nom: first.nom,
        url: first.url,
        taille: first.taille,
        typeFichier: first.typeFichier,
        categorie: first.categorie,
        storageKey: key,
        version: '1',
        createdAt: first.createdAt,
        espaceId,
      }),
    );
    await confirmUpload.handle({
      key,
      nom: 'Règlement',
      categorie: MediaCategorie.PDF,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
