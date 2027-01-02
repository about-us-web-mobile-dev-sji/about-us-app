import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
import { ChatScopeResolver } from '../../../services/chat-scope.resolver.js';
import {
  CHAT_CONVERSATION_REPOSITORY,
  type ChatConversationRepository,
} from '../../../../domain/repositories/chat-conversation.repository.js';

export interface SendChatInput {
  messages: AiChatMessage[];
  espaceId?: UUID;
  resourceIds?: UUID[];
  resourceName?: string;
  conversationId?: UUID;
  generateTitle?: boolean;
  replaceFromMessageId?: UUID;
}

@Injectable()
export class SendChat {
  constructor(
    private readonly scope: ChatScopeResolver,
    @Inject(MEDIA_REPOSITORY)
    private readonly medias: MediaRepository,
    @Inject(AI_CHAT)
    private readonly aiChat: AiChatGateway,
    @Inject(CHAT_CONVERSATION_REPOSITORY)
    private readonly conversations: ChatConversationRepository,
  ) {}

  async handle(
    actor: { id: UUID; globalRole: GlobalRole },
    input: SendChatInput,
  ): Promise<
    AiChatResponse & {
      conversationId: UUID;
      userMessageId: UUID;
      modelMessageId: UUID;
    }
  > {
    const questionReceivedAt = new Date();
    const currentMessage = input.messages.at(-1);
    if (!currentMessage || currentMessage.role !== 'user' || !currentMessage.content.trim()) {
      throw new BadRequestException('Le dernier message doit contenir une question.');
    }
    if (input.replaceFromMessageId && !input.conversationId) {
      throw new BadRequestException(
        "Le remplacement d'un message nécessite une conversation.",
      );
    }

    const conversation = input.conversationId
      ? await this.conversations.findById(actor.id, input.conversationId)
      : null;
    if (input.conversationId && !conversation) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }

    const allowedEspaceIds = await this.scope.resolve(actor.id, actor.globalRole);

    let history: { role: 'user' | 'model'; content: string }[] = [];
    if (conversation) {
      if (input.replaceFromMessageId) {
        const targetIndex = conversation.messages.findIndex(
          (message) => message.id === input.replaceFromMessageId,
        );
        if (targetIndex === -1) {
          throw new NotFoundException('Ce message est introuvable dans la conversation.');
        }
        const target = conversation.messages[targetIndex];
        if (!target) {
          throw new NotFoundException('Ce message est introuvable dans la conversation.');
        }
        if (target.role !== 'user') {
          throw new BadRequestException('Le remplacement doit cibler une question.');
        }
        history = conversation.messages
          .slice(0, targetIndex)
          .map(({ role, content }) => ({ role, content }));
      } else {
        history = conversation.messages.map(({ role, content }) => ({ role, content }));
      }
    }

    const contextStart = Math.max(0, history.length - 19);
    const contextHistory = history.slice(contextStart);
    if (contextHistory[0]?.role === 'model') contextHistory.shift();
    const messages = [...contextHistory, { role: 'user' as const, content: currentMessage.content }];

    let response: AiChatResponse;
    if (allowedEspaceIds.length === 0 || !(await this.isInScope(input, allowedEspaceIds))) {
      response = await this.aiChat.send({
        messages,
        allowedEspaceIds,
        noContext: true,
        ...(!conversation && input.generateTitle ? { generateTitle: true } : {}),
      });
    } else {
      response = await this.aiChat.send({
        messages,
        allowedEspaceIds,
        espaceId: input.espaceId,
        resourceIds: input.resourceIds,
        ...(!conversation && input.generateTitle ? { generateTitle: true } : {}),
      });
    }

    const answerReceivedAt = new Date();
    const turn = {
      question: currentMessage.content.trim(),
      answer: response.message.content,
      resourceId: input.resourceIds?.[0],
      resourceName: input.resourceName,
      sources: response.references,
      questionCreatedAt: questionReceivedAt,
      answerCreatedAt: answerReceivedAt,
    };

    if (conversation && input.replaceFromMessageId) {
      const replaced = await this.conversations.replaceTurnFromMessage(
        actor.id,
        conversation.id,
        input.replaceFromMessageId,
        turn,
      );
      if (!replaced) {
        throw new NotFoundException('Cette conversation est introuvable.');
      }
      return {
        ...response,
        conversationId: conversation.id,
        title: conversation.title,
        userMessageId: replaced.userMessageId,
        modelMessageId: replaced.modelMessageId,
      };
    }

    if (conversation) {
      const appended = await this.conversations.appendTurn(actor.id, conversation.id, turn);
      if (!appended) {
        throw new NotFoundException('Cette conversation est introuvable.');
      }
      return {
        ...response,
        conversationId: conversation.id,
        title: conversation.title,
        userMessageId: appended.userMessageId,
        modelMessageId: appended.modelMessageId,
      };
    }

    const created = await this.conversations.create(
      actor.id,
      (response.title?.trim() || currentMessage.content.trim()).slice(0, 120),
      turn,
    );
    const userMessage = created.messages.find((message) => message.role === 'user');
    const modelMessage = created.messages.find((message) => message.role === 'model');
    if (!userMessage || !modelMessage) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }

    return {
      ...response,
      conversationId: created.id,
      title: created.title,
      userMessageId: userMessage.id,
      modelMessageId: modelMessage.id,
    };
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
