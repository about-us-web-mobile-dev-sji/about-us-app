import { InvalidMediaException } from '../../../../domain/exceptions/invalid-media.exception.js';
import type { UrlFetchPolicy } from '../../../gateways/i-url-fetch-policy.gateway.js';
import { MediaPersistenceService } from '../../../services/media-persistence.service.js';
import type { ImportFromUrlInput } from './import-from-url.input.js';
import type { ImportFromUrlOutput } from './import-from-url.output.js';

const MAX_REDIRECTS = 3;

export class ImportFromUrl {
  constructor(
    private readonly persistence: MediaPersistenceService,
    private readonly urlPolicy: UrlFetchPolicy,
  ) {}

  async handle(input: ImportFromUrlInput): Promise<ImportFromUrlOutput> {
    const sourceUrl = input.sourceUrl?.trim();
    if (!sourceUrl) throw new InvalidMediaException('sourceUrl is required');

    let parsed: URL;
    try {
      parsed = new URL(sourceUrl);
    } catch {
      throw new InvalidMediaException('sourceUrl must be a valid URL');
    }
    const { response, finalUrl } = await this.download(parsed);
    parsed = finalUrl;
    if (!response.ok) {
      throw new InvalidMediaException(
        `Unable to download file (HTTP ${response.status})`,
      );
    }

    const mimeType = (
      response.headers.get('content-type')?.split(';')[0]?.trim() ||
      'application/octet-stream'
    ).toLowerCase();

    const buffer = Buffer.from(await response.arrayBuffer());
    const pathName = parsed.pathname.split('/').pop() || 'download';

    return this.persistence.persist({
      nom: input.nom,
      categorie: input.categorie,
      mimeType,
      body: buffer,
      fileName: pathName,
      espaceId: input.espaceId,
    });
  }

  /** Follows redirects by hand so that every hop is checked by the policy. */
  private async download(url: URL): Promise<{ response: Response; finalUrl: URL }> {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await this.urlPolicy.assertAllowed(current);
      const response = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
      });
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        return { response, finalUrl: current };
      }
      current = new URL(location, current);
    }
    throw new InvalidMediaException('Too many redirects');
  }
}
