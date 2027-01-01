import type { UUID } from 'node:crypto';
import type { GlobalRole } from '../../../../../user/domain/enum/global-role.enum.js';
import type { ConversationMessage } from '../../../../domain/entities/conversation.js';
import { ConversationNotFoundException } from '../../../../domain/exceptions/conversation-not-found.exception.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';
import type { AiChatMessage, AiChatReference } from '../../../gateways/i-ai-chat.gateway.js';
import type { SendChat } from '../send-chat/send-chat.js';

/** Turns of history sent back to the model (cahier des charges §4.2: configured limits). */
export const HISTORY_LIMIT = 20;
const TITLE_LENGTH = 80;

export interface AskInConversationInput {
  conversationId?: UUID;
  messages: AiChatMessage[];
  espaceId?: UUID;
  resourceIds?: UUID[];
}

export interface AskInConversationOutput {
  conversationId: UUID;
  messageId: UUID;
  message: AiChatMessage;
  references?: AiChatReference[];
  model?: string;
}

/**
 * Asks the assistant and records the exchange. In an existing conversation the
 * history comes from the server, not from the client: only the client's last
 * user message is taken.
 */
export class AskInConversation {
  constructor(
    private readonly sendChat: SendChat,
    private readonly conversations: ConversationRepository,
  ) {}

  async handle(
    actor: { id: UUID; globalRole: GlobalRole },
    input: AskInConversationInput,
  ): Promise<AskInConversationOutput> {
    const question = [...input.messages].reverse().find((m) => m.role === 'user')?.content ?? '';

    let conversationId: UUID;
    let history: AiChatMessage[];
    if (input.conversationId) {
      const conversation = await this.conversations.findById(input.conversationId);
      if (!conversation || conversation.userId !== actor.id) throw new ConversationNotFoundException();
      conversationId = conversation.id;
      const previous = (await this.conversations.messagesOf(conversationId)).map(toTurn);
      history = [...previous, { role: 'user' as const, content: question }].slice(-HISTORY_LIMIT);
    } else {
      conversationId = (await this.conversations.create(actor.id, titleOf(question))).id;
      history = input.messages.slice(-HISTORY_LIMIT);
    }

    const { response, allowedEspaceIds } = await this.sendChat.handleWithScope(actor, {
      messages: history,
      espaceId: input.espaceId,
      resourceIds: input.resourceIds,
    });

    const params = {
      espaceId: input.espaceId ?? null,
      resourceIds: input.resourceIds ?? [],
      historyTurns: history.length,
    };
    await this.conversations.addMessage({
      conversationId,
      role: 'user',
      content: question,
      model: null,
      params,
      allowedEspaceIds,
      references: [],
    });
    const answer = await this.conversations.addMessage({
      conversationId,
      role: 'model',
      content: response.message.content,
      model: response.model ?? null,
      params,
      allowedEspaceIds,
      references: response.references ?? [],
    });
    await this.conversations.touch(conversationId);

    return {
      conversationId,
      messageId: answer.id,
      message: response.message,
      ...(response.references ? { references: response.references } : {}),
      ...(response.model ? { model: response.model } : {}),
    };
  }
}

function toTurn(message: ConversationMessage): AiChatMessage {
  return { role: message.role, content: message.content };
}

function titleOf(question: string): string {
  const title = question.replace(/\s+/g, ' ').trim();
  return title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1)}…` : title || 'Conversation';
}
