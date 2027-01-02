import { randomUUID, type UUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiIndexerGateway } from './application/gateways/i-ai-indexer.gateway.js';
import { ListRessources } from './application/use-cases/queries/list-ressources/list-ressources.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import type { MediaRepository } from './domain/repositories/i-media.repository.js';
import { aiServiceConfig } from './infrastructure/ai-service.config.js';
import { HttpAiIndexer } from './infrastructure/http/http-ai-indexer.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ESPACE = randomUUID();
const ressource = (id: UUID) =>
  Ressource.reconstitute({
    id,
    espaceId: ESPACE,
    nom: 'doc.pdf',
    url: 'https://example.supabase.co/doc.pdf',
    taille: 1,
    typeFichier: 'application/pdf',
    categorie: MediaCategorie.PDF,
    storageKey: `k-${id}`,
    version: '1',
    createdAt: new Date(),
  });

describe('ListRessources — état de traitement', () => {
  it('joint l’état de chaque document, unknown quand le service IA ne le connaît pas', async () => {
    const indexed = randomUUID();
    const waiting = randomUUID();
    const medias = {
      findByEspaceIds: vi.fn(async () => [ressource(indexed), ressource(waiting)]),
    } as unknown as MediaRepository;
    const aiIndexer = {
      statuses: vi.fn(async () => new Map([[indexed, { status: 'indexed' as const, version: 1 }]])),
    } as unknown as AiIndexerGateway;

    const { items } = await new ListRessources(medias, aiIndexer).handle({ espaceIds: [ESPACE] });

    expect(aiIndexer.statuses).toHaveBeenCalledWith([indexed, waiting]);
    expect(items.map((item) => item.indexing.status)).toEqual(['indexed', 'unknown']);
  });
});

describe('ListRessources — plusieurs espaces', () => {
  it('cherche dans tous les espaces donnés, avec le terme de recherche', async () => {
    const other = randomUUID();
    const medias = { findByEspaceIds: vi.fn(async () => []) } as unknown as MediaRepository;
    const aiIndexer = { statuses: vi.fn(async () => new Map()) } as unknown as AiIndexerGateway;

    await new ListRessources(medias, aiIndexer).handle({ espaceIds: [ESPACE, other], search: 'cours' });

    expect(medias.findByEspaceIds).toHaveBeenCalledWith([ESPACE, other], 'cours');
  });

  it('ne renvoie rien sans interroger la base quand aucun espace n’est lisible', async () => {
    const medias = { findByEspaceIds: vi.fn() } as unknown as MediaRepository;
    const aiIndexer = { statuses: vi.fn() } as unknown as AiIndexerGateway;

    await expect(new ListRessources(medias, aiIndexer).handle({ espaceIds: [] })).resolves.toEqual({ items: [] });
    expect(medias.findByEspaceIds).not.toHaveBeenCalled();
  });
});

describe('HttpAiIndexer.statuses', () => {
  const enabled = () =>
    new HttpAiIndexer(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    );

  it('interroge le service IA par lots de 200', async () => {
    const ids = Array.from({ length: 250 }, () => randomUUID());
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const { resourceIds } = JSON.parse(init.body as string) as { resourceIds: string[] };
      return {
        ok: true,
        json: async () => ({
          statuses: Object.fromEntries(resourceIds.map((id) => [id, { status: 'pending' }])),
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const statuses = await enabled().statuses(ids);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/internal/resources/statuses');
    expect(statuses.size).toBe(250);
    expect(statuses.get(ids[249])).toEqual({ status: 'pending' });
  });

  it('ne fait jamais échouer la liste quand le service IA est indisponible', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    await expect(enabled().statuses([randomUUID()])).resolves.toEqual(new Map());
    await expect(new HttpAiIndexer(aiServiceConfig({})).statuses([randomUUID()])).resolves.toEqual(new Map());
  });
});
