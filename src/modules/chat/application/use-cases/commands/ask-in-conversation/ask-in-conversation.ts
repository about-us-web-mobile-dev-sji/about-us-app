import type { UUID } from 'node:crypto';
import type { GlobalRole } from '../../../../../user/domain/enum/global-role.enum.js';
import type { Conversation, ConversationMessage } from '../../../../domain/entities/conversation.js';
import { ConversationNotFoundException } from '../../../../domain/exceptions/conversation-not-found.exception.js';
import { InvalidReplacementException } from '../../../../domain/exceptions/invalid-replacement.exception.js';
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
  /** Name of the resource the question is about, kept with the question for display. */
  resourceName?: string;
  /** New conversation only: ask the AI service for a short title. */
  generateTitle?: boolean;
  /**
   * Rewrites this question of the conversation: it and every later message are
   * replaced by the new exchange, once the assistant has answered.
   */
  replaceFromMessageId?: UUID;
}

export interface AskInConversationOutput {
  conversationId: UUID;
  title: string;
  /** The recorded question, so that it can be rewritten later. */
  questionId: UUID;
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

    if (input.replaceFromMessageId && !input.conversationId) throw new InvalidReplacementException();

    let conversation: Conversation | null = null;
    let replaced: ConversationMessage | undefined;
    let history: AiChatMessage[];
    if (input.conversationId) {
      conversation = await this.conversations.findById(input.conversationId);
      if (!conversation || conversation.userId !== actor.id) throw new ConversationNotFoundException();
      let previous = await this.conversations.messagesOf(conversation.id);
      if (input.replaceFromMessageId) {
        const index = previous.findIndex((m) => m.id === input.replaceFromMessageId);
        replaced = previous[index];
        if (!replaced || replaced.role !== 'user') throw new InvalidReplacementException();
        previous = previous.slice(0, index);
      }
      history = [...previous.map(toTurn), { role: 'user' as const, content: question }];
    } else {
      history = input.messages;
    }
    history = history.slice(-HISTORY_LIMIT);

    // Nothing is recorded before the answer: a failed call leaves the conversation as it was.
    const { response, allowedEspaceIds } = await this.sendChat.handleWithScope(actor, {
      messages: history,
      espaceId: input.espaceId,
      resourceIds: input.resourceIds,
      generateTitle: !conversation && input.generateTitle === true,
    });

    if (!conversation) {
      conversation = await this.conversations.create(
        actor.id,
        titleOf(response.title?.trim() || question),
      );
    }
    const conversationId = conversation.id;
    if (replaced) await this.conversations.deleteMessagesFrom(replaced);

    const params = {
      espaceId: input.espaceId ?? null,
      resourceIds: input.resourceIds ?? [],
      ...(input.resourceName ? { resourceName: input.resourceName } : {}),
      historyTurns: history.length,
    };
    const recordedQuestion = await this.conversations.addMessage({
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
      title: conversation.title,
      questionId: recordedQuestion.id,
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
