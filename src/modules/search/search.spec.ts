import { randomUUID, type UUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiChatReference } from '../chat/application/gateways/i-ai-chat.gateway.js';
import { Ressource } from '../mediatheque/domain/entities/ressource.entity.js';
import { MediaCategorie } from '../mediatheque/domain/enums/media-categorie.enum.js';
import type { MediaRepository } from '../mediatheque/domain/repositories/i-media.repository.js';
import { aiServiceConfig } from '../mediatheque/infrastructure/ai-service.config.js';
import type { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { PassageSearchGateway } from './application/gateways/i-passage-search.gateway.js';
import { SearchCorpus } from './application/use-cases/queries/search-corpus/search-corpus.js';
import { HttpPassageSearch } from './infrastructure/http/http-passage-search.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ME = { id: randomUUID(), globalRole: GlobalRole.USER };
const PARENT = randomUUID();
const OWN = randomUUID();
const OTHER = randomUUID();

const passage = (espaceId: UUID): AiChatReference => ({
  resourceId: randomUUID(),
  espaceId,
  version: 1,
  page: 1,
  text: 'Horaires',
});

function build(readable: UUID[], passages: AiChatReference[] = []) {
  const doc = Ressource.create({
    nom: 'Règlement intérieur.pdf',
    url: 'https://example.supabase.co/r.pdf',
    taille: 1,
    typeFichier: 'application/pdf',
    categorie: MediaCategorie.PDF,
    storageKey: 'k',
    espaceId: PARENT,
  });
  const medias = { searchInEspaces: vi.fn(async () => [doc]) } as unknown as MediaRepository;
  const search: PassageSearchGateway = { search: vi.fn(async () => passages) };
  const scope = { resolve: vi.fn(async () => readable) } as unknown as ReadableSpacesResolver;
  return { useCase: new SearchCorpus(scope, medias, search), medias, search };
}

describe('SearchCorpus', () => {
  it('cherche documents et passages dans les espaces lisibles (le sien et ses parents)', async () => {
    const { useCase, medias, search } = build([PARENT, OWN], [passage(PARENT)]);

    const result = await useCase.handle(ME, { query: ' règlement ', categorie: 'pdf' });

    expect(medias.searchInEspaces).toHaveBeenCalledWith([PARENT, OWN], 'règlement', { categorie: 'pdf', limit: 10 });
    expect(search.search).toHaveBeenCalledWith({
      query: 'règlement',
      allowedEspaceIds: [PARENT, OWN],
      espaceId: undefined,
      limit: 10,
    });
    expect(result.documents[0]).toMatchObject({ nom: 'Règlement intérieur.pdf', espaceId: PARENT });
    expect(result.passages).toHaveLength(1);
  });

  it('restreint à l’espace demandé seulement s’il est lisible', async () => {
    const { useCase, medias } = build([PARENT, OWN]);

    const outside = await useCase.handle(ME, { query: 'x', espaceId: OTHER });

    expect(outside).toEqual({ documents: [], passages: [] });
    expect(medias.searchInEspaces).not.toHaveBeenCalled();

    await useCase.handle(ME, { query: 'x', espaceId: OWN });
    expect(medias.searchInEspaces).toHaveBeenCalledWith([OWN], 'x', { categorie: undefined, limit: 10 });
  });

  it('écarte un passage hors périmètre renvoyé par erreur', async () => {
    const { useCase } = build([OWN], [passage(OWN), passage(OTHER)]);

    const result = await useCase.handle(ME, { query: 'x' });

    expect(result.passages.map((p) => p.espaceId)).toEqual([OWN]);
  });

  it('ne cherche rien sans espace lisible', async () => {
    const { useCase, search } = build([]);

    expect(await useCase.handle(ME, { query: 'x' })).toEqual({ documents: [], passages: [] });
    expect(search.search).not.toHaveBeenCalled();
  });
});

describe('HttpPassageSearch', () => {
  it('appelle POST /search du service IA avec le périmètre', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [passage(OWN)] }) });
    vi.stubGlobal('fetch', fetchMock);
    const gateway = new HttpPassageSearch(
      aiServiceConfig({ AI_SERVICE_URL: 'http://localhost:8000', AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789' }),
    );

    const results = await gateway.search({ query: 'q', allowedEspaceIds: [OWN], limit: 5 });

    expect(results).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/search');
    expect(JSON.parse(init.body as string)).toEqual({ query: 'q', allowedEspaceIds: [OWN], limit: 5 });
  });
});
