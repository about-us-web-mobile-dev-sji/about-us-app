import { createHash, randomUUID } from 'node:crypto';
import type { VirusScannerGateway } from '../gateways/i-virus-scanner.gateway.js';
import {
  DuplicateMediaException,
  InfectedMediaException,
  VirusScanUnavailableException,
} from '../../domain/exceptions/media-ingestion.exceptions.js';
import type { UUID } from 'node:crypto';
import { Media } from '../../domain/entities/media.entity.js';
import { Ressource } from '../../domain/entities/ressource.entity.js';
import { MediaCategorie } from '../../domain/enums/media-categorie.enum.js';
import { InvalidMediaException } from '../../domain/exceptions/invalid-media.exception.js';
import type { MediaRepository } from '../../domain/repositories/i-media.repository.js';
import type { MediathequeConfig } from '../../infrastructure/mediatheque.config.js';
import type { ObjectStorageGateway } from '../gateways/i-object-storage.gateway.js';
import type { ResourceIndexNotifier } from './resource-index-notifier.js';

export interface PersistMediaInput {
  nom: string;
  categorie: MediaCategorie;
  mimeType: string;
  body: Buffer;
  fileName: string;
  espaceId?: UUID;
}

export interface StoredFile {
  nom: string;
  url: string;
  taille: number;
  typeFichier: string;
  categorie: MediaCategorie;
  storageKey: string;
  sha256: string;
}

export interface PersistMediaOutput {
  id: UUID;
  nom: string;
  url: string;
  taille: number;
  typeFichier: string;
  categorie: MediaCategorie;
  createdAt: Date;
  espaceId?: UUID;
}

const PHOTO_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/heif',
]);

/** Photo formats stored as they are (cahier des charges §4.1: JPEG, PNG, HEIC). */
const PHOTO_UPLOAD_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);

export class MediaPersistenceService {
  constructor(
    private readonly storage: ObjectStorageGateway,
    private readonly medias: MediaRepository,
    private readonly config: MediathequeConfig,
    private readonly notifier: ResourceIndexNotifier,
    private readonly scanner?: VirusScannerGateway,
  ) {}

  /**
   * Validates a file (name, size, category vs MIME type) and uploads it.
   * Used for a new media and for a new version of an existing one.
   */
  async store(input: PersistMediaInput, options: { replacing?: string } = {}): Promise<StoredFile> {
    const nom = input.nom?.trim();
    if (!nom) throw new InvalidMediaException('nom is required');
    if (!input.body?.byteLength) {
      throw new InvalidMediaException('file is empty');
    }
    if (input.body.byteLength > this.config.maxFileSizeBytes) {
      throw new InvalidMediaException(
        `size exceeds maximum of ${this.config.maxFileSizeBytes} bytes`,
      );
    }

    this.assertCategorieMatchesMime(input.categorie, input.mimeType);

    // Ingestion (§5.2): fingerprint, duplicate check in the space, antivirus.
    const sha256 = createHash('sha256').update(input.body).digest('hex');
    if (input.espaceId) {
      const duplicate = await this.medias.findBySha256InEspace(input.espaceId, sha256);
      if (duplicate && duplicate.id !== options.replacing) {
        throw new DuplicateMediaException({ id: duplicate.id!, nom: duplicate.nom });
      }
    }
    await this.assertClean(input.body);

    const mimeType = input.mimeType.trim().toLowerCase();
    const ext = extensionFor(mimeType, input.fileName);
    const safeNom = nom.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'media';
    const key = input.espaceId
      ? `espaces/${input.espaceId}/${randomUUID()}-${safeNom}.${ext}`
      : `medias/${randomUUID()}-${safeNom}.${ext}`;

    await this.storage.putObject({ key, mimeType, body: input.body });
    return {
      nom,
      url: this.storage.publicUrl(key),
      taille: input.body.byteLength,
      typeFichier: mimeType,
      categorie: input.categorie,
      storageKey: key,
      sha256,
    };
  }

  private async assertClean(body: Buffer): Promise<void> {
    if (!this.scanner) return;
    let result;
    try {
      result = await this.scanner.scan(body);
    } catch {
      throw new VirusScanUnavailableException();
    }
    if (!result.clean) throw new InfectedMediaException(result.signature);
  }

  async persist(input: PersistMediaInput): Promise<PersistMediaOutput> {
    const stored = await this.store(input);
    const media = input.espaceId
      ? Ressource.create({ ...stored, espaceId: input.espaceId })
      : Media.create(stored);

    const saved = await this.medias.save(media);
    const p = saved.toPrimitives();
    if (!p.id) throw new InvalidMediaException('Persisted media has no id');

    const output: PersistMediaOutput = {
      id: p.id,
      nom: p.nom,
      url: p.url,
      taille: p.taille,
      typeFichier: p.typeFichier,
      categorie: p.categorie,
      createdAt: p.createdAt,
    };
    if (saved instanceof Ressource) output.espaceId = saved.espaceId;
    await this.notifier.notifyNewDocument(saved);
    return output;
  }

  private assertCategorieMatchesMime(
    categorie: MediaCategorie,
    mimeType: string,
  ): void {
    if (categorie === MediaCategorie.PHOTO) {
      // The browser may convert to WebP to save space; the original format is accepted too.
      if (!PHOTO_UPLOAD_MIMES.has(mimeType)) {
        throw new InvalidMediaException(
          'photo category accepts JPEG, PNG, HEIC, HEIF or WebP images',
        );
      }
      return;
    }
    if (categorie === MediaCategorie.PDF) {
      if (mimeType !== 'application/pdf') {
        throw new InvalidMediaException('pdf category requires application/pdf');
      }
      return;
    }
    if (PHOTO_MIMES.has(mimeType) || mimeType === 'application/pdf') {
      throw new InvalidMediaException(
        'document category does not accept photos or pdf files',
      );
    }
    if (!this.config.allowedMimeTypes.includes(mimeType)) {
      throw new InvalidMediaException(`mimeType "${mimeType}" is not allowed`);
    }
  }
}

function extensionFor(mimeType: string, fileName: string): string {
  const fromName = fileName.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{1,8}$/.test(fromName)) return fromName;
  switch (mimeType) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    case 'application/pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}
