import { BadGatewayException, Logger } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import type {
  IndexingStatus,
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

  async statuses(resourceIds: UUID[]): Promise<Map<UUID, IndexingStatus>> {
    const result = new Map<UUID, IndexingStatus>();
    if (!this.config.enabled || resourceIds.length === 0) return result;

    // The AI service accepts at most 200 ids per call.
    for (let start = 0; start < resourceIds.length; start += 200) {
      const chunk = resourceIds.slice(start, start + 200);
      try {
        const response = await fetch(`${this.config.baseUrl}/internal/resources/statuses`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.internalToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ resourceIds: chunk }),
          signal: AbortSignal.timeout(this.config.timeoutMs),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as { statuses?: Record<string, IndexingStatus> };
        for (const [id, status] of Object.entries(body.statuses ?? {})) {
          result.set(id as UUID, status);
        }
      } catch (error) {
        // Listing documents must not fail because the AI service is down.
        this.logger.warn(
          `Could not read indexing statuses: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }
}
