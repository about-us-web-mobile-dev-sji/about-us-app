import { BadGatewayException, Logger } from '@nestjs/common';
import type { AiServiceConfig } from '../../../mediatheque/infrastructure/ai-service.config.js';
import type {
  AiChatGateway,
  AiChatRequest,
  AiChatResponse,
} from '../../application/gateways/i-ai-chat.gateway.js';

export class HttpAiChat implements AiChatGateway {
  private readonly logger = new Logger(HttpAiChat.name);

  constructor(private readonly config: AiServiceConfig) {}

  async send(request: AiChatRequest): Promise<AiChatResponse> {
    if (!this.config.enabled) {
      throw new BadGatewayException('AI chat service is not configured');
    }

    const response = await fetch(`${this.config.baseUrl}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.internalToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: request.messages,
        allowedEspaceIds: request.allowedEspaceIds,
        noContext: request.noContext ?? false,
        // Sent only when asked: an AI service older than this field rejects it (422).
        ...(request.generateTitle ? { generateTitle: true } : {}),
        ...(request.espaceId ? { espaceId: request.espaceId } : {}),
        ...(request.resourceIds?.length
          ? { resourceIds: request.resourceIds }
          : {}),
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      this.logger.error(
        `AI chat rejected request (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
      );
      throw new BadGatewayException('AI chat service returned an error');
    }

    return (await response.json()) as AiChatResponse;
  }
}
