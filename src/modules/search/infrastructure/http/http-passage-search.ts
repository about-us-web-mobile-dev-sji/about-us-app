import { BadGatewayException, Logger } from '@nestjs/common';
import type { AiChatReference } from '../../../chat/application/gateways/i-ai-chat.gateway.js';
import type { AiServiceConfig } from '../../../mediatheque/infrastructure/ai-service.config.js';
import type {
  PassageSearchGateway,
  PassageSearchRequest,
} from '../../application/gateways/i-passage-search.gateway.js';

export class HttpPassageSearch implements PassageSearchGateway {
  private readonly logger = new Logger(HttpPassageSearch.name);

  constructor(private readonly config: AiServiceConfig) {}

  async search(request: PassageSearchRequest): Promise<AiChatReference[]> {
    if (!this.config.enabled) return [];

    const response = await fetch(`${this.config.baseUrl}/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.internalToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: request.query,
        allowedEspaceIds: request.allowedEspaceIds,
        limit: request.limit,
        ...(request.espaceId ? { espaceId: request.espaceId } : {}),
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (!response.ok) {
      this.logger.error(`AI search failed (HTTP ${response.status})`);
      throw new BadGatewayException('AI search service returned an error');
    }
    return ((await response.json()) as { results?: AiChatReference[] }).results ?? [];
  }
}
