import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportFromUrl } from './application/use-cases/commands/import-from-url/import-from-url.js';
import type { MediaPersistenceService } from './application/services/media-persistence.service.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from './domain/exceptions/invalid-media.exception.js';
import {
  isPrivateAddress,
  PublicUrlFetchPolicy,
} from './infrastructure/network/public-url-fetch-policy.js';

afterEach(() => vi.unstubAllGlobals());

const policy = (addresses: string[]) =>
  new PublicUrlFetchPolicy(false, async () => addresses.map((address) => ({ address })));

describe('PublicUrlFetchPolicy', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1'])(
    'refuse l’adresse privée %s',
    (address) => expect(isPrivateAddress(address)).toBe(true),
  );

  it('accepte une adresse publique', () => {
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
  });

  it('refuse un nom qui résout vers le réseau interne', async () => {
    await expect(policy(['93.184.216.34', '10.0.0.1']).assertAllowed(new URL('https://mixed.example'))).rejects.toThrow(InvalidMediaException);
    await expect(policy(['93.184.216.34']).assertAllowed(new URL('https://ok.example/doc.pdf'))).resolves.toBeUndefined();
  });

  it('refuse les IP littérales privées, les identifiants et les autres schémas', async () => {
    const p = policy([]);
    await expect(p.assertAllowed(new URL('http://169.254.169.254/latest/meta-data'))).rejects.toThrow(InvalidMediaException);
    await expect(p.assertAllowed(new URL('http://[::1]:3000/'))).rejects.toThrow(InvalidMediaException);
    await expect(p.assertAllowed(new URL('https://user:pw@93.184.216.34/'))).rejects.toThrow(InvalidMediaException);
    await expect(p.assertAllowed(new URL('file:///etc/passwd'))).rejects.toThrow(InvalidMediaException);
  });

  it('laisse passer le réseau privé quand le développement local le demande', async () => {
    await expect(new PublicUrlFetchPolicy(true).assertAllowed(new URL('http://localhost:9000/x'))).resolves.toBeUndefined();
  });
});

describe('ImportFromUrl et redirections', () => {
  it('vérifie chaque saut de redirection', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const persistence = { persist: vi.fn() } as unknown as MediaPersistenceService;
    const useCase = new ImportFromUrl(persistence, {
      assertAllowed: async (url) => {
        if (url.hostname === '127.0.0.1') throw new InvalidMediaException('private');
      },
    });

    await expect(
      useCase.handle({ nom: 'x', categorie: MediaCategorie.PDF, sourceUrl: 'https://public.example/doc.pdf' }),
    ).rejects.toThrow(InvalidMediaException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(persistence.persist).not.toHaveBeenCalled();
  });
});
