import type { UUID } from 'node:crypto';
import type { PaginatedResult, PaginationParams } from '../../../../shared/domain/pagination.js';
import type {
  ReportedAnswer,
  Conversation,
  ConversationMessage,
  NewConversationMessage,
} from '../entities/conversation.js';

export const CONVERSATION_REPOSITORY = Symbol('CONVERSATION_REPOSITORY');

export interface ConversationRepository {
  create(userId: UUID, title: string): Promise<Conversation>;
  /** A deleted conversation is not found. */
  findById(id: UUID): Promise<Conversation | null>;
  touch(id: UUID): Promise<void>;
  rename(id: UUID, title: string): Promise<Conversation>;
  setPinned(id: UUID, pinned: boolean): Promise<Conversation>;
  /** Hides the conversation from its owner; reported answers stay listed. */
  delete(id: UUID): Promise<void>;
  /** Pinned first (last pinned first), then the most recent exchange first. */
  listByUser(userId: UUID, pagination: PaginationParams): Promise<PaginatedResult<Conversation>>;
  messagesOf(conversationId: UUID): Promise<ConversationMessage[]>;
  addMessage(message: NewConversationMessage): Promise<ConversationMessage>;
  /** Removes this message and every later message of its conversation. */
  deleteMessagesFrom(message: ConversationMessage): Promise<void>;
  findMessage(id: UUID): Promise<ConversationMessage | null>;
  saveMessage(message: ConversationMessage): Promise<ConversationMessage>;
  /** Reported answers, most recent report first, each with the question that preceded it. */
  listReported(pagination: PaginationParams): Promise<PaginatedResult<ReportedAnswer>>;
}
