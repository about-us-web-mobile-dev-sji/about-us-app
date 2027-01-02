import { Inject, Injectable } from '@nestjs/common';
import type { UUID } from 'node:crypto';
import {
  MEDIA_REPOSITORY,
  type MediaRepository,
} from '../../../../../mediatheque/domain/repositories/i-media.repository.js';
import { GlobalRole } from '../../../../../user/domain/enum/global-role.enum.js';
import {
  AI_CHAT,
  type AiChatGateway,
  type AiChatMessage,
  type AiChatResponse,
} from '../../../gateways/i-ai-chat.gateway.js';
import { ReadableSpacesResolver } from '../../../../../spaces/application/services/readable-spaces.resolver.js';

export interface SendChatInput {
  messages: AiChatMessage[];
  espaceId?: UUID;
  resourceIds?: UUID[];
  /** Also ask the AI service for a short title (start of a conversation). */
  generateTitle?: boolean;
}

@Injectable()
export class SendChat {
  constructor(
    private readonly scope: ReadableSpacesResolver,
    @Inject(MEDIA_REPOSITORY)
    private readonly medias: MediaRepository,
    @Inject(AI_CHAT)
    private readonly aiChat: AiChatGateway,
  ) {}

  async handle(
    actor: { id: UUID; globalRole: GlobalRole },
    input: SendChatInput,
  ): Promise<AiChatResponse> {
    return (await this.handleWithScope(actor, input)).response;
  }

  /** Same as handle, and also returns the spaces the answer could draw from. */
  async handleWithScope(
    actor: { id: UUID; globalRole: GlobalRole },
    input: SendChatInput,
  ): Promise<{ response: AiChatResponse; allowedEspaceIds: UUID[] }> {
    const allowedEspaceIds = await this.scope.resolve(actor.id, actor.globalRole);

    if (allowedEspaceIds.length === 0 || !(await this.isInScope(input, allowedEspaceIds))) {
      const response = await this.aiChat.send({
        messages: input.messages,
        allowedEspaceIds,
        noContext: true,
        ...(input.generateTitle ? { generateTitle: true } : {}),
      });
      return { response, allowedEspaceIds };
    }

    const response = await this.aiChat.send({
      messages: input.messages,
      allowedEspaceIds,
      espaceId: input.espaceId,
      resourceIds: input.resourceIds,
      ...(input.generateTitle ? { generateTitle: true } : {}),
    });
    return { response, allowedEspaceIds };
  }

  private async isInScope(
    input: SendChatInput,
    allowedEspaceIds: UUID[],
  ): Promise<boolean> {
    if (input.espaceId && !allowedEspaceIds.includes(input.espaceId)) {
      return false;
    }
    for (const resourceId of input.resourceIds ?? []) {
      // Une ressource inconnue ou rattachée à un autre espace ne donne aucun contexte.
      const media = await this.medias.findById(resourceId);
      const espaceId = media && 'espaceId' in media ? media.espaceId : null;
      if (!espaceId || !allowedEspaceIds.includes(espaceId)) return false;
    }
    return true;
  }
}
