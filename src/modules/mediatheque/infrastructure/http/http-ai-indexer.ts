import { BadGatewayException, Logger } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import type {
  AiIndexerGateway,
  AiResourceIndexRequest,
} from '../../application/gateways/i-ai-indexer.gateway.js';
import type { AiServiceConfig } from '../ai-service.config.js';

export class HttpAiIndexer implements AiIndexerGateway {
  private readonly logger = new Logger(HttpAiIndexer.name);
  private warnedDisabled = false;

  constructor(private readonly config: AiServiceConfig) {}

  async notifyResource(request: AiResourceIndexRequest): Promise<void> {
    if (!this.config.enabled) {
      if (!this.warnedDisabled) {
        this.logger.warn(
          'AI service notification disabled (set AI_SERVICE_URL and AI_SERVICE_INTERNAL_TOKEN)',
        );
        this.warnedDisabled = true;
      }
      return;
    }

    const response = await fetch(`${this.config.baseUrl}/internal/resources`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.internalToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        resourceId: request.resourceId,
        espaceId: request.espaceId,
        nom: request.nom,
        url: request.url,
        version: request.version,
        mimeType: request.mimeType,
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new Error(
        `AI service rejected resource ${request.resourceId} (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
      );
    }

    const receipt = (await response.json().catch(() => null)) as {
      status?: string;
    } | null;
    this.logger.log(
      `AI service indexing ${receipt?.status ?? 'accepted'} for resource ${request.resourceId} v${request.version}`,
    );
  }

  async removeResource(resourceId: UUID): Promise<void> {
    if (!this.config.enabled) {
      // Nothing was sent to the AI service, so nothing is indexed.
      return;
    }

    const response = await fetch(
      `${this.config.baseUrl}/internal/resources/${encodeURIComponent(resourceId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${this.config.internalToken}` },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      },
    );

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      this.logger.error(
        `AI service refused to remove resource ${resourceId} (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
      );
      // The media is kept: deleting it while its passages stay indexed would
      // let the chat keep citing it.
      throw new BadGatewayException('AI service could not remove the document from the index');
    }
  }
}
