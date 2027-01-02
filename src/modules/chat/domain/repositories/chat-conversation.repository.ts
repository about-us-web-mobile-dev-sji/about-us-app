import type { UUID } from 'node:crypto';
import type {
  ChatConversation,
  ChatConversationSummary,
  ChatConversationTurn,
} from '../entities/chat-conversation.js';

export const CHAT_CONVERSATION_REPOSITORY = Symbol('CHAT_CONVERSATION_REPOSITORY');

export type ReplaceTurnResult = {
  conversationId: UUID;
  userMessageId: UUID;
  modelMessageId: UUID;
};

export interface ChatConversationRepository {
  create(
    userId: string,
    title: string,
    turn: ChatConversationTurn,
  ): Promise<ChatConversation>;
  appendTurn(
    userId: string,
    conversationId: UUID,
    turn: ChatConversationTurn,
  ): Promise<ReplaceTurnResult | null>;
  findById(userId: string, conversationId: UUID): Promise<ChatConversation | null>;
  findAllForUser(userId: string): Promise<ChatConversationSummary[]>;
  rename(
    userId: string,
    conversationId: UUID,
    title: string,
  ): Promise<ChatConversationSummary | null>;
  delete(userId: string, conversationId: UUID): Promise<boolean>;
  setPinned(
    userId: string,
    conversationId: UUID,
    pinned: boolean,
  ): Promise<ChatConversationSummary | null>;
  /**
   * Replaces a turn (from `replaceFromMessageId` inclusive) with a new one.
   * Must run in a single transaction. Returns null when the conversation or
   * target message does not belong to the user. Does nothing if the AI call fails
   * (caller must invoke only after a successful AI response).
   */
  replaceTurnFromMessage(
    userId: string,
    conversationId: UUID,
    replaceFromMessageId: UUID,
    turn: ChatConversationTurn & { questionCreatedAt: Date; answerCreatedAt: Date },
  ): Promise<ReplaceTurnResult | null>;
}
