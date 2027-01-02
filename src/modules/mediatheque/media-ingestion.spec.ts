import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectStorageGateway } from './application/gateways/i-object-storage.gateway.js';
import type { VirusScannerGateway } from './application/gateways/i-virus-scanner.gateway.js';
import { MediaPersistenceService } from './application/services/media-persistence.service.js';
import type { ResourceIndexNotifier } from './application/services/resource-index-notifier.js';
import { Ressource } from './domain/entities/ressource.entity.js';
import { MediaCategorie } from './domain/enums/media-categorie.enum.js';
import type { MediaAggregate, MediaRepository } from './domain/repositories/i-media.repository.js';
import { ClamdVirusScanner, parseReply } from './infrastructure/antivirus/clamd-virus-scanner.js';
import { mediathequeConfig } from './infrastructure/mediatheque.config.js';

const ESPACE = randomUUID();
const body = Buffer.from('%PDF-1.7 règlement');
const sha = createHash('sha256').update(body).digest('hex');
const input = { nom: 'Règlement', categorie: MediaCategorie.PDF, mimeType: 'application/pdf', fileName: 'r.pdf', body, espaceId: ESPACE };

function service(options: { existing?: MediaAggregate | null; scanner?: VirusScannerGateway } = {}) {
  const storage = { putObject: vi.fn(), publicUrl: (key: string) => `https://cdn/${key}` } as unknown as ObjectStorageGateway;
  const medias = {
    findBySha256InEspace: vi.fn(async () => options.existing ?? null),
    save: vi.fn(async (m: MediaAggregate) => m),
  } as unknown as MediaRepository;
  const notifier = { notifyNewDocument: vi.fn() } as unknown as ResourceIndexNotifier;
  return {
    persistence: new MediaPersistenceService(storage, medias, mediathequeConfig({}), notifier, options.scanner),
    storage,
    medias,
  };
}

const existing = Ressource.create({
  nom: 'Règlement 2026',
  url: 'https://cdn/x.pdf',
  taille: body.length,
  typeFichier: 'application/pdf',
  categorie: MediaCategorie.PDF,
  storageKey: 'x',
  espaceId: ESPACE,
});

describe('Ingestion : empreinte, doublons, antivirus (§5.2)', () => {
  it('enregistre l’empreinte SHA-256 du fichier', async () => {
    const { persistence, medias } = service();

    await persistence.persist(input);

    expect(medias.findBySha256InEspace).toHaveBeenCalledWith(ESPACE, sha);
    expect(vi.mocked(medias.save).mock.calls[0][0].toPrimitives().sha256).toBe(sha);
  });

  it('refuse un doublon dans le même espace, sans rien stocker', async () => {
    const { persistence, storage } = service({ existing });

    await expect(persistence.persist(input)).rejects.toMatchObject({
      code: 'MEDIA_DUPLICATE',
      statusCode: 409,
      details: { nom: 'Règlement 2026' },
    });
    expect(storage.putObject).not.toHaveBeenCalled();
  });

  it('accepte le même contenu quand on remplace ce document lui-même', async () => {
    const { persistence } = service({ existing });

    await expect(persistence.store(input, { replacing: existing.id })).resolves.toMatchObject({ sha256: sha });
  });

  it('refuse un fichier infecté et ne stocke rien quand l’antivirus est injoignable', async () => {
    const infected = service({ scanner: { scan: async () => ({ clean: false, signature: 'Eicar-Test-Signature' }) } });
    await expect(infected.persistence.persist(input)).rejects.toMatchObject({ code: 'MEDIA_INFECTED', statusCode: 422 });
    expect(infected.storage.putObject).not.toHaveBeenCalled();

    const down = service({ scanner: { scan: async () => Promise.reject(new Error('ECONNREFUSED')) } });
    await expect(down.persistence.persist(input)).rejects.toMatchObject({ code: 'VIRUS_SCAN_UNAVAILABLE', statusCode: 503 });
    expect(down.storage.putObject).not.toHaveBeenCalled();
  });
});

describe('ClamdVirusScanner', () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  function fakeClamd(reply: string): Promise<number> {
    return new Promise((resolve) => {
      server = createServer((socket) => {
        const chunks: Buffer[] = [];
        socket.on('data', (data) => {
          chunks.push(data);
          const all = Buffer.concat(chunks);
          // Fin du flux : un bloc de taille nulle.
          if (all.length >= 14 && all.subarray(-4).readUInt32BE() === 0) socket.end(`${reply}\0`);
        });
      }).listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port));
    });
  }

  it('envoie le fichier en INSTREAM et lit le verdict', async () => {
    const port = await fakeClamd('stream: OK');
    expect(await new ClamdVirusScanner('127.0.0.1', port).scan(body)).toEqual({ clean: true });
  });

  it('interprète les réponses de clamd', () => {
    expect(parseReply('stream: OK')).toEqual({ clean: true });
    expect(parseReply('stream: Eicar-Test-Signature FOUND')).toEqual({ clean: false, signature: 'Eicar-Test-Signature' });
    expect(() => parseReply('INSTREAM size limit exceeded. ERROR')).toThrow();
  });
});
